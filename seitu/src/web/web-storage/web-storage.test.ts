import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as z from 'zod'

import { createWebStorage } from './index'

describe('createWebStorage', () => {
  beforeEach(() => {
    Object.keys(window.localStorage).forEach((key) =>
      window.localStorage.removeItem(key)
    )
  })

  describe('get', () => {
    it('returns defaultValues when window is undefined (SSR)', () => {
      const originalWindow = globalThis.window
      vi.stubGlobal('window', undefined)

      try {
        const storage = createWebStorage({
          type: 'localStorage',
          schemas: {
            count: z.number(),
            name: z.string(),
          },
          defaultValues: { count: 0, name: 'ssr-default' },
        })
        expect(storage.get()).toEqual({ count: 0, name: 'ssr-default' })
      } finally {
        vi.stubGlobal('window', originalWindow)
      }
    })

    it('calls onValidationError with key, parsed value, and issues', () => {
      const onValidationError = vi.fn()
      window.localStorage.setItem('count', JSON.stringify('invalid-number'))

      const storage = createWebStorage({
        type: 'localStorage',
        schemas: { count: z.number(), name: z.string() },
        defaultValues: { count: 0, name: '' },
        onValidationError,
      })

      expect(storage.get()).toEqual({ count: 0, name: '' })
      expect(onValidationError).toHaveBeenCalled()
    })

    it('returns default value when onValidationError returns undefined', () => {
      window.localStorage.setItem('count', JSON.stringify('invalid-number'))

      const storage = createWebStorage({
        type: 'localStorage',
        schemas: { count: z.number(), name: z.string() },
        defaultValues: { count: 7, name: '' },
        onValidationError: () => undefined,
      })

      expect(storage.get()).toEqual({ count: 7, name: '' })
    })

    it('returns default value when onValidationError returns a value but stored value is still invalid', () => {
      window.localStorage.setItem('count', JSON.stringify('invalid-number'))

      const storage = createWebStorage({
        type: 'localStorage',
        schemas: { count: z.number(), name: z.string() },
        defaultValues: { count: 0, name: '' },
        onValidationError: ({ key }) => {
          if (key === 'count') {
            return 55
          }
        },
      })

      expect(storage.get()).toEqual({ count: 55, name: '' })
    })
  })

  describe('set', () => {
    it('stores values in localStorage and notifies subscribers on set and on storage event', () => {
      const storage = createWebStorage({
        type: 'localStorage',
        schemas: {
          count: z.number(),
          name: z.string(),
        },
        defaultValues: { count: 0, name: '' },
      })
      const callback = vi.fn()
      storage.subscribe(callback)

      storage.set({ count: 5, name: 'bob' })
      expect(window.localStorage.getItem('count')).toBe('5')
      expect(window.localStorage.getItem('name')).toBe(JSON.stringify('bob'))
      // One notification per set() call, not one per key.
      expect(callback).toHaveBeenCalledOnce()

      window.localStorage.setItem('count', '99')
      window.dispatchEvent(new StorageEvent('storage', { key: 'count' }))
      expect(callback).toHaveBeenCalledTimes(2)
    })
  })

  describe('defaultValues', () => {
    it('exposes defaultValues as readonly', () => {
      const defaults = { count: 0, name: '' }
      const storage = createWebStorage({
        type: 'localStorage',
        schemas: {
          count: z.number(),
          name: z.string(),
        },
        defaultValues: defaults,
      })
      expect(storage['~'].getDefaultValue('count')).toEqual(0)
      expect(storage['~'].getDefaultValue('name')).toEqual('')
    })
  })

  describe('clear', () => {
    it('removes all managed keys from localStorage', () => {
      const storage = createWebStorage({
        type: 'localStorage',
        schemas: { count: z.number(), name: z.string() },
        defaultValues: { count: 0, name: '' },
      })
      storage.set({ count: 5, name: 'bob' })
      expect(window.localStorage.getItem('count')).toBe('5')
      expect(window.localStorage.getItem('name')).toBe(JSON.stringify('bob'))

      storage.clear()
      expect(window.localStorage.getItem('count')).toBeNull()
      expect(window.localStorage.getItem('name')).toBeNull()
    })

    it('get returns defaultValues after clear', () => {
      const storage = createWebStorage({
        type: 'localStorage',
        schemas: { count: z.number(), name: z.string() },
        defaultValues: { count: 0, name: 'default' },
      })
      storage.set({ count: 42, name: 'alice' })
      expect(storage.get()).toEqual({ count: 42, name: 'alice' })

      storage.clear()
      expect(storage.get()).toEqual({ count: 0, name: 'default' })
    })

    it('notifies subscribers after clear', () => {
      const storage = createWebStorage({
        type: 'localStorage',
        schemas: { count: z.number() },
        defaultValues: { count: 0 },
      })
      const callback = vi.fn()
      storage.subscribe(callback)

      storage.set({ count: 5 })
      storage.clear()
      expect(callback).toHaveBeenCalledTimes(2)
    })

    it('does not affect unmanaged keys', () => {
      window.localStorage.setItem('unrelated', 'keep-me')

      const storage = createWebStorage({
        type: 'localStorage',
        schemas: { count: z.number() },
        defaultValues: { count: 0 },
      })
      storage.set({ count: 5 })
      storage.clear()

      expect(window.localStorage.getItem('unrelated')).toBe('keep-me')
    })

    it('does nothing when window is undefined (SSR)', () => {
      const originalWindow = globalThis.window
      vi.stubGlobal('window', undefined)

      try {
        const storage = createWebStorage({
          type: 'localStorage',
          schemas: { count: z.number() },
          defaultValues: { count: 0 },
        })
        expect(() => storage.clear()).not.toThrow()
      } finally {
        vi.stubGlobal('window', originalWindow)
      }
    })

    it('clears keys with keyTransform applied', () => {
      const storage = createWebStorage({
        type: 'localStorage',
        schemas: { count: z.number(), name: z.string() },
        defaultValues: { count: 0, name: '' },
        keyTransform: (key) => `prefix-${key}`,
      })
      storage.set({ count: 5, name: 'bob' })
      expect(window.localStorage.getItem('prefix-count')).toBe('5')
      expect(window.localStorage.getItem('prefix-name')).toBe(
        JSON.stringify('bob')
      )

      storage.clear()
      expect(window.localStorage.getItem('prefix-count')).toBeNull()
      expect(window.localStorage.getItem('prefix-name')).toBeNull()
    })
  })

  describe('keyTransform', () => {
    it('transforms keys using the keyTransform function', () => {
      const storage = createWebStorage({
        type: 'localStorage',
        schemas: { count: z.number(), name: z.string() },
        defaultValues: { count: 0, name: '' },
        keyTransform: (key) => `prefix-${key}`,
      })
      storage.set({ count: 5, name: 'bob' })
      expect(window.localStorage.getItem('prefix-count')).toBe('5')
      expect(window.localStorage.getItem('prefix-name')).toBe(
        JSON.stringify('bob')
      )
    })
  })
})

