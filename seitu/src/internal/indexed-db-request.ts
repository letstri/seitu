export function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
}

/**
 * Opens a `readwrite` transaction on one store and queues `run` on it. A
 * synchronous throw from `run` (`DataError`, `DataCloneError`, …) aborts the
 * transaction, so requests queued before the throw never commit.
 */
export async function writeTransaction(
  database: IDBDatabase,
  storeName: string,
  run: (store: IDBObjectStore) => void
): Promise<void> {
  const transaction = database.transaction(storeName, 'readwrite')
  const done = transactionDone(transaction)
  try {
    run(transaction.objectStore(storeName))
  } catch (error) {
    // The abort rejects `done`; the original error is the one to report.
    done.catch(() => {})
    try {
      transaction.abort()
    } catch {
      // Already finished or aborted.
    }
    throw error
  }
  await done
}

/**
 * Runs `notify` after an async write. A throwing subscriber is reported the
 * way an uncaught error would be (`reportError`, or a rethrow in a microtask)
 * instead of rejecting a write that already committed.
 */
export function safeNotify(notify: () => void): void {
  try {
    notify()
  } catch (error) {
    if (typeof reportError === 'function') {
      reportError(error)
    } else {
      queueMicrotask(() => {
        throw error
      })
    }
  }
}

export function createBroadcaster(channelName: string): {
  broadcast: () => void
  listen: (onMessage: () => void) => (() => void) | undefined
} {
  let channel: BroadcastChannel | undefined

  return {
    broadcast: () => {
      if (typeof BroadcastChannel === 'undefined') {
        return
      }

      if (channel) {
        channel.postMessage(null)
        return
      }

      const ephemeral = new BroadcastChannel(channelName)
      ephemeral.postMessage(null)
      ephemeral.close()
    },
    listen: (onMessage) => {
      if (typeof BroadcastChannel === 'undefined') {
        return
      }

      channel = new BroadcastChannel(channelName)
      channel.onmessage = onMessage

      return () => {
        channel?.close()
        channel = undefined
      }
    },
  }
}
