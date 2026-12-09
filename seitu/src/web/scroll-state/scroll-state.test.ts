import { describe, expect, it, vi } from 'vitest'

import { createScrollState } from './index'

function createMockElement(overrides: Partial<Element> = {}): Element {
  const el = document.createElement('div')

  Object.defineProperty(el, 'scrollTop', {
    value: 0,
    writable: true,
    configurable: true,
  })
  Object.defineProperty(el, 'scrollLeft', {
    value: 0,
    writable: true,
    configurable: true,
  })
  Object.defineProperty(el, 'scrollHeight', {
    value: 500,
    writable: true,
    configurable: true,
  })
  Object.defineProperty(el, 'scrollWidth', {
    value: 500,
    writable: true,
    configurable: true,
  })
  Object.defineProperty(el, 'clientHeight', {
    value: 200,
    writable: true,
    configurable: true,
  })
  Object.defineProperty(el, 'clientWidth', {
    value: 200,
    writable: true,
    configurable: true,
  })

  for (const [key, value] of Object.entries(overrides)) {
    Object.defineProperty(el, key, {
      value,
      writable: true,
      configurable: true,
    })
  }

  return el
}

function setScrollPosition(
  el: Element,
  props: { scrollTop?: number; scrollLeft?: number }
) {
  if (props.scrollTop !== undefined) {
    Object.defineProperty(el, 'scrollTop', {
      value: props.scrollTop,
      writable: true,
      configurable: true,
    })
  }
  if (props.scrollLeft !== undefined) {
    Object.defineProperty(el, 'scrollLeft', {
      value: props.scrollLeft,
      writable: true,
      configurable: true,
    })
  }
}

const inactive = { reached: false, remaining: 0 }

