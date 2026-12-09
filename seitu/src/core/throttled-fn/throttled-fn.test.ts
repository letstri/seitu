import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createThrottledFn } from './index'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.restoreAllMocks())

describe('createThrottledFn', () => {
  it('get() returns undefined before first call', () => {
    const throttled = createThrottledFn(() => 42, 100)
    expect(throttled.get()).toBeUndefined()
  })

  it('fires immediately on first call', () => {
    const fn = vi.fn((x: number) => x * 2)
    const throttled = createThrottledFn(fn, 100)

    throttled(5)
    expect(fn).toHaveBeenCalledOnce()
    expect(fn).toHaveBeenCalledWith(5)
    expect(throttled.get()).toBe(10)
  })

  it('throttles subsequent calls within the interval', () => {
    const fn = vi.fn((x: number) => x)
    const throttled = createThrottledFn(fn, 100)

    throttled(1) // fires immediately
    throttled(2)
    throttled(3)
    expect(fn).toHaveBeenCalledOnce()
    expect(throttled.get()).toBe(1)

    vi.advanceTimersByTime(100)
    expect(fn).toHaveBeenCalledTimes(2)
    expect(fn).toHaveBeenLastCalledWith(3)
    expect(throttled.get()).toBe(3)
  })

  it('does not fire trailing if no calls during interval', () => {
    const fn = vi.fn()
    const throttled = createThrottledFn(fn, 100)

    throttled()
    expect(fn).toHaveBeenCalledOnce()

    vi.advanceTimersByTime(100)
    expect(fn).toHaveBeenCalledOnce()
  })

  it('notifies subscribers with the return value', () => {
    const throttled = createThrottledFn((x: string) => x.toUpperCase(), 100)
    const callback = vi.fn()
    throttled.subscribe(callback)

    throttled('hello')
    expect(callback).toHaveBeenCalledOnce()
    expect(callback).toHaveBeenCalledWith('HELLO')

    throttled('world')
    vi.advanceTimersByTime(100)
    expect(callback).toHaveBeenCalledTimes(2)
    expect(callback).toHaveBeenCalledWith('WORLD')
  })

  it('supports async return values', async () => {
    const throttled = createThrottledFn(
      async (x: string) => x.toUpperCase(),
      100
    )
    const callback = vi.fn()
    throttled.subscribe(callback)

    throttled('world')
    expect(callback).toHaveBeenCalledOnce()
    const promise = callback.mock.calls[0][0]
    expect(promise).toBeInstanceOf(Promise)
    await expect(promise).resolves.toBe('WORLD')
    await expect(throttled.get()).resolves.toBe('WORLD')
  })

  it('handles multiple throttle cycles', () => {
    const fn = vi.fn((x: number) => x)
    const throttled = createThrottledFn(fn, 50)

    throttled(1)
    throttled(2)
    vi.advanceTimersByTime(50)
    expect(fn).toHaveBeenCalledTimes(2)
    expect(throttled.get()).toBe(2)

    // The trailing call opened a new window, so 3 and 4 collapse into it.
    throttled(3)
    throttled(4)
    expect(fn).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(50)
    expect(fn).toHaveBeenCalledTimes(3)
    expect(throttled.get()).toBe(4)

    vi.advanceTimersByTime(50)
    throttled(5)
    expect(fn).toHaveBeenCalledTimes(4)
    expect(throttled.get()).toBe(5)
  })

  it('never runs twice within one window after a trailing call', () => {
    const times: number[] = []
    const start = Date.now()
    const throttled = createThrottledFn(
      () => times.push(Date.now() - start),
      100
    )

    throttled()
    vi.advanceTimersByTime(50)
    throttled()
    vi.advanceTimersByTime(51)
    throttled()
    vi.advanceTimersByTime(200)

    expect(times).toEqual([0, 100, 200])
  })

  it('turns a re-entrant call into the trailing call', () => {
    let calls = 0
    const throttled = createThrottledFn((): number => {
      calls++
      if (calls < 50) {
        throttled()
      }
      return calls
    }, 100)

    throttled()
    expect(calls).toBe(1)
    expect(throttled.pending()).toBe(true)
    vi.advanceTimersByTime(100)
    expect(calls).toBe(2)
    throttled.cancel()
  })

  it('is callable and subscribable at the same time', () => {
    const throttled = createThrottledFn((a: number, b: number) => a + b, 50)
    const callback = vi.fn()
    throttled.subscribe(callback)

    throttled(1, 2)
    expect(callback).toHaveBeenCalledWith(3)
    expect(throttled.get()).toBe(3)

    vi.advanceTimersByTime(50)

    throttled(10, 20)
    expect(callback).toHaveBeenCalledWith(30)
    expect(throttled.get()).toBe(30)
  })

  it('unsubscribe stops receiving updates', () => {
    const throttled = createThrottledFn(() => 1, 100)
    const callback = vi.fn()
    const unsub = throttled.subscribe(callback)

    unsub()
    throttled()
    expect(callback).not.toHaveBeenCalled()
  })

  it('supports immediate subscribe option', () => {
    const throttled = createThrottledFn(() => 1, 100)
    const callback = vi.fn()
    throttled.subscribe(callback, { immediate: true })
    expect(callback).toHaveBeenCalledOnce()
    expect(callback).toHaveBeenCalledWith(undefined)
  })

  it('passes multiple arguments through', () => {
    const fn = vi.fn()
    const throttled = createThrottledFn(fn, 100)

    throttled('a', 1, true)
    expect(fn).toHaveBeenCalledWith('a', 1, true)
  })
})

describe('createThrottledFn cancel/flush/pending', () => {
  it('runs the trailing call on flush and reports pending', () => {
    const fn = vi.fn((x: number) => x)
    const throttled = createThrottledFn(fn, 100)

    throttled(1)
    expect(throttled.pending()).toBe(false)
    throttled(2)
    expect(throttled.pending()).toBe(true)

    throttled.flush()
    expect(fn).toHaveBeenCalledTimes(2)
    expect(fn).toHaveBeenLastCalledWith(2)
    expect(throttled.pending()).toBe(false)

    vi.advanceTimersByTime(100)
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('cancel drops the trailing call and reopens the window', () => {
    const fn = vi.fn((x: number) => x)
    const throttled = createThrottledFn(fn, 100)

    throttled(1)
    throttled(2)
    throttled.cancel()
    vi.advanceTimersByTime(100)
    expect(fn).toHaveBeenCalledOnce()

    throttled(3)
    expect(fn).toHaveBeenLastCalledWith(3)
  })
})
