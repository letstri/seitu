import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import * as z from 'zod'

import { createIndexedDbStorage } from '../indexed-db-storage'
import { createIndexedDbTable } from '../indexed-db-table'
import type { IndexedDbStoreDefinition } from './index'
import { createIndexedDb } from './index'

const META_STORE = '__seitu_meta__'

/** Declared stores only; the internal meta store is checked separately. */
function storeNames(database: IDBDatabase): string[] {
  return [...database.objectStoreNames]
    .filter((name) => name !== META_STORE)
    .sort()
}

function indexNames(database: IDBDatabase, storeName: string): string[] {
  return [
    ...database.transaction(storeName, 'readonly').objectStore(storeName)
      .indexNames,
  ].sort()
}

const table = (definition: IndexedDbStoreDefinition = {}) =>
  createIndexedDbTable({ schema: z.unknown(), ...definition })

describe('createIndexedDb', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory())
  })

  it('creates every declared store and index on first open', async () => {
    const db = createIndexedDb({
      name: 'app',
      stores: {
        settings: createIndexedDbStorage({
          schemas: { theme: z.string() },
          defaultValues: { theme: 'light' },
        }),
        todos: table({
          keyPath: 'id',
          indexes: { done: 'done', createdAt: { keyPath: 'createdAt' } },
        }),
      },
    })
    const database = await db['~'].getDatabase()

    expect(database.version).toBe(1)
    expect(storeNames(database)).toEqual(['settings', 'todos'])
    expect(indexNames(database, 'todos')).toEqual(['createdAt', 'done'])
  })

  it('ready waits for storages to hydrate', async () => {
    const settings = createIndexedDbStorage({
      schemas: { theme: z.string() },
      defaultValues: { theme: 'light' },
    })
    const seed = createIndexedDb({ name: 'app', stores: { settings } })
    await seed.stores.settings.set({ theme: 'dark' })

    const db = createIndexedDb({ name: 'app', stores: { settings } })
    expect(db.stores.settings.get()).toEqual({ theme: 'light' })
    await db.ready
    expect(db.stores.settings.get()).toEqual({ theme: 'dark' })
  })

  it('builds one handle per definition under stores', async () => {
    const db = createIndexedDb({
      name: 'app',
      stores: {
        settings: createIndexedDbStorage({
          schemas: { theme: z.string() },
          defaultValues: { theme: 'light' },
        }),
        todos: table({ keyPath: 'id' }),
      },
    })
    const { settings, todos } = db.stores

    expectTypeOf(settings.get()).toEqualTypeOf<{ theme: string }>()
    expect(settings.db).toBe(db)
    expect(settings.storeName).toBe('settings')
    expect(todos.db).toBe(db)
    expect(todos.storeName).toBe('todos')
    await db.ready
  })

  it('reuses one definition across databases', async () => {
    const todos = table({ keyPath: 'id' })
    const a = createIndexedDb({ name: 'a', stores: { todos } })
    const b = createIndexedDb({ name: 'b', stores: { todos } })
    expect(a.stores.todos).not.toBe(b.stores.todos)
    await Promise.all([a.ready, b.ready])
  })

  it('bumps the version and adds stores missing from an existing database', async () => {
    const first = createIndexedDb({ name: 'app', stores: { a: table() } })
    await first.ready

    const second = createIndexedDb({
      name: 'app',
      stores: { a: table(), b: table({ keyPath: 'id' }) },
    })
    const database = await second['~'].getDatabase()

    expect(database.version).toBe(2)
    expect(storeNames(database)).toEqual(['a', 'b'])
  })

  it('bumps the version and adds indexes missing from an existing store', async () => {
    const first = createIndexedDb({
      name: 'app',
      stores: { todos: table({ keyPath: 'id' }) },
    })
    await first.ready

    const second = createIndexedDb({
      name: 'app',
      stores: { todos: table({ keyPath: 'id', indexes: { done: 'done' } }) },
    })
    const database = await second['~'].getDatabase()

    expect(database.version).toBe(2)
    expect(indexNames(database, 'todos')).toEqual(['done'])
  })

  it('serializes concurrent handles for the same database so none loses its store', async () => {
    const seed = createIndexedDb({ name: 'app', stores: { x: table() } })
    await seed.ready

    const a = createIndexedDb({ name: 'app', stores: { a: table() } })
    const b = createIndexedDb({ name: 'app', stores: { b: table() } })
    const c = createIndexedDb({ name: 'app', stores: { c: table() } })
    const [da, dbb, dc] = await Promise.all([
      a['~'].getDatabase(),
      b['~'].getDatabase(),
      c['~'].getDatabase(),
    ])

    expect(da.objectStoreNames.contains('a')).toBe(true)
    expect(dbb.objectStoreNames.contains('b')).toBe(true)
    expect(dc.objectStoreNames.contains('c')).toBe(true)
  })

  it('treats version as a minimum and runs onUpgrade inside the versionchange transaction', async () => {
    const onUpgrade = vi.fn()
    const db = createIndexedDb({
      name: 'app',
      version: 3,
      stores: { a: table() },
      onUpgrade,
    })
    const database = await db['~'].getDatabase()

    expect(database.version).toBe(3)
    expect(onUpgrade).toHaveBeenCalledOnce()
    expect(onUpgrade.mock.calls[0]![0]).toMatchObject({
      oldVersion: 0,
      newVersion: 3,
    })
    expect(onUpgrade.mock.calls[0]![0].transaction.mode).toBe('versionchange')
  })

  it('migrate() rewrites, keeps and deletes rows inside the upgrade', async () => {
    const todos = createIndexedDbTable({
      keyPath: 'id',
      schema: z.object({
        id: z.string(),
        title: z.string(),
        priority: z.number(),
      }),
    })
    const seed = createIndexedDb({
      name: 'app',
      stores: { todos: table({ keyPath: 'id' }) },
    })
    await seed.stores.todos.put([
      { id: '1', title: 'migrate me' },
      { id: '2', title: 'keep me', priority: 7 },
      { id: '3', title: 'drop me' },
    ])
    seed.close()

    const db = createIndexedDb({
      name: 'app',
      version: 2,
      stores: { todos },
      onUpgrade: ({ oldVersion, migrate }) => {
        if (oldVersion < 2) {
          migrate('todos', (row) => {
            expectTypeOf(row.title).toEqualTypeOf<string>()
            if (row.id === '3') return null
            if (row.priority !== undefined) return
            return { ...row, priority: 0 }
          })
        }
      },
    })

    expect(await db.stores.todos.getAll()).toEqual([
      { id: '1', title: 'migrate me', priority: 0 },
      { id: '2', title: 'keep me', priority: 7 },
    ])
  })

  it('rolls the upgrade back and warns when a migration throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const seed = createIndexedDb({
      name: 'app',
      stores: { todos: table({ keyPath: 'id' }) },
    })
    await seed.stores.todos.put([
      { id: '1', title: 'first' },
      { id: '2', title: 'second' },
    ])
    seed.close()

    const db = createIndexedDb({
      name: 'app',
      version: 2,
      stores: { todos: table({ keyPath: 'id' }) },
      onUpgrade: ({ migrate }) => {
        migrate('todos', (row) => {
          if (row.id === '2') {
            throw new Error('boom')
          }
          return { ...row, title: 'migrated' }
        })
      },
    })

    await db.ready
    expect(warn).toHaveBeenCalled()
    await expect(db.stores.todos.getAll()).rejects.toThrow('aborted')
    db.close()

    // The whole transaction rolled back: the store is untouched at version 1.
    const old = createIndexedDb({
      name: 'app',
      stores: { todos: table({ keyPath: 'id' }) },
    })
    expect(await old.stores.todos.getAll()).toEqual([
      { id: '1', title: 'first' },
      { id: '2', title: 'second' },
    ])
  })

  it('recovers when the pinned version is lower than the existing one', async () => {
    const newer = createIndexedDb({
      name: 'app',
      version: 5,
      stores: { a: table() },
    })
    await newer.ready

    const older = createIndexedDb({
      name: 'app',
      version: 2,
      stores: { a: table(), b: table() },
    })
    const database = await older['~'].getDatabase()

    expect(database.version).toBe(6)
    expect(storeNames(database)).toEqual(['a', 'b'])
  })

  it('reopens lazily after another connection upgrades the database', async () => {
    const a = createIndexedDb({ name: 'app', stores: { a: table() } })
    const first = await a['~'].getDatabase()

    const b = createIndexedDb({
      name: 'app',
      stores: { a: table(), b: table() },
    })
    await b.ready

    const second = await a['~'].getDatabase()
    expect(second).not.toBe(first)
    expect(second.version).toBe(2)
  })

  it('reopens after close()', async () => {
    const db = createIndexedDb({ name: 'app', stores: { a: table() } })
    const first = await db['~'].getDatabase()
    db.close()
    const second = await db['~'].getDatabase()
    expect(second).not.toBe(first)
    expect(storeNames(second)).toEqual(['a'])
  })

  it('resolves ready and rejects getDatabase when IndexedDB is unavailable (SSR)', async () => {
    vi.stubGlobal('indexedDB', undefined)
    const db = createIndexedDb({ name: 'app', stores: { a: table() } })
    await expect(db.ready).resolves.toBeUndefined()
    await expect(db['~'].getDatabase()).rejects.toThrow(
      'IndexedDB is not available'
    )
  })

  it('never rejects ready when opening fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('indexedDB', {
      open: () => {
        const request = {
          onupgradeneeded: null,
          onblocked: null,
          onsuccess: null,
          onerror: null as null | (() => void),
          error: new Error('boom'),
        }
        queueMicrotask(() => request.onerror?.())
        return request
      },
    })
    const db = createIndexedDb({ name: 'app', stores: { a: table() } })
    await expect(db.ready).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('Failed to open IndexedDB'),
      expect.anything()
    )
    warn.mockRestore()
  })
  describe('migration level', () => {
    const todoSchema = z.object({ id: z.string() }).loose()

    // Opens a raw connection, as a build of seitu before the migration level
    // was recorded would have left the database: declared stores, no meta.
    function createLegacy(name: string, version: number, rows: object[]) {
      return new Promise<void>((resolve, reject) => {
        const request = indexedDB.open(name, version)
        request.onupgradeneeded = () => {
          const store = request.result.createObjectStore('todos', {
            keyPath: 'id',
          })
          for (const row of rows) store.put(row)
        }
        request.onsuccess = () => {
          request.result.close()
          resolve()
        }
        request.onerror = () => reject(request.error)
      })
    }

    async function readLevel(database: IDBDatabase) {
      const request = database
        .transaction(META_STORE, 'readonly')
        .objectStore(META_STORE)
        .get('version')
      return new Promise((resolve) => {
        request.onsuccess = () => resolve(request.result)
      })
    }

    const release = (
      options: {
        version?: number
        indexes?: Record<string, string>
        onUpgrade?: Parameters<typeof createIndexedDb>[0]['onUpgrade']
      } = {}
    ) =>
      createIndexedDb({
        name: 'app',
        version: options.version,
        stores: {
          todos: createIndexedDbTable({
            keyPath: 'id',
            indexes: options.indexes,
            schema: todoSchema,
          }),
        },
        onUpgrade: options.onUpgrade,
      })

    it('runs onUpgrade from 0 on a fresh install and records the level', async () => {
      const onUpgrade = vi.fn()
      const db = release({ version: 2, onUpgrade })
      const database = await db['~'].getDatabase()

      expect(onUpgrade).toHaveBeenCalledOnce()
      expect(onUpgrade.mock.calls[0]![0]).toMatchObject({
        oldVersion: 0,
        newVersion: 2,
      })
      expect(database.version).toBe(2)
      expect(database.objectStoreNames.contains(META_STORE)).toBe(true)
      expect(await readLevel(database)).toBe(2)
    })

    it('runs a user migration after an automatic bump took the IndexedDB version', async () => {
      // Release 1: no version.
      const r1 = release()
      await r1.stores.todos.put({ id: '1' })
      r1.close()

      // Release 2: a new index bumps the IndexedDB version to 2 on its own.
      const r2Upgrade = vi.fn()
      const r2 = release({ indexes: { title: 'title' }, onUpgrade: r2Upgrade })
      expect((await r2['~'].getDatabase()).version).toBe(2)
      expect(r2Upgrade).not.toHaveBeenCalled()
      r2.close()

      // Release 3 follows the docs: version 2 with an `oldVersion < 2` step.
      const calls: [number, number | null][] = []
      const r3Options = {
        version: 2,
        indexes: { title: 'title' },
        onUpgrade: ({ oldVersion, newVersion, migrate }) => {
          calls.push([oldVersion, newVersion])
          if (oldVersion < 2) {
            migrate('todos', (row) => ({ ...row, priority: 0 }))
          }
        },
      } satisfies Parameters<typeof release>[0]
      const r3 = release(r3Options)
      expect(await r3.stores.todos.getAll()).toEqual([{ id: '1', priority: 0 }])
      expect(calls).toEqual([[1, 2]])
      const database = await r3['~'].getDatabase()
      expect(database.version).toBe(3)
      expect(await readLevel(database)).toBe(2)
      r3.close()

      // Opening release 3 again is a no-op.
      const again = release(r3Options)
      expect((await again['~'].getDatabase()).version).toBe(3)
      expect(calls).toEqual([[1, 2]])
      again.close()

      // A fresh client on release 3 ends up with the same schema and level.
      vi.stubGlobal('indexedDB', new IDBFactory())
      const fresh = release(r3Options)
      const freshDatabase = await fresh['~'].getDatabase()
      expect(calls).toEqual([
        [1, 2],
        [0, 2],
      ])
      expect(indexNames(freshDatabase, 'todos')).toEqual(['title'])
      expect(await readLevel(freshDatabase)).toBe(2)
    })

    it('does not run structural bumps through onUpgrade', async () => {
      const first = createIndexedDb({ name: 'app', stores: { a: table() } })
      await first.ready
      first.close()

      const onUpgrade = vi.fn()
      const second = createIndexedDb({
        name: 'app',
        stores: { a: table(), b: table() },
        onUpgrade,
      })
      expect((await second['~'].getDatabase()).version).toBe(2)
      expect(onUpgrade).not.toHaveBeenCalled()
    })

    it('starts a database created by an older build at its IndexedDB version', async () => {
      await createLegacy('app', 2, [{ id: '1' }])

      // Same version as before: the `oldVersion < 2` step already had its
      // chance under the old build, so it must not run again.
      const onUpgrade = vi.fn(({ oldVersion, migrate }) => {
        if (oldVersion < 2) {
          migrate('todos', (row: object) => ({ ...row, migrated: true }))
        }
      })
      const same = release({ version: 2, onUpgrade })
      expect(await same.stores.todos.getAll()).toEqual([{ id: '1' }])
      expect(onUpgrade).not.toHaveBeenCalled()
      const database = await same['~'].getDatabase()
      expect(database.version).toBe(3) // one bump to add the meta store
      expect(await readLevel(database)).toBe(2)
      same.close()

      // From here on the level, not the IndexedDB version, drives onUpgrade.
      const calls: number[] = []
      const next = release({
        version: 3,
        onUpgrade: ({ oldVersion, migrate }) => {
          calls.push(oldVersion)
          if (oldVersion < 3) {
            migrate('todos', (row) => ({ ...row, priority: 0 }))
          }
        },
      })
      expect(await next.stores.todos.getAll()).toEqual([
        { id: '1', priority: 0 },
      ])
      expect(calls).toEqual([2])
      expect(await readLevel(await next['~'].getDatabase())).toBe(3)
    })

    it('upgrades a database created by an older build below the requested version', async () => {
      await createLegacy('app', 1, [{ id: '1' }])

      const onUpgrade = vi.fn()
      const db = release({ version: 2, onUpgrade })
      const database = await db['~'].getDatabase()

      expect(onUpgrade).toHaveBeenCalledOnce()
      expect(onUpgrade.mock.calls[0]![0]).toMatchObject({
        oldVersion: 1,
        newVersion: 2,
      })
      expect(database.version).toBe(2)
      expect(await readLevel(database)).toBe(2)
    })

    it('rolls back and keeps the old level when onUpgrade throws', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const seed = release()
      await seed.ready
      seed.close()

      const failing = release({
        version: 2,
        onUpgrade: () => {
          throw new Error('boom')
        },
      })
      await failing.ready
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('Failed to open IndexedDB'),
        expect.objectContaining({ message: 'boom' })
      )
      failing.close()

      const onUpgrade = vi.fn()
      const fixed = release({ version: 2, onUpgrade })
      await fixed.ready
      expect(onUpgrade.mock.calls[0]![0]).toMatchObject({ oldVersion: 1 })
      warn.mockRestore()
    })

    it('reserves the meta store name', () => {
      expect(() =>
        createIndexedDb({ name: 'app', stores: { [META_STORE]: table() } })
      ).toThrow('reserved')
    })
  })

  it('reopens after the browser closes the connection', async () => {
    const db = createIndexedDb({
      name: 'app',
      stores: { todos: table({ keyPath: 'id' }) },
    })
    const first = await db['~'].getDatabase()

    // A forced close (storage cleared, disk error) fires `close`.
    first.close()
    first.onclose?.(new Event('close'))

    await db.stores.todos.put({ id: '1' })
    expect(await db.stores.todos.getAll()).toEqual([{ id: '1' }])
    expect(await db['~'].getDatabase()).not.toBe(first)
  })

  it('resolves ready while an upgrade is blocked and runs queued writes once unblocked', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    // A connection that ignores `versionchange`, like an old tab.
    const holder = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('app', 1)
      request.onsuccess = () => resolve(request.result)
    })

    const db = createIndexedDb({
      name: 'app',
      stores: { todos: table({ keyPath: 'id' }) },
    })
    const timeout = new Promise((resolve) => setTimeout(resolve, 500, 'hung'))
    await expect(
      Promise.race([db.ready.then(() => 'ready'), timeout])
    ).resolves.toBe('ready')
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('blocked'))

    // A handle created while blocked does not hang either.
    const late = createIndexedDb({
      name: 'app',
      stores: { todos: table({ keyPath: 'id' }) },
    })
    await expect(
      Promise.race([late.ready.then(() => 'ready'), timeout])
    ).resolves.toBe('ready')

    let written = false
    const put = db.stores.todos.put({ id: '1' }).then(() => {
      written = true
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(written).toBe(false)

    holder.close()
    await put
    expect(await db.stores.todos.getAll()).toEqual([{ id: '1' }])
    expect(await late.stores.todos.getAll()).toEqual([{ id: '1' }])
    warn.mockRestore()
  })
})
