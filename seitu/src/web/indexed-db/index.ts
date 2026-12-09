import { requestToPromise } from '../../internal/indexed-db-request'
import type { IndexedDbTable } from '../indexed-db-table'

type IndexedDbKeyField<Row> = {
  [K in keyof Row & string]: Exclude<Row[K], undefined> extends IDBValidKey
    ? K
    : never
}[keyof Row & string]

export type IndexedDbKeyPath<Row> = Row extends object
  ?
      | ([IndexedDbKeyField<Row>] extends [never]
          ? keyof Row & string
          : IndexedDbKeyField<Row>)
      | `${keyof Row & string}.${string}`
  : string

export interface IndexedDbIndexDefinition<Row = unknown> {
  keyPath: IndexedDbKeyPath<Row> | IndexedDbKeyPath<Row>[]
  unique?: boolean
  multiEntry?: boolean
}

export interface IndexedDbStoreDefinition<Row = unknown> {
  keyPath?: IndexedDbKeyPath<Row> | IndexedDbKeyPath<Row>[]
  autoIncrement?: boolean
  indexes?: Record<
    string,
    | IndexedDbKeyPath<Row>
    | IndexedDbKeyPath<Row>[]
    | IndexedDbIndexDefinition<Row>
  >
}

export interface IndexedDbStoreHandle {
  db: IndexedDb
  storeName: string
  hydrate?: () => Promise<unknown>
}

export interface IndexedDbStore<
  Handle extends IndexedDbStoreHandle = IndexedDbStoreHandle,
> {
  '~': {
    definition: IndexedDbStoreDefinition
    create: (db: IndexedDb, storeName: string) => Handle
  }
}

export type IndexedDbStores = Record<string, IndexedDbStore>

export type IndexedDbStoreHandles<Stores extends IndexedDbStores> = {
  [K in keyof Stores]: Stores[K] extends IndexedDbStore<infer Handle>
    ? Handle
    : never
}

type RowOf<Store> =
  Store extends IndexedDbStore<IndexedDbTable<infer Row, any>> ? Row : unknown

export type IndexedDbMigrateRow<Row> = (
  row: Row & Record<string, unknown>,
  key: IDBValidKey
) => Row | null | void

export interface IndexedDbUpgradeContext<
  Stores extends IndexedDbStores = IndexedDbStores,
> {
  database: IDBDatabase
  transaction: IDBTransaction
  oldVersion: number
  newVersion: number | null
  migrate: <Name extends keyof Stores & string>(
    name: Name,
    rewrite: IndexedDbMigrateRow<RowOf<Stores[Name]>>
  ) => void
}

export interface IndexedDbOptions<Stores extends IndexedDbStores> {
  name: string
  version?: number
  stores: Stores
  onUpgrade?: (context: IndexedDbUpgradeContext<Stores>) => void
}

export interface IndexedDb<Stores extends IndexedDbStores = IndexedDbStores> {
  ready: Promise<void>
  close: () => void
  stores: IndexedDbStoreHandles<Stores>
  '~': {
    name: string
    getDatabase: () => Promise<IDBDatabase>
  }
}

type StoreDefinitions = Record<string, IndexedDbStoreDefinition>

const MAX_UPGRADE_ATTEMPTS = 5

/**
 * Internal store holding the migration level: the highest `version` whose
 * `onUpgrade` has run. The IndexedDB version itself also moves when stores or
 * indexes are added, so it cannot tell whether a migration has run.
 */
const META_STORE = '__seitu_meta__'
const LEVEL_KEY = 'version'

const openLocks = new Map<string, Promise<unknown>>()

// Names whose open is currently blocked by another connection, and the
// handles waiting to hear about it (so `ready` does not hang).
const blockedNames = new Set<string>()
const blockedListeners = new Map<string, Set<() => void>>()

function setBlocked(name: string, blocked: boolean) {
  if (!blocked) {
    blockedNames.delete(name)
    return
  }
  blockedNames.add(name)
  for (const listener of blockedListeners.get(name) ?? []) {
    listener()
  }
}

