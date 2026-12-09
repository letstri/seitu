export type WebStorageType = 'localStorage' | 'sessionStorage'

const warnedTypes = new Set<WebStorageType>()

/**
 * Returns `window[type]`, or undefined on the server and when the browser
 * blocks storage (sandboxed iframes, disabled site data): the getter throws a
 * `SecurityError` there. Warns once per storage type.
 */
export function getWebStorage(type: WebStorageType): Storage | undefined {
  if (typeof window === 'undefined') {
    return
  }

  try {
    return window[type]
  } catch (error) {
    if (!warnedTypes.has(type)) {
      warnedTypes.add(type)
      console.warn(
        `[seitu] ${type} is not available, falling back to default values and skipping writes`,
        error
      )
    }
  }
}

export function dispatchStorageEvent(
  storageArea: Storage,
  key: string,
  oldValue: string | null,
  newValue: string | null
): void {
  if (oldValue === newValue) {
    return
  }

  window.dispatchEvent(
    new StorageEvent('storage', {
      key,
      oldValue,
      newValue,
      storageArea,
      url: window.location.href,
    })
  )
}

interface StorageListeners {
  /** Listeners per storage key. */
  byKey: Map<string, Set<() => void>>
  /** Every listener once, for `storage.clear()` events (`key` is `null`). */
  all: Set<() => void>
  detach: () => void
}

// One `storage` listener per type, routed by key, so a write costs the
// handles watching that key instead of every subscribed handle.
const registries = new Map<WebStorageType, StorageListeners>()

const run = (listeners: Iterable<() => void>) => {
  let error: { caught: unknown } | undefined

  // Copy so a listener that (un)subscribes doesn't change this round.
  for (const listener of [...listeners]) {
    try {
      listener()
    } catch (caught) {
      error ??= { caught }
    }
  }

  if (error) {
    throw error.caught
  }
}

function createRegistry(type: WebStorageType): StorageListeners {
  const byKey = new Map<string, Set<() => void>>()
  const all = new Set<() => void>()

  const listener = (event: StorageEvent) => {
    if (
      event.storageArea !== null &&
      event.storageArea !== getWebStorage(type)
    ) {
      return
    }

    const listeners = event.key === null ? all : byKey.get(event.key)

    if (listeners) {
      run(listeners)
    }
  }

  window.addEventListener('storage', listener)

  return {
    byKey,
    all,
    detach: () => window.removeEventListener('storage', listener),
  }
}

/**
 * Calls `notify` on `storage` events for any of `keys` in `type` (events
 * without a `storageArea` pass too) and on `storage.clear()`. Returns
 * undefined on the server.
 */
export function listenStorage(
  type: WebStorageType,
  keys: readonly string[],
  notify: () => void
): (() => void) | undefined {
  if (typeof window === 'undefined') {
    return
  }

  let registry = registries.get(type)
  if (!registry) {
    registry = createRegistry(type)
    registries.set(type, registry)
  }
  const { byKey, all } = registry

  // Wrapped so the same `notify` can be registered twice without colliding.
  const listener = () => notify()
  const uniqueKeys = [...new Set(keys)]

  for (const key of uniqueKeys) {
    let listeners = byKey.get(key)
    if (!listeners) {
      listeners = new Set()
      byKey.set(key, listeners)
    }
    listeners.add(listener)
  }
  all.add(listener)

  return () => {
    if (!all.delete(listener)) {
      return
    }

    for (const key of uniqueKeys) {
      const listeners = byKey.get(key)
      listeners?.delete(listener)
      if (listeners?.size === 0) {
        byKey.delete(key)
      }
    }

    if (all.size === 0 && registries.get(type) === registry) {
      registry.detach()
      registries.delete(type)
    }
  }
}