describe('createScrollState', () => {
  describe('get', () => {
    it('returns all inactive when element is null', () => {
      const scroll = createScrollState({ element: null })
      expect(scroll.get()).toEqual({
        top: inactive,
        bottom: inactive,
        left: inactive,
        right: inactive,
      })
    })

    it('returns correct remaining distances at initial position', () => {
      const el = createMockElement({
        scrollHeight: 500,
        clientHeight: 200,
        scrollWidth: 500,
        clientWidth: 200,
      })
      const scroll = createScrollState({ element: el })
      const state = scroll.get()

      expect(state.top).toEqual({ reached: true, remaining: 0 })
      expect(state.bottom).toEqual({ reached: false, remaining: 300 })
      expect(state.left).toEqual({ reached: true, remaining: 0 })
      expect(state.right).toEqual({ reached: false, remaining: 300 })
    })

    it('returns top.reached=false and remaining when scrolled past threshold', () => {
      const el = createMockElement({ scrollHeight: 500, clientHeight: 200 })
      setScrollPosition(el, { scrollTop: 50 })

      const scroll = createScrollState({ element: el, threshold: 10 })
      expect(scroll.get().top).toEqual({ reached: false, remaining: 50 })
    })

    it('returns top.reached=true when within threshold of top', () => {
      const el = createMockElement()
      setScrollPosition(el, { scrollTop: 5 })

      const scroll = createScrollState({ element: el, threshold: 10 })
      expect(scroll.get().top.reached).toBe(true)
      expect(scroll.get().top.remaining).toBe(5)
    })

    it('returns bottom.reached=true when scrolled to the end', () => {
      const el = createMockElement({ scrollHeight: 500, clientHeight: 200 })
      setScrollPosition(el, { scrollTop: 300 })

      const scroll = createScrollState({ element: el })
      expect(scroll.get().bottom).toEqual({ reached: true, remaining: 0 })
    })

    it('returns bottom.reached=true when within threshold of end', () => {
      const el = createMockElement({ scrollHeight: 500, clientHeight: 200 })
      setScrollPosition(el, { scrollTop: 295 })

      const scroll = createScrollState({ element: el, threshold: 10 })
      expect(scroll.get().bottom.reached).toBe(true)
      expect(scroll.get().bottom.remaining).toBe(5)
    })

    it('returns left.reached=false when scrolled horizontally past threshold', () => {
      const el = createMockElement()
      setScrollPosition(el, { scrollLeft: 50 })

      const scroll = createScrollState({
        element: el,
        direction: 'horizontal',
        threshold: 10,
      })
      expect(scroll.get().left).toEqual({ reached: false, remaining: 50 })
    })

    it('returns right.reached=true when scrolled to the right end', () => {
      const el = createMockElement({ scrollWidth: 500, clientWidth: 200 })
      setScrollPosition(el, { scrollLeft: 300 })

      const scroll = createScrollState({ element: el, direction: 'horizontal' })
      expect(scroll.get().right).toEqual({ reached: true, remaining: 0 })
    })

    it('tracks only vertical when direction is vertical', () => {
      const el = createMockElement()
      setScrollPosition(el, { scrollTop: 50, scrollLeft: 50 })

      const scroll = createScrollState({ element: el, direction: 'vertical' })
      const state = scroll.get()
      expect(state.top.reached).toBe(false)
      expect(state.top.remaining).toBe(50)
      expect(state.left).toEqual(inactive)
      expect(state.right).toEqual(inactive)
    })

    it('tracks only horizontal when direction is horizontal', () => {
      const el = createMockElement()
      setScrollPosition(el, { scrollTop: 50, scrollLeft: 50 })

      const scroll = createScrollState({ element: el, direction: 'horizontal' })
      const state = scroll.get()
      expect(state.top).toEqual(inactive)
      expect(state.bottom).toEqual(inactive)
      expect(state.left.reached).toBe(false)
      expect(state.left.remaining).toBe(50)
    })

    it('tracks both axes by default', () => {
      const el = createMockElement()
      setScrollPosition(el, { scrollTop: 50, scrollLeft: 50 })

      const scroll = createScrollState({ element: el })
      const state = scroll.get()
      expect(state.top.reached).toBe(false)
      expect(state.top.remaining).toBe(50)
      expect(state.left.reached).toBe(false)
      expect(state.left.remaining).toBe(50)
    })

    it('supports per-side thresholds', () => {
      const el = createMockElement({
        scrollHeight: 500,
        clientHeight: 200,
        scrollWidth: 500,
        clientWidth: 200,
      })
      setScrollPosition(el, { scrollTop: 15, scrollLeft: 15 })

      const scroll = createScrollState({
        element: el,
        threshold: { top: 20, bottom: 5, left: 10, right: 30 },
      })
      const state = scroll.get()

      expect(state.top.reached).toBe(true)
      expect(state.bottom.reached).toBe(false)
      expect(state.left.reached).toBe(false)
      expect(state.right.reached).toBe(false)
    })

    it('defaults unspecified per-side thresholds to 0', () => {
      const el = createMockElement({ scrollHeight: 500, clientHeight: 200 })
      setScrollPosition(el, { scrollTop: 0 })

      const scroll = createScrollState({
        element: el,
        threshold: { bottom: 50 },
      })
      const state = scroll.get()

      expect(state.top.reached).toBe(true)
      expect(state.bottom.reached).toBe(false)
    })
  })

  describe('element getter', () => {
    it('resolves element lazily via getter in get()', () => {
      const el = createMockElement({ scrollHeight: 500, clientHeight: 200 })
      setScrollPosition(el, { scrollTop: 50 })

      const scroll = createScrollState({ element: () => el })
      const state = scroll.get()

      expect(state.top).toEqual({ reached: false, remaining: 50 })
      expect(state.bottom).toEqual({ reached: false, remaining: 250 })
    })

    it('returns inactive when getter returns null', () => {
      const scroll = createScrollState({ element: () => null })
      expect(scroll.get()).toEqual({
        top: inactive,
        bottom: inactive,
        left: inactive,
        right: inactive,
      })
    })

    it('resolves element lazily via getter in subscribe()', () => {
      const el = createMockElement()
      const scroll = createScrollState({ element: () => el })
      const callback = vi.fn()

      scroll.subscribe(callback)

      setScrollPosition(el, { scrollTop: 100 })
      el.dispatchEvent(new Event('scroll'))

      expect(callback).toHaveBeenCalledOnce()
      expect(callback).toHaveBeenCalledWith(
        expect.objectContaining({
          top: { reached: false, remaining: 100 },
        })
      )
    })

    it('handles getter transitioning from null to element', () => {
      let el: Element | null = null
      const scroll = createScrollState({ element: () => el })

      expect(scroll.get()).toEqual({
        top: inactive,
        bottom: inactive,
        left: inactive,
        right: inactive,
      })

      el = createMockElement({ scrollHeight: 500, clientHeight: 200 })
      const state = scroll.get()
      expect(state.top).toEqual({ reached: true, remaining: 0 })
      expect(state.bottom).toEqual({ reached: false, remaining: 300 })
    })

    it('subscribe calls callback with inactive when getter returns null and immediate is set', () => {
      const scroll = createScrollState({ element: () => null })
      const callback = vi.fn()

      scroll.subscribe(callback, { immediate: true })

      expect(callback).toHaveBeenCalledOnce()
      expect(callback).toHaveBeenCalledWith({
        top: inactive,
        bottom: inactive,
        left: inactive,
        right: inactive,
      })
    })
  })

  describe('subscribe', () => {
    it('calls callback on scroll event', () => {
      const el = createMockElement()
      const scroll = createScrollState({ element: el })
      const callback = vi.fn()

      scroll.subscribe(callback)

      setScrollPosition(el, { scrollTop: 100 })
      el.dispatchEvent(new Event('scroll'))

      expect(callback).toHaveBeenCalledOnce()
      expect(callback).toHaveBeenCalledWith(
        expect.objectContaining({
          top: { reached: false, remaining: 100 },
        })
      )
    })

    it('stops calling callback after unsubscribe', () => {
      const el = createMockElement()
      const scroll = createScrollState({ element: el })
      const callback = vi.fn()

      const unsubscribe = scroll.subscribe(callback)

      el.dispatchEvent(new Event('scroll'))
      expect(callback).toHaveBeenCalledOnce()

      unsubscribe()
      el.dispatchEvent(new Event('scroll'))
      expect(callback).toHaveBeenCalledOnce()
    })

    it('calls callback once with default state when element is null and immediate is set', () => {
      const scroll = createScrollState({ element: null })
      const callback = vi.fn()

      const unsubscribe = scroll.subscribe(callback, { immediate: true })

      expect(callback).toHaveBeenCalledOnce()
      expect(callback).toHaveBeenCalledWith({
        top: inactive,
        bottom: inactive,
        left: inactive,
        right: inactive,
      })
      expect(unsubscribe).not.toThrow()
    })

    it('supports multiple subscribers', () => {
      const el = createMockElement()
      const scroll = createScrollState({ element: el })
      const cb1 = vi.fn()
      const cb2 = vi.fn()

      scroll.subscribe(cb1)
      scroll.subscribe(cb2)

      setScrollPosition(el, { scrollTop: 100 })
      el.dispatchEvent(new Event('scroll'))

      expect(cb1).toHaveBeenCalledOnce()
      expect(cb2).toHaveBeenCalledOnce()
    })

    it('unsubscribing one does not affect others', () => {
      const el = createMockElement()
      const scroll = createScrollState({ element: el })
      const cb1 = vi.fn()
      const cb2 = vi.fn()

      const unsub1 = scroll.subscribe(cb1)
      scroll.subscribe(cb2)

      unsub1()

      el.dispatchEvent(new Event('scroll'))
      expect(cb1).toHaveBeenCalledTimes(0)
      expect(cb2).toHaveBeenCalledOnce()
    })
  })
})