function whenBlocked(name: string, listener: () => void): () => void {
  if (blockedNames.has(name)) {
    listener()
    return () => {}
  }
  let listeners = blockedListeners.get(name)
  if (!listeners) {
    listeners = new Set()
    blockedListeners.set(name, listeners)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && blockedListeners.get(name) === listeners) {
      blockedListeners.delete(name)
    }
  }
}

function withOpenLock<T>(name: string, run: () => Promise<T>): Promise<T> {
  const previous = openLocks.get(name) ?? Promise.resolve()
  const next = previous.then(run, run)
  openLocks.set(name, next)
  const release = () => {
    if (openLocks.get(name) === next) {
      openLocks.delete(name)
    }
  }
  next.then(release, release)
  return next
}

function normalizeIndex(
  definition: string | string[] | IndexedDbIndexDefinition
): IndexedDbIndexDefinition {
  return typeof definition === 'string' || Array.isArray(definition)
    ? { keyPath: definition }
    : definition
}

function ensureStores(
  database: IDBDatabase,
  transaction: IDBTransaction,
  stores: StoreDefinitions
) {
  for (const [storeName, definition] of Object.entries(stores)) {
    let store: IDBObjectStore

    if (database.objectStoreNames.contains(storeName)) {
      store = transaction.objectStore(storeName)
    } else {
      store = database.createObjectStore(storeName, {
        keyPath: definition.keyPath,
        autoIncrement: definition.autoIncrement,
      })
    }

    for (const [indexName, indexDefinition] of Object.entries(
      definition.indexes ?? {}
    )) {
      if (store.indexNames.contains(indexName)) {
        continue
      }
      const { keyPath, ...parameters } = normalizeIndex(indexDefinition)
      store.createIndex(indexName, keyPath, parameters)
    }
  }
}

/**
 * Why the open connection is not usable as is: a missing store, index or
 * meta store, or a migration level below the requested `version`.
 */
async function findPending(
  database: IDBDatabase,
  stores: StoreDefinitions,
  target: number
): Promise<string | undefined> {
  if (!database.objectStoreNames.contains(META_STORE)) {
    return META_STORE
  }

  const indexed: [storeName: string, indexNames: string[]][] = []

  for (const [storeName, definition] of Object.entries(stores)) {
    if (!database.objectStoreNames.contains(storeName)) {
      return storeName
    }

    const indexNames = Object.keys(definition.indexes ?? {})
    if (indexNames.length > 0) {
      indexed.push([storeName, indexNames])
    }
  }

  // One transaction covers the meta store and every store with indexes.
  const transaction = database.transaction(
    [META_STORE, ...indexed.map(([storeName]) => storeName)],
    'readonly'
  )
  for (const [storeName, indexNames] of indexed) {
    const store = transaction.objectStore(storeName)
    for (const indexName of indexNames) {
      if (!store.indexNames.contains(indexName)) {
        return `${storeName}.${indexName}`
      }
    }
  }

  const level = await requestToPromise(
    transaction.objectStore(META_STORE).get(LEVEL_KEY)
  )
  return typeof level === 'number' && level >= target
    ? undefined
    : `version ${target}`
}

function migrateStore(
  transaction: IDBTransaction,
  storeName: string,
  rewrite: IndexedDbMigrateRow<any>,
  label: string
) {
  const request = transaction.objectStore(storeName).openCursor()
  request.onerror = () => {
    console.error(
      `[${label}] Could not read "${storeName}" to migrate it.`,
      request.error
    )
  }
  request.onsuccess = () => {
    const cursor = request.result
    if (!cursor) {
      return
    }
    const next = rewrite(cursor.value, cursor.key)
    if (next === null) {
      cursor.delete()
    } else if (next !== undefined) {
      cursor.update(next)
    }
    cursor.continue()
  }
}

interface OpenOptions {
  name: string
  version?: number
  stores: StoreDefinitions
  onUpgrade?: (context: IndexedDbUpgradeContext) => void
}

/** The migration level `version` asks for; unset means 1. */
const targetLevel = (options: OpenOptions) => options.version ?? 1