describe('createWebStorage synthetic storage events', () => {
  it('dispatches native-shaped events and skips unchanged writes', () => {
    const storage = createWebStorage({
      type: 'localStorage',
      schemas: { count: z.number() },
      defaultValues: { count: 0 },
    })
    const events: StorageEvent[] = []
    const listener = (event: StorageEvent) => events.push(event)
    window.addEventListener('storage', listener)

    storage.set({ count: 1 })
    expect(events).toHaveLength(1)
    expect(events[0].key).toBe('count')
    expect(events[0].oldValue).toBeNull()
    expect(events[0].newValue).toBe('1')
    expect(events[0].storageArea).toBe(window.localStorage)

    storage.set({ count: 1 })
    expect(events).toHaveLength(1)

    storage.clear()
    expect(events).toHaveLength(2)
    expect(events[1].newValue).toBeNull()

    window.removeEventListener('storage', listener)
  })

  it('exposes defaultValues as the server snapshot', () => {
    const storage = createWebStorage({
      type: 'localStorage',
      schemas: { count: z.number() },
      defaultValues: { count: 7 },
    })
    storage.set({ count: 1 })
    expect(storage.getServer()).toEqual({ count: 7 })
  })

  it('notifies when the whole storage is cleared externally', () => {
    const storage = createWebStorage({
      type: 'localStorage',
      schemas: { count: z.number() },
      defaultValues: { count: 0 },
    })
    const callback = vi.fn()
    storage.subscribe(callback)

    window.dispatchEvent(new StorageEvent('storage', { key: null }))
    expect(callback).toHaveBeenCalledOnce()
  })

  it('re-validates only the keys whose stored value changed', () => {
    window.localStorage.clear()
    const count = z.number()
    const name = z.string()
    const countValidate = vi.spyOn(count['~standard'], 'validate')
    const nameValidate = vi.spyOn(name['~standard'], 'validate')
    const storage = createWebStorage({
      type: 'localStorage',
      schemas: { count, name },
      defaultValues: { count: 0, name: '' },
    })

    storage.set({ count: 1, name: 'a' })
    const first = storage.get()
    expect(storage.get()).toBe(first)
    expect(countValidate).toHaveBeenCalledOnce()
    expect(nameValidate).toHaveBeenCalledOnce()

    storage.set({ count: 2 })
    expect(storage.get()).toEqual({ count: 2, name: 'a' })
    expect(countValidate).toHaveBeenCalledTimes(2)
    expect(nameValidate).toHaveBeenCalledOnce()
  })

  describe('edge cases', () => {
    const create = () =>
      createWebStorage({
        type: 'localStorage',
        schemas: { a: z.number(), b: z.string().optional() },
        defaultValues: { a: 0, b: 'fallback' },
      })

    it('an undefined entry removes its key', () => {
      const storage = create()
      storage.set({ a: 1, b: 'x' })
      storage.set({ b: undefined })

      expect(window.localStorage.getItem('b')).toBeNull()
      expect(storage.get()).toEqual({ a: 1, b: 'fallback' })
    })

    it('a set that changes nothing keeps the output and does not notify', () => {
      const storage = create()
      storage.set({ a: 1 })
      const first = storage.get()
      const callback = vi.fn()
      storage.subscribe(callback)

      storage.set({ a: 1 })
      expect(callback).not.toHaveBeenCalled()
      expect(storage.get()).toBe(first)
    })

    it('notifies about keys written before setItem throws', () => {
      const storage = create()
      const callback = vi.fn()
      storage.subscribe(callback)
      const real = window.localStorage
      const fake = new Proxy(real, {
        get(target, prop) {
          if (prop === 'setItem') {
            return (key: string, value: string) => {
              if (key === 'b') {
                throw new DOMException('full', 'QuotaExceededError')
              }
              target.setItem(key, value)
            }
          }
          const result = Reflect.get(target, prop)
          return typeof result === 'function' ? result.bind(target) : result
        },
      })
      const spy = vi.spyOn(window, 'localStorage', 'get').mockReturnValue(fake)

      try {
        expect(() => storage.set({ a: 5, b: 'big' })).toThrow('full')
        expect(callback).toHaveBeenCalledOnce()
        expect(storage.get()).toEqual({ a: 5, b: 'fallback' })
      } finally {
        spy.mockRestore()
      }
    })

    it('ignores storage events from sessionStorage', () => {
      const storage = create()
      const callback = vi.fn()
      storage.subscribe(callback)

      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'a',
          newValue: '1',
          storageArea: window.sessionStorage,
        })
      )
      expect(callback).not.toHaveBeenCalled()

      window.dispatchEvent(
        new StorageEvent('storage', {
          key: null,
          storageArea: window.localStorage,
        })
      )
      expect(callback).toHaveBeenCalledOnce()
    })

    it('falls back to defaultValues and skips writes when storage is blocked', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const spy = vi
        .spyOn(window, 'localStorage', 'get')
        .mockImplementation(() => {
          throw new DOMException('denied', 'SecurityError')
        })

      try {
        const storage = create()
        expect(storage.get()).toEqual({ a: 0, b: 'fallback' })
        expect(() => storage.set({ a: 1 })).not.toThrow()
        expect(() => storage.clear()).not.toThrow()
        expect(warn).toHaveBeenCalledOnce()
      } finally {
        spy.mockRestore()
        warn.mockRestore()
      }
    })

    it('repairs an invalid object value from its default', () => {
      window.localStorage.setItem(
        'prefs',
        JSON.stringify({ theme: 'dark', size: 'huge' })
      )
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const storage = createWebStorage({
        type: 'localStorage',
        schemas: {
          prefs: z.object({ theme: z.string(), size: z.number() }),
        },
        defaultValues: { prefs: { theme: 'light', size: 1 } },
      })

      expect(storage.get()).toEqual({ prefs: { theme: 'dark', size: 1 } })
      warn.mockRestore()
    })

    it('rethrows a validation error on every read', () => {
      window.localStorage.setItem('a', 'x')
      const storage = createWebStorage({
        type: 'localStorage',
        schemas: { a: z.number() },
        defaultValues: { a: 0 },
        onValidationError: () => {
          throw new Error('boom')
        },
      })

      expect(() => storage.get()).toThrow('boom')
      expect(() => storage.get()).toThrow('boom')
    })
  })
})