describe('createScrollState resize and null element', () => {
  it('notifies when the element resizes (ResizeObserver)', () => {
    let resizeCallback: (() => void) | undefined
    const observe = vi.fn()
    const disconnect = vi.fn()
    class FakeResizeObserver {
      constructor(cb: () => void) {
        resizeCallback = cb
      }

      observe = observe
      disconnect = disconnect
    }

    vi.stubGlobal('ResizeObserver', FakeResizeObserver)

    const el = createMockElement({ scrollHeight: 500, clientHeight: 200 })
    const scroll = createScrollState({ element: el })
    const callback = vi.fn()
    const unsubscribe = scroll.subscribe(callback)

    expect(observe).toHaveBeenCalledWith(el)
    resizeCallback?.()
    expect(callback).toHaveBeenCalledOnce()

    unsubscribe()
    expect(disconnect).toHaveBeenCalledOnce()

    vi.unstubAllGlobals()
  })

  it('still delivers manual notifications when the element is null', () => {
    const scroll = createScrollState({ element: null })
    const callback = vi.fn()

    scroll.subscribe(callback)
    expect(callback).not.toHaveBeenCalled()

    scroll['~'].notify()
    expect(callback).toHaveBeenCalledOnce()
  })

  it('exposes the inactive state as the server snapshot', () => {
    const scroll = createScrollState({
      element: createMockElement({ scrollHeight: 500, clientHeight: 200 }),
    })
    const snapshot = scroll.getServer()
    expect(snapshot?.top).toEqual({ reached: false, remaining: 0 })
  })

  it('keeps the same reference while the position is unchanged', () => {
    const el = createMockElement()
    const scroll = createScrollState({ element: el })

    const first = scroll.get()
    expect(scroll.get()).toBe(first)

    setScrollPosition(el, { scrollTop: 100 })
    const moved = scroll.get()
    expect(moved).not.toBe(first)
    expect(moved.top).toEqual({ reached: false, remaining: 100 })
    // Untouched edges keep their reference too.
    expect(moved.left).toBe(first.left)
    expect(scroll.get()).toBe(moved)
  })
})