function openRequest(
  options: OpenOptions,
  version: number | undefined,
  label: string
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(options.name, version)
    let upgradeError: { caught: unknown } | undefined

    request.onupgradeneeded = (event) => {
      const database = request.result
      const transaction = request.transaction!
      ensureStores(database, transaction, options.stores)

      // Runs `onUpgrade` only when `version` is above the recorded level,
      // then records the new level, all inside this versionchange transaction.
      const applyLevel = (level: number) => {
        const target = targetLevel(options)
        if (target > level && options.onUpgrade) {
          try {
            options.onUpgrade({
              database,
              transaction,
              oldVersion: level,
              newVersion: target,
              migrate: (storeName, rewrite) =>
                migrateStore(transaction, storeName, rewrite, label),
            })
          } catch (caught) {
            upgradeError = { caught }
            transaction.abort()
            return
          }
        }
        transaction
          .objectStore(META_STORE)
          .put(Math.max(level, target), LEVEL_KEY)
      }

      if (database.objectStoreNames.contains(META_STORE)) {
        const levelRequest = transaction.objectStore(META_STORE).get(LEVEL_KEY)
        levelRequest.onsuccess = () =>
          applyLevel(
            typeof levelRequest.result === 'number'
              ? levelRequest.result
              : event.oldVersion
          )
      } else {
        database.createObjectStore(META_STORE)
        // 0 for a new database. A database created before the level was
        // recorded starts at its IndexedDB version: that is the `oldVersion`
        // its `onUpgrade` saw, so no migration that already ran runs again.
        applyLevel(event.oldVersion)
      }
    }
    request.onblocked = () => {
      console.warn(
        `[${label}] Upgrade is blocked by another open connection. Waiting for it to close; \`ready\` resolves now, reads and writes wait.`
      )
      setBlocked(options.name, true)
    }
    request.onsuccess = () => {
      setBlocked(options.name, false)
      resolve(request.result)
    }
    request.onerror = () => {
      setBlocked(options.name, false)
      reject(upgradeError ? upgradeError.caught : request.error)
    }
  })
}

async function openDatabase(
  options: OpenOptions,
  label: string
): Promise<IDBDatabase> {
  let version = options.version

  for (let attempt = 0; attempt < MAX_UPGRADE_ATTEMPTS; attempt++) {
    let database: IDBDatabase
    try {
      database = await openRequest(options, version, label)
    } catch (error) {
      if (
        version !== undefined &&
        (error as { name?: string } | null)?.name === 'VersionError'
      ) {
        version = undefined
        continue
      }
      throw error
    }

    let pending: string | undefined
    try {
      pending = await findPending(
        database,
        options.stores,
        targetLevel(options)
      )
    } catch (error) {
      database.close()
      throw error
    }
    if (!pending) {
      return database
    }

    // Never below `version`, so an older build that still compares the
    // IndexedDB version does not re-run migrations recorded here.
    version = Math.max(database.version + 1, options.version ?? 0)
    database.close()
  }

  throw new Error(
    `[${label}] Could not create the declared object stores after ${MAX_UPGRADE_ATTEMPTS} attempts.`
  )
}

