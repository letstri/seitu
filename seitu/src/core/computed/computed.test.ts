import { describe, expect, it, vi } from 'vitest'

import { createStore } from '../store'
import { createComputed } from './index'

describe('createComputed', () => {
  describe('get', () => {
    it('returns transformed value from source', () => {
      const source = createStore({ a: 1, b: 2 })
      const derived = createComputed(source, (s) => s.a + s.b)
      expect(derived.get()).toBe(3)
    })

    it('updates when source updates', () => {
      const source = createStore({ a: 1, b: 2 })
      const derived = createComputed(source, (s) => s.a + s.b)
      source.set({ a: 2, b: 3 })
      expect(derived.get()).toBe(5)
    })

    it('supports any transform (e.g. object, string)', () => {
      const source = createStore({ name: 'a', count: 2 })
      const label = createComputed(source, (s) => `${s.name}:${s.count}`)
      const doubled = createComputed(source, (s) => s.count * 2)
      expect(label.get()).toBe('a:2')
      expect(doubled.get()).toBe(4)
    })
  })

  describe('subscribe', () => {
    it('notifies when source updates', () => {
      const source = createStore(0)
      const doubled = createComputed(source, (n) => n * 2)
      const callback = vi.fn()
      doubled.subscribe(callback)
      expect(callback).not.toHaveBeenCalled()
      source.set(1)
      expect(callback).toHaveBeenLastCalledWith(2)
      source.set(3)
      expect(callback).toHaveBeenLastCalledWith(6)
    })

    it('unsubscribe stops notifications', () => {
      const source = createStore(0)
      const derived = createComputed(source, (n) => n + 1)
      const callback = vi.fn()
      const unsub = derived.subscribe(callback)
      source.set(1)
      expect(callback).toHaveBeenCalledWith(2)
      unsub()
      source.set(2)
      expect(callback).toHaveBeenCalledOnce()
    })

    it('callback receives latest computed value', () => {
      const source = createStore({ x: 0 })
      const derived = createComputed(source, (s) => s.x * 10)
      const received: number[] = []
      derived.subscribe((v) => received.push(v))
      source.set({ x: 1 })
      source.set({ x: 2 })
      expect(received).toEqual([10, 20])
    })

    it('calls callback immediately with current computed value when immediate is true', () => {
      const source = createStore(5)
      const doubled = createComputed(source, (n) => n * 2)
      const callback = vi.fn()
      doubled.subscribe(callback, { immediate: true })
      expect(callback).toHaveBeenCalledOnce()
      expect(callback).toHaveBeenCalledWith(10)
    })

    it('still receives future updates after immediate call', () => {
      const source = createStore(1)
      const derived = createComputed(source, (n) => n + 1)
      const callback = vi.fn()
      derived.subscribe(callback, { immediate: true })
      expect(callback).toHaveBeenCalledWith(2)
      source.set(5)
      expect(callback).toHaveBeenCalledWith(6)
      expect(callback).toHaveBeenCalledTimes(2)
    })

    it('calls callback immediately with computed value from multiple sources', () => {
      const a = createStore(3)
      const b = createStore(7)
      const sum = createComputed([a, b], ([a, b]) => a + b)
      const callback = vi.fn()
      sum.subscribe(callback, { immediate: true })
      expect(callback).toHaveBeenCalledWith(10)
    })
  })

  describe('computed shape', () => {
    it('has get and subscribe, no set', () => {
      const source = createStore(0)
      const derived = createComputed(source, (n) => n)
      expect(derived).toHaveProperty('get', expect.any(Function))
      expect(derived).toHaveProperty('subscribe', expect.any(Function))
      expect(derived).not.toHaveProperty('set')
    })

    it('can be used as source for another computed', () => {
      const source = createStore({ a: 1, b: 2 })
      const sum = createComputed(source, (s) => s.a + s.b)
      const squared = createComputed(sum, (n) => n * n)
      expect(squared.get()).toBe(9)
      source.set({ a: 2, b: 2 })
      expect(squared.get()).toBe(16)
    })
  })

  describe('multiple sources', () => {
    it('derives from an array of sources', () => {
      const a = createStore(1)
      const b = createStore(2)
      const sum = createComputed([a, b], ([a, b]) => a + b)
      expect(sum.get()).toBe(3)
    })

    it('updates when any source changes', () => {
      const a = createStore(1)
      const b = createStore(10)
      const combined = createComputed([a, b], ([a, b]) => a + b)
      a.set(2)
      expect(combined.get()).toBe(12)
      b.set(20)
      expect(combined.get()).toBe(22)
    })

    it('notifies subscribers when any source changes', () => {
      const a = createStore(1)
      const b = createStore(2)
      const sum = createComputed([a, b], ([a, b]) => a + b)
      const callback = vi.fn()
      sum.subscribe(callback)
      a.set(5)
      expect(callback).toHaveBeenLastCalledWith(7)
      b.set(10)
      expect(callback).toHaveBeenLastCalledWith(15)
      expect(callback).toHaveBeenCalledTimes(2)
    })

    it('works with mixed source types', () => {
      const name = createStore('alice')
      const age = createStore(30)
      const label = createComputed([name, age], ([n, a]) => `${n} is ${a}`)
      expect(label.get()).toBe('alice is 30')
      name.set('bob')
      expect(label.get()).toBe('bob is 30')
    })

    it('can chain from another computed', () => {
      const a = createStore(2)
      const b = createStore(3)
      const sum = createComputed([a, b], ([a, b]) => a + b)
      const doubled = createComputed(sum, (n) => n * 2)
      expect(doubled.get()).toBe(10)
      a.set(5)
      expect(doubled.get()).toBe(16)
    })
  })
})