describe('createScrollState edge normalization', () => {
  it('treats a sub-pixel remainder as reached on every edge', () => {
    const el = createMockElement({
      scrollHeight: 2000,
      clientHeight: 765,
      scrollWidth: 2000,
      clientWidth: 765,
    })
    setScrollPosition(el, { scrollTop: 1234.5454, scrollLeft: 0.4 })

    const state = createScrollState({ element: el }).get()
    expect(state.bottom).toEqual({ reached: true, remaining: 0 })
    expect(state.left).toEqual({ reached: true, remaining: 0 })
    expect(state.top).toEqual({ reached: false, remaining: 1234.5454 })
    expect(state.right.reached).toBe(false)
    expect(state.right.remaining).toBeCloseTo(1234.6)
  })

  it('clamps overscroll (rubber-banding) into the scroll range', () => {
    const el = createMockElement({ scrollHeight: 500, clientHeight: 200 })
    const scroll = createScrollState({ element: el, direction: 'vertical' })

    setScrollPosition(el, { scrollTop: -40 })
    expect(scroll.get().top).toEqual({ reached: true, remaining: 0 })
    expect(scroll.get().bottom).toEqual({ reached: false, remaining: 300 })

    setScrollPosition(el, { scrollTop: 340 })
    expect(scroll.get().top).toEqual({ reached: false, remaining: 300 })
    expect(scroll.get().bottom).toEqual({ reached: true, remaining: 0 })
  })

  it('maps RTL scroll offsets to physical edges', () => {
    const el = createMockElement({ scrollWidth: 500, clientWidth: 200 })
    ;(el as HTMLElement).style.direction = 'rtl'
    document.body.append(el)
    const scroll = createScrollState({ element: el, direction: 'horizontal' })

    // Start of an RTL scroller is its right edge.
    expect(scroll.get().right).toEqual({ reached: true, remaining: 0 })
    expect(scroll.get().left).toEqual({ reached: false, remaining: 300 })

    setScrollPosition(el, { scrollLeft: -100 })
    expect(scroll.get().right).toEqual({ reached: false, remaining: 100 })
    expect(scroll.get().left).toEqual({ reached: false, remaining: 200 })

    setScrollPosition(el, { scrollLeft: -300 })
    expect(scroll.get().right).toEqual({ reached: false, remaining: 300 })
    expect(scroll.get().left).toEqual({ reached: true, remaining: 0 })

    // Overscroll past the left edge stays clamped.
    setScrollPosition(el, { scrollLeft: -330 })
    expect(scroll.get().left).toEqual({ reached: true, remaining: 0 })
    expect(scroll.get().right).toEqual({ reached: false, remaining: 300 })
    el.remove()
  })

  it('keeps LTR mapping at scrollLeft 0', () => {
    const el = createMockElement({ scrollWidth: 500, clientWidth: 200 })
    const state = createScrollState({
      element: el,
      direction: 'horizontal',
    }).get()
    expect(state.left).toEqual({ reached: true, remaining: 0 })
    expect(state.right).toEqual({ reached: false, remaining: 300 })
  })
})