/**
 * Opens one IndexedDB connection and builds a handle for each store definition
 * (`createIndexedDbStorage` or `createIndexedDbTable`). Missing stores/indexes
 * are created automatically; concurrent opens of the same name are serialized.
 *
 * `version` is your migration level, not the IndexedDB version. Adding a store
 * or an index needs no `version` change: it bumps the IndexedDB version on its
 * own. Set `version` only when existing rows need migrating: raise it by one
 * and rewrite the rows with `migrate` in `onUpgrade`. The level that has run is
 * recorded in the database (in an internal `__seitu_meta__` store, a reserved
 * name), and `onUpgrade` runs whenever `version` is above it, with that level
 * as `oldVersion` (`0` for a new database) and `version` as `newVersion` —
 * whatever automatic bumps happened in between. It does not run for automatic
 * bumps alone, nor again once its level is recorded. Never lower `version`.
 *
 * `onUpgrade` runs inside the `versionchange` transaction after the declared
 * stores and indexes are created, and records the new level in that same
 * transaction. Everything there is synchronous — `migrate` queues a cursor
 * walk instead of returning a promise, and `onUpgrade` cannot be `async`.
 *
 * A database created by seitu 1.4 or earlier has no recorded level; it starts
 * at its current IndexedDB version, which is the `oldVersion` those releases
 * passed to `onUpgrade`, so no migration that already had its turn runs again.
 * The first open adds the meta store with one extra version bump. If automatic
 * bumps took such a database past your `version`, choose a `version` above the
 * highest IndexedDB version your users can have for the next migration.
 *
 * `migrate` rewrites fields, not keys: changing the `keyPath` field of a row
 * aborts the upgrade. Indexes are created and filled before `onUpgrade` runs,
 * so a migration cannot clean up rows for a `unique` index added in the same
 * version — add the index in a later version than the cleanup. A failed
 * upgrade (including `onUpgrade` throwing) rolls back whole, level included,
 * and is reported with `console.warn`: `ready` still resolves, but reads and
 * writes then reject, because every access retries the same failing upgrade.
 *
 * An upgrade waits for every other connection to close. Handles from this
 * library close theirs on `versionchange`; an old tab or a raw connection that
 * does not keeps the upgrade blocked. Then `ready` resolves with a
 * `console.warn` so the app can render on default values, while reads, writes
 * and storage hydration wait and run once the other connection closes. A
 * connection the browser closes on its own (storage cleared, disk error) is
 * dropped and reopened on the next access.
 *
 * Every write is one transaction, and only one. A single `put`, `delete`, `set`
 * or `clear` call opens a `readwrite` transaction and queues all of its rows or
 * keys on it, so a batch lands whole or not at all; two calls are two
 * transactions, and none of them spans stores. Reads work the same way: each
 * one is its own `readonly` snapshot. A row or key the browser rejects while
 * queuing (an invalid key, a value that cannot be cloned) aborts the whole
 * transaction.
 *
 * @example Vanilla
 * ```ts twoslash title="db.ts"
 * import { createIndexedDb, createIndexedDbStorage, createIndexedDbTable } from 'seitu/web'
 * import * as z from 'zod'
 *
 * const db = createIndexedDb({
 *   name: 'app',
 *   stores: {
 *     settings: createIndexedDbStorage({
 *       schemas: { theme: z.enum(['light', 'dark']) },
 *       defaultValues: { theme: 'light' },
 *     }),
 *     todos: createIndexedDbTable({
 *       keyPath: 'id',
 *       indexes: { status: 'status' },
 *       schema: z.object({ id: z.string(), title: z.string(), status: z.enum(['open', 'done']) }),
 *     }),
 *   },
 * })
 *
 * const { settings, todos } = db.stores
 *
 * settings.get() // { theme: 'light' } until hydrated
 * await db.ready
 * await todos.put({ id: '1', title: 'Write docs', status: 'open' })
 * ```
 *
 * @example Migrations
 * ```ts twoslash title="db.ts"
 * import { createIndexedDb, createIndexedDbTable } from 'seitu/web'
 * import * as z from 'zod'
 *
 * const db = createIndexedDb({
 *   name: 'app',
 *   version: 2, // v1 rows have no `priority`
 *   stores: {
 *     todos: createIndexedDbTable({
 *       keyPath: 'id',
 *       indexes: { priority: 'priority' },
 *       schema: z.object({ id: z.string(), title: z.string(), priority: z.number() }),
 *     }),
 *   },
 *   onUpgrade: ({ oldVersion, migrate }) => {
 *     if (oldVersion < 2) {
 *       migrate('todos', row => ({ ...row, priority: row.priority ?? 0 }))
 *       // Return `null` to drop a row, nothing to keep it as is.
 *     }
 *   },
 * })
 *
 * await db.ready
 * ```
 *
 * @example Transactions
 * ```ts twoslash title="checkout.ts"
 * import { createIndexedDb, createIndexedDbStorage, createIndexedDbTable } from 'seitu/web'
 * import * as z from 'zod'
 *
 * const db = createIndexedDb({
 *   name: 'app',
 *   stores: {
 *     sync: createIndexedDbStorage({
 *       schemas: { lastSyncedAt: z.number(), pending: z.number() },
 *       defaultValues: { lastSyncedAt: 0, pending: 0 },
 *     }),
 *     todos: createIndexedDbTable({
 *       keyPath: 'id',
 *       schema: z.object({ id: z.string(), title: z.string(), status: z.enum(['open', 'done']) }),
 *     }),
 *   },
 * })
 * const { sync, todos } = db.stores
 *
 * // One `readwrite` transaction: both rows land, or neither does.
 * await todos.put([
 *   { id: '1', title: 'Write docs', status: 'done' },
 *   { id: '2', title: 'Ship docs', status: 'open' },
 * ])
 *
 * await todos.delete(['1', '2'])
 * await sync.set({ lastSyncedAt: Date.now(), pending: 0 })
 *
 * await todos.put({ id: '3', title: 'Reconcile', status: 'open' })
 * await sync.set({ pending: 1 })
 * ```
 */
