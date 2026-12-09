import { afterEach, describe, expect, it, vi } from 'vitest'
import * as z from 'zod'

import { createWebStorage } from '../web/web-storage'
import { createWebStorageValue } from '../web/web-storage-value'
import { listenStorage } from './storage-event'

const value = (key: string) =>
  createWebStorageValue({
    type: 'localStorage',
    key,
    schema: z.number(),
    defaultValue: 0,
  })

describe('listenStorage', () => {
  afterEach(() => {
    window.localStorage.clear()
    vi.restoreAllMocks()
  })

  it('shares one window listener across handles and detaches after the last', () => {
    const add = vi.spyOn(window, 'addEventListener')
    const remove = vi.spyOn(window, 'removeEventListener')
    const unsubscribes = Array.from({ length: 5 }, (_, i) =>
      value(`k${i}`).subscribe(() => {})
    )

    expect(add.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(
      1
    )

    unsubscribes.slice(1).forEach((u) => u())
    expect(remove).not.toHaveBeenCalledWith('storage', expect.anything())

    unsubscribes[0]!()
    expect(
      remove.mock.calls.filter(([type]) => type === 'storage')
    ).toHaveLength(1)
  })

  it('notifies only the handles watching the written key', () => {
    const a = value('a')
    const b = value('b')
    const onA = vi.fn()
    const onB = vi.fn()
    a.subscribe(onA)
    b.subscribe(onB)

    a.set(1)
    expect(onA).toHaveBeenCalledOnce()
    expect(onB).not.toHaveBeenCalled()
  })

  it('notifies every handle once on storage.clear()', () => {
    const single = value('a')
    const multi = createWebStorage({
      type: 'localStorage',
      schemas: { b: z.number(), c: z.number() },
      defaultValues: { b: 0, c: 0 },
    })
    const onSingle = vi.fn()
    const onMulti = vi.fn()
    single.subscribe(onSingle)
    multi.subscribe(onMulti)

    window.dispatchEvent(
      new StorageEvent('storage', {
        key: null,
        storageArea: window.localStorage,
      })
    )
    expect(onSingle).toHaveBeenCalledOnce()
    expect(onMulti).toHaveBeenCalledOnce()
  })

  it('keeps notifying other listeners when one throws, then rethrows', () => {
    const first = vi.fn(() => {
      throw new Error('boom')
    })
    const second = vi.fn()
    const off = [
      listenStorage('localStorage', ['x'], first),
      listenStorage('localStorage', ['x'], second),
    ]
    const errors: unknown[] = []
    const onError = (event: ErrorEvent) => {
      errors.push(event.error)
      event.preventDefault()
    }
    window.addEventListener('error', onError)

    try {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'x',
          storageArea: window.localStorage,
        })
      )
    } catch (error) {
      errors.push(error)
    } finally {
      window.removeEventListener('error', onError)
      off.forEach((u) => u?.())
    }

    expect(first).toHaveBeenCalledOnce()
    expect(second).toHaveBeenCalledOnce()
    expect(errors).toHaveLength(1)
  })

  it('registers the same notify twice independently', () => {
    const notify = vi.fn()
    const offA = listenStorage('localStorage', ['x'], notify)
    const offB = listenStorage('localStorage', ['x'], notify)
    offA?.()

    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'x',
        storageArea: window.localStorage,
      })
    )
    expect(notify).toHaveBeenCalledOnce()
    offB?.()
  })
})
