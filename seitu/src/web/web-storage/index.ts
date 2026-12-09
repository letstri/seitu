import type { StandardSchemaV1 } from '@standard-schema/spec'

import type {
  Clearable,
  ServerReadable,
  Subscribable,
  Writable,
} from '../../core'
import { createReadableSubscription, createSubscription } from '../../core'
import {
  dispatchStorageEvent,
  getWebStorage,
  listenStorage,
} from '../../internal/storage-event'
import type { ValidationSchemaObjectErrorProps } from '../../internal/validate'
import { validateSchema } from '../../internal/validate'
import { tryParseJson } from '../../utils/json'
import type { Simplify } from '../../utils/types'
import { repairValueObjectWithDefault } from '../../utils/validation'

export type WebStorageInput = Record<string, StandardSchemaV1<unknown, unknown>>
export type WebStorageOutput<S extends WebStorageInput> = Simplify<{
  [K in keyof S]: StandardSchemaV1.InferOutput<S[K]>
}>

export interface WebStorageOptions<S extends WebStorageInput> {
  schemas: S
  defaultValues: WebStorageOutput<S>
  type: 'localStorage' | 'sessionStorage'
  keyTransform?: (key: keyof S) => string
  onValidationError?: (
    props: ValidationSchemaObjectErrorProps<WebStorageOutput<S>>
  ) => void | StandardSchemaV1.InferOutput<S[keyof S]>
}

export interface WebStorage<O extends Record<string, unknown>>
  extends
    Subscribable<O>,
    ServerReadable<O>,
    Writable<Partial<O>, O>,
    Clearable {
  '~': {
    getDefaultValue: <K extends keyof O>(key: K) => O[K]
    getSchema: (key: keyof O) => StandardSchemaV1<unknown>
    transformKey: (key: keyof O) => string
    type: 'localStorage' | 'sessionStorage'
  } & Subscribable<O>['~']
}

/**
 * Reactive handle for `localStorage` or `sessionStorage`. On the server, `get()`
 * and the SSR snapshot are `defaultValues`.
 *
 * Each key is stored as JSON and re-validated by its schema on every read, so
 * a schema that transforms must also accept its own output (or avoid
 * transforms). A stored string that is not JSON is validated as is; one that
 * parses as other JSON (e.g. a legacy `12345` read by `z.string()`) fails
 * validation and falls back to the key's default. An invalid object value is
 * repaired from its default (valid fields kept) unless `onValidationError`
 * returns a value. `set` writes only the given keys; an `undefined` entry
 * removes its key. A `set` that changes nothing does not notify and keeps
 * the same `get()` object.
 *
 * While subscribed, writes from other tabs (`storage` events) and from other
 * handles in this tab notify; events from the other storage type are ignored.
 * If the browser blocks storage (sandboxed iframes, disabled site data),
 * reads return `defaultValues` and writes are skipped, with one warning.
 * Errors thrown by `setItem` (e.g. `QuotaExceededError`) propagate after
 * subscribers are notified about the keys already written.
 *
 * @example Vanilla
 * ```ts twoslash title="session-storage.ts"
 * import { createWebStorage } from 'seitu/web'
 * import * as z from 'zod'
 *
 * const sessionStorage = createWebStorage({
 *   type: 'sessionStorage',
 *   schemas: {
 *     token: z.string().nullable(),
 *     preferences: z.object({ theme: z.enum(['light', 'dark']) }),
 *   },
 *   defaultValues: { token: null, preferences: { theme: 'light' } },
 * })
 *
 * sessionStorage.get()
 * sessionStorage.set({ token: 'abc' })
 * sessionStorage.get() // { token: 'abc', preferences: { theme: 'light' } }
 * sessionStorage.subscribe(console.log)
 * ```
 *
 * @example React
 * ```tsx twoslash title="page.tsx"
 * 'use client'
 *
 * import { createWebStorage } from 'seitu/web'
 * import { useSubscription } from 'seitu/react'
 * import * as z from 'zod'
 *
 * const sessionStorage = createWebStorage({
 *   type: 'sessionStorage',
 *   schemas: { count: z.number(), name: z.string() },
 *   defaultValues: { count: 0, name: '' },
 * })
 *
 * export default function Page() {
 *   const value = useSubscription(sessionStorage)
 *   return (
 *     <div>
 *       <span>{value.count}</span>
 *       <span>{value.name}</span>
 *     </div>
 *   )
 * }
 * ```
 */