describe('createComputed memoization', () => {
  it('does not re-run transform while source values are unchanged', () => {
    const store = createStore({ a: 1 })
    const transform = vi.fn((s: { a: number }) => ({ double: s.a * 2 }))
    const computed = createComputed(store, transform)

    const first = computed.get()
    const second = computed.get()
    expect(second).toBe(first)
    expect(transform).toHaveBeenCalledOnce()

    store.set({ a: 2 })
    expect(computed.get()).toEqual({ double: 4 })
    expect(transform).toHaveBeenCalledTimes(2)
  })

  it('memoizes across multiple sources', () => {
    const a = createStore(1)
    const b = createStore(2)
    const transform = vi.fn(([x, y]: [number, number]) => x + y)
    const sum = createComputed([a, b], transform)

    sum.get()
    sum.get()
    expect(transform).toHaveBeenCalledOnce()

    b.set(3)
    expect(sum.get()).toBe(4)
    expect(transform).toHaveBeenCalledTimes(2)
  })

  it('derives a server snapshot when every source provides one', () => {
    const withServer = {
      ...createStore(5),
      getServer: () => 1,
    }
    const computed = createComputed(withServer, (v) => v * 10)
    expect(computed.getServer?.()).toBe(10)

    const plain = createComputed(createStore(1), (v) => v)
    expect(plain.getServer).toBeUndefined()
  })

  it('notifies only when the derived value changes', () => {
    const store = createStore({ x: 1, y: 1 })
    const x = createComputed(store, (s) => s.x)
    const callback = vi.fn()
    x.subscribe(callback)

    store.set({ x: 1, y: 2 })
    expect(callback).not.toHaveBeenCalled()

    store.set({ x: 2, y: 2 })
    expect(callback).toHaveBeenCalledExactlyOnceWith(2)
  })

  it('notifies once per change through a diamond', () => {
    const a = createStore(1)
    const double = createComputed(a, (v) => v * 2)
    const sum = createComputed([a, double], ([v, d]) => v + d)
    const callback = vi.fn()
    sum.subscribe(callback)

    a.set(2)
    expect(callback).toHaveBeenCalledExactlyOnceWith(6)
  })

  it('does not throw on subscribe when the transform throws', () => {
    const store = createStore(0)
    const computed = createComputed(store, (v) => {
      if (v === 0) {
        throw new Error('not ready')
      }
      return v
    })
    const callback = vi.fn()

    expect(() => computed.subscribe(callback)).not.toThrow()
    store.set(1)
    expect(callback).toHaveBeenCalledExactlyOnceWith(1)
  })
})

describe('createComputed edge cases', () => {
  it('keeps get() stable when a source holds NaN', () => {
    const source = createStore(Number.NaN)
    const transform = vi.fn((value: number) => ({ value }))
    const computed = createComputed(source, transform)

    expect(computed.get()).toBe(computed.get())
    expect(transform).toHaveBeenCalledOnce()
  })

  it('has getServer when any source has one, reading get() for the rest', () => {
    const plain = createStore(1)
    const web = { ...createStore(2), getServer: () => 10 }
    const computed = createComputed([plain, web], ([a, b]) => a + b)

    expect(computed.getServer?.()).toBe(11)
    expect(computed.get()).toBe(3)
  })

  it('has no getServer when no source has one', () => {
    const computed = createComputed(createStore(1), (v) => v)
    expect(computed.getServer).toBeUndefined()
  })

  it('memoizes getServer so SSR and hydration share a reference', () => {
    const web = { ...createStore(2), getServer: () => 0 }
    const computed = createComputed(web, (value) => ({ value }))

    expect(computed.getServer!()).toBe(computed.getServer!())
    expect(computed.getServer!()).toEqual({ value: 0 })
  })
})