describe('createScrollState viewport and lifecycle', () => {
  const scrollProps = [
    'scrollTop',
    'scrollLeft',
    'scrollHeight',
    'scrollWidth',
    'clientHeight',
    'clientWidth',
  ] as const

  function mockRoot(root: Element) {
    const values = {
      scrollTop: 0,
      scrollLeft: 0,
      scrollHeight: 3000,
      scrollWidth: 800,
      clientHeight: 600,
      clientWidth: 800,
    }
    for (const key of scrollProps) {
      Object.defineProperty(root, key, {
        value: values[key],
        writable: true,
        configurable: true,
      })
    }
    return () => {
      for (const key of scrollProps) {
        delete (root as unknown as Record<string, unknown>)[key]
      }
    }
  }

  it('listens on window for the document scroller', () => {
    const root = document.documentElement
    const restore = mockRoot(root)

    try {
      const scroll = createScrollState({ element: root, direction: 'vertical' })
      const callback = vi.fn()
      const unsubscribe = scroll.subscribe(callback)

      setScrollPosition(root, { scrollTop: 2400 })
      window.dispatchEvent(new Event('scroll'))
      expect(callback).toHaveBeenCalledOnce()
      expect(callback).toHaveBeenLastCalledWith(
        expect.objectContaining({
          bottom: { reached: true, remaining: 0 },
        })
      )

      window.dispatchEvent(new Event('resize'))
      expect(callback).toHaveBeenCalledTimes(2)

      unsubscribe()
      window.dispatchEvent(new Event('scroll'))
      window.dispatchEvent(new Event('resize'))
      expect(callback).toHaveBeenCalledTimes(2)
    } finally {
      restore()
    }
  })

  it('treats document.body and document.scrollingElement as the viewport', () => {
    for (const element of [document.body, document.scrollingElement]) {
      const scroll = createScrollState({ element })
      const callback = vi.fn()
      const unsubscribe = scroll.subscribe(callback)

      window.dispatchEvent(new Event('scroll'))
      expect(callback).toHaveBeenCalledOnce()
      unsubscribe()
    }
  })

  it('re-attaches listeners after a full unsubscribe', () => {
    const el = createMockElement()
    const scroll = createScrollState({ element: el })

    const first = vi.fn()
    scroll.subscribe(first)()
    el.dispatchEvent(new Event('scroll'))
    expect(first).not.toHaveBeenCalled()

    const second = vi.fn()
    const unsubscribe = scroll.subscribe(second)
    setScrollPosition(el, { scrollTop: 100 })
    el.dispatchEvent(new Event('scroll'))
    expect(second).toHaveBeenCalledOnce()
    expect(second).toHaveBeenCalledWith(
      expect.objectContaining({ top: { reached: false, remaining: 100 } })
    )
    unsubscribe()
  })
})
