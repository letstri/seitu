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

/**
 * Attaches a `storage` listener for events on `type` (events without a
 * `storageArea` pass too); returns undefined on the server.
 */
export function listenStorage(
  type: WebStorageType,
  shouldNotify: (event: StorageEvent) => boolean,
  notify: () => void
): (() => void) | undefined {
  if (typeof window === 'undefined') {
    return
  }

  const listener = (event: StorageEvent) => {
    if (
      (event.storageArea === null ||
        event.storageArea === getWebStorage(type)) &&
      shouldNotify(event)
    ) {
      notify()
    }
  }

  window.addEventListener('storage', listener)

  return () => window.removeEventListener('storage', listener)
}