export function createIndexedDb<const Stores extends IndexedDbStores>(
  options: IndexedDbOptions<Stores>
): IndexedDb<Stores> {
  const label = `createIndexedDb:${options.name}`
  const isSupported = typeof indexedDB !== 'undefined'
  if (Object.hasOwn(options.stores, META_STORE)) {
    throw new Error(`[${label}] "${META_STORE}" is a reserved store name.`)
  }
  const openOptions: OpenOptions = {
    name: options.name,
    version: options.version,
    onUpgrade: options.onUpgrade,
    stores: Object.fromEntries(
      Object.entries(options.stores).map(([storeName, store]) => [
        storeName,
        store['~'].definition,
      ])
    ),
  }

  let databasePromise: Promise<IDBDatabase> | undefined

  const getDatabase = () => {
    if (!isSupported) {
      return Promise.reject(
        new Error(`[${label}] IndexedDB is not available in this environment.`)
      )
    }

    if (!databasePromise) {
      const promise = withOpenLock(options.name, () =>
        openDatabase(openOptions, label)
      )
        .then((database) => {
          // Drop the cached connection so the next access reopens.
          const reset = () => {
            if (databasePromise === promise) {
              databasePromise = undefined
            }
          }
          database.onversionchange = () => {
            database.close()
            reset()
          }
          // The browser closed it (storage cleared, disk error, …).
          database.onclose = reset
          return database
        })
        .catch((error) => {
          if (databasePromise === promise) {
            databasePromise = undefined
          }
          throw error
        })
      databasePromise = promise
    }
    return databasePromise
  }

  const close = () => {
    const promise = databasePromise
    if (!promise) {
      return
    }
    databasePromise = undefined
    promise.then(
      (database) => database.close(),
      () => {}
    )
  }

  const handles = {} as IndexedDbStoreHandles<Stores>

  const ready: Promise<void> = isSupported
    ? new Promise((resolve) => {
        // A blocked upgrade can wait indefinitely for another tab; settle
        // `ready` then and let reads, writes and hydration wait on their own.
        const stopWaiting = whenBlocked(options.name, resolve)
        getDatabase()
          .then(() =>
            Promise.all(
              Object.values(handles).map((handle) => handle.hydrate?.())
            )
          )
          .then(
            () => {},
            (error) => {
              console.warn(`[${label}] Failed to open IndexedDB.`, error)
            }
          )
          .then(() => {
            stopWaiting()
            resolve()
          })
      })
    : Promise.resolve()

  const db: IndexedDb<Stores> = {
    ready,
    close,
    stores: handles,
    '~': {
      name: options.name,
      getDatabase,
    },
  }

  for (const [storeName, store] of Object.entries(options.stores)) {
    handles[storeName as keyof Stores] = store['~'].create(
      db,
      storeName
    ) as IndexedDbStoreHandles<Stores>[keyof Stores]
  }

  return db
}