export function createWebStorage<S extends WebStorageInput>(
  options: WebStorageOptions<S>
): WebStorage<WebStorageOutput<S>> {
  const defaultValues = { ...options.defaultValues }
  const keys = Object.keys(defaultValues) as (keyof WebStorageOutput<S>)[]
  const resolveKey = (key: keyof WebStorageOutput<S>): string =>
    String(options.keyTransform ? options.keyTransform(key as keyof S) : key)
  const storageKeyList = keys.map(resolveKey)
  const storageKeys = new Set(storageKeyList)

  // Ignore this handle's own synthetic events; notify once after the write.
  let isWriting = false

  const { subscribe, notify } = createSubscription({
    onFirstSubscribe: () =>
      listenStorage(
        options.type,
        (event) =>
          !isWriting && (event.key === null || storageKeys.has(event.key)),
        notify
      ),
  })

  // Per-key raw string and validated value, so a change to one key only
  // re-validates that key. `undefined` raw means "not read yet".
  const cachedRaws: (string | null | undefined)[] = keys.map(() => undefined)
  const cachedValues: unknown[] = []
  let cachedOutput: WebStorageOutput<S> | undefined

  const read = (key: keyof WebStorageOutput<S>, raw: string | null) => {
    const defaultValue = defaultValues[key]

    if (raw === null) {
      return defaultValue
    }

    return validateSchema(options.schemas[key], tryParseJson(raw), {
      defaultValue,
      label: `createWebStorage:${String(key)}`,
      key,
      onError: (props) => {
        const toReturn = options.onValidationError?.(props)

        return toReturn === undefined &&
          typeof defaultValue === 'object' &&
          defaultValue !== null
          ? repairValueObjectWithDefault(props as never)
          : toReturn
      },
    })
  }

  const get = () => {
    const storage = getWebStorage(options.type)

    if (!storage) {
      return defaultValues
    }

    let changed = cachedOutput === undefined

    for (let i = 0; i < keys.length; i++) {
      const key = keys[i]!
      const raw = storage.getItem(storageKeyList[i]!)

      if (raw === cachedRaws[i]) {
        continue
      }

      // Cache the raw only after validation, so a throw repeats on next read.
      cachedValues[i] = read(key, raw)
      cachedRaws[i] = raw
      changed = true
    }

    if (!changed) {
      return cachedOutput!
    }

    const output = { ...defaultValues }
    for (let i = 0; i < keys.length; i++) {
      output[keys[i]!] = cachedValues[i] as WebStorageOutput<S>[keyof S]
    }

    cachedOutput = output
    return output
  }

  const readable = createReadableSubscription(
    get,
    subscribe,
    notify,
    () => defaultValues
  )

  // `null` removes the key. `get()` diffs raws per key, so a write that
  // changes nothing keeps the same output and does not notify. Notify in
  // `finally`: keys written before a throw (e.g. QuotaExceededError) still
  // reach this handle's subscribers, then the error propagates.
  const write = (
    getEntries: () => [storageKey: string, raw: string | null][]
  ) => {
    const storage = getWebStorage(options.type)

    if (!storage) {
      return
    }

    let changed = false
    isWriting = true
    try {
      for (const [storageKey, newRaw] of getEntries()) {
        const oldRaw = storage.getItem(storageKey)

        if (oldRaw === newRaw) {
          continue
        }

        if (newRaw === null) {
          storage.removeItem(storageKey)
        } else {
          storage.setItem(storageKey, newRaw)
        }

        changed = true
        dispatchStorageEvent(storage, storageKey, oldRaw, newRaw)
      }
    } finally {
      isWriting = false

      if (changed) {
        notify()
      }
    }
  }

  return {
    ...readable,
    set: (value) => {
      write(() =>
        Object.entries(typeof value === 'function' ? value(get()) : value).map(
          ([key, entry]) => [
            resolveKey(key),
            // `undefined` has no JSON form: remove the key, so `get()` falls
            // back to its default value.
            (JSON.stringify(entry) as string | undefined) ?? null,
          ]
        )
      )
    },
    clear: () => {
      write(() => storageKeyList.map((storageKey) => [storageKey, null]))
    },
    '~': {
      ...readable['~'],
      getDefaultValue: (key) => defaultValues[key],
      getSchema: (key) => options.schemas[key as keyof S],
      transformKey: resolveKey,
      type: options.type,
    },
  }
}
