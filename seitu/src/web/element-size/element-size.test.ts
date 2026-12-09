import { afterEach, describe, expect, it, vi } from 'vitest'

import { createElementSize } from './index'

function createElement(style: string) {
  const el = document.createElement('div')
  el.setAttribute('style', style)
  document.body.append(el)
  return el
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

describe('createElementSize', () => {
  it('returns 0 × 0 for a null element and on the server', () => {
    const size = createElementSize({ element: null })
    expect(size.get()).toEqual({ width: 0, height: 0 })
    expect(size.getServer()).toEqual({ width: 0, height: 0 })
  })

  it('measures the border box by default', () => {
    const el = createElement(
      'width: 100px; height: 50px; padding: 10px; border: 2px solid'
    )
    expect(createElementSize({ element: el }).get()).toEqual({
      width: 124,
      height: 74,
    })
  })

  it('measures the content box', () => {
    const el = createElement(
      'width: 100px; height: 50px; padding: 10px; border: 2px solid'
    )
    expect(
      createElementSize({ element: el, box: 'content-box' }).get()
    ).toEqual({ width: 100, height: 50 })
  })

  it('accounts for box-sizing: border-box', () => {
    const el = createElement(
      'box-sizing: border-box; width: 100px; height: 50px; padding: 10px; border: 2px solid'
    )
    expect(createElementSize({ element: el }).get()).toEqual({
      width: 100,
      height: 50,
    })
    expect(
      createElementSize({ element: el, box: 'content-box' }).get()
    ).toEqual({ width: 76, height: 26 })
  })

  it('resolves a getter', () => {
    const el = createElement('width: 30px; height: 20px')
    expect(createElementSize({ element: () => el }).get()).toEqual({
      width: 30,
      height: 20,
    })
  })

  it('observes the element and notifies on resize', () => {
    let resize: (() => void) | undefined
    const observe = vi.fn()
    const disconnect = vi.fn()
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          resize = cb
        }

        observe = observe
        disconnect = disconnect
      }
    )

    const el = createElement('width: 100px; height: 50px')
    const size = createElementSize({ element: el })
    const callback = vi.fn()
    const unsubscribe = size.subscribe(callback)

    expect(observe).toHaveBeenCalledWith(el, { box: 'border-box' })

    el.style.width = '200px'
    resize?.()
    expect(callback).toHaveBeenCalledWith({ width: 200, height: 50 })

    unsubscribe()
    expect(disconnect).toHaveBeenCalledOnce()
  })

  it('keeps the same reference while the size is unchanged', () => {
    const el = createElement('width: 100px; height: 50px')
    const size = createElementSize({ element: el })

    const first = size.get()
    expect(size.get()).toBe(first)

    el.style.width = '120px'
    expect(size.get()).toEqual({ width: 120, height: 50 })
  })

  it('measures once per resize while observed', () => {
    let resize: (() => void) | undefined
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          resize = cb
        }

        observe() {}
        disconnect() {}
      }
    )
    const getComputedStyle = vi.spyOn(window, 'getComputedStyle')

    const el = createElement('width: 100px; height: 50px')
    const size = createElementSize({ element: el })
    const unsubscribe = size.subscribe(() => {})

    size.get()
    size.get()
    expect(getComputedStyle).toHaveBeenCalledOnce()

    el.style.width = '200px'
    resize?.()
    expect(size.get()).toEqual({ width: 200, height: 50 })
    size.get()
    expect(getComputedStyle).toHaveBeenCalledTimes(2)

    // A manual notify re-measures, as before.
    el.style.width = '300px'
    size['~'].notify()
    expect(size.get()).toEqual({ width: 300, height: 50 })

    unsubscribe()
    getComputedStyle.mockRestore()
  })
})

type ResizeCallback = (entries?: Partial<ResizeObserverEntry>[]) => void

function stubResizeObserver() {
  const observers: { callback: ResizeCallback; disconnect: () => void }[] = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      callback: ResizeCallback
      disconnect = vi.fn()

      constructor(callback: ResizeCallback) {
        this.callback = callback
        observers.push(this)
      }

      observe() {}
    }
  )
  return observers
}

function entry(
  target: Element,
  border: { inlineSize: number; blockSize: number } | undefined,
  content: { width: number; height: number }
): Partial<ResizeObserverEntry> {
  return {
    target,
    borderBoxSize: border ? [border] : (undefined as never),
    contentRect: content as DOMRectReadOnly,
  }
}

describe('createElementSize edge cases', () => {
  it('measures a 0px box with padding and border', () => {
    const el = createElement(
      'width: 0px; height: 0px; padding: 10px; border: 2px solid'
    )
    expect(createElementSize({ element: el }).get()).toEqual({
      width: 24,
      height: 24,
    })
    expect(
      createElementSize({ element: el, box: 'content-box' }).get()
    ).toEqual({ width: 0, height: 0 })
  })

  it('returns 0 × 0 for display: none even with explicit sizes', () => {
    const el = createElement('display: none; width: 100px; height: 50px')
    expect(createElementSize({ element: el }).get()).toEqual({
      width: 0,
      height: 0,
    })
  })

  it('measures non-root SVG elements with getBBox()', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    svg.append(rect)
    document.body.append(svg)
    Object.defineProperty(rect, 'getBBox', {
      value: () => ({ x: 0, y: 0, width: 40, height: 30 }),
      configurable: true,
    })

    expect(createElementSize({ element: rect }).get()).toEqual({
      width: 40,
      height: 30,
    })

    Object.defineProperty(rect, 'getBBox', {
      value: () => {
        throw new Error('not rendered')
      },
    })
    expect(createElementSize({ element: rect }).get()).toEqual({
      width: 0,
      height: 0,
    })
  })

  it('uses the ResizeObserver entry while observed', () => {
    const observers = stubResizeObserver()
    const el = createElement('width: 100px; height: 50px')
    const size = createElementSize({ element: el })
    const callback = vi.fn()
    const unsubscribe = size.subscribe(callback)

    const getComputedStyle = vi.spyOn(window, 'getComputedStyle')
    observers[0].callback([
      entry(el, { inlineSize: 117, blockSize: 61 }, { width: 100, height: 50 }),
    ])
    expect(callback).toHaveBeenLastCalledWith({ width: 117, height: 61 })
    const first = size.get()
    expect(first).toEqual({ width: 117, height: 61 })

    // Same size again keeps the reference.
    observers[0].callback([
      entry(el, { inlineSize: 117, blockSize: 61 }, { width: 100, height: 50 }),
    ])
    expect(size.get()).toBe(first)
    // Only the writing-mode lookup touches computed style.
    expect(getComputedStyle.mock.calls.every(([target]) => target === el)).toBe(
      true
    )

    unsubscribe()
    getComputedStyle.mockRestore()
  })

  it('swaps logical sizes in vertical writing modes', () => {
    const observers = stubResizeObserver()
    const el = createElement('writing-mode: vertical-rl')
    const size = createElementSize({ element: el })
    const unsubscribe = size.subscribe(() => {})

    observers[0].callback([
      entry(el, { inlineSize: 80, blockSize: 20 }, { width: 20, height: 80 }),
    ])
    expect(size.get()).toEqual({ width: 20, height: 80 })
    unsubscribe()
  })

  it('uses contentRect for the content box', () => {
    const observers = stubResizeObserver()
    const el = createElement('width: 10px; height: 10px')
    const size = createElementSize({ element: el, box: 'content-box' })
    const unsubscribe = size.subscribe(() => {})

    observers[0].callback([entry(el, undefined, { width: 33, height: 44 })])
    expect(size.get()).toEqual({ width: 33, height: 44 })
    unsubscribe()
  })

  it('falls back to computed style without borderBoxSize', () => {
    const observers = stubResizeObserver()
    const el = createElement(
      'width: 100px; height: 50px; padding: 10px; border: 2px solid'
    )
    const size = createElementSize({ element: el })
    const unsubscribe = size.subscribe(() => {})

    el.style.width = '200px'
    observers[0].callback([entry(el, undefined, { width: 200, height: 50 })])
    expect(size.get()).toEqual({ width: 224, height: 74 })
    unsubscribe()
  })

  it('handles a null element at subscribe time', () => {
    const observers = stubResizeObserver()
    const size = createElementSize({ element: () => null })
    const callback = vi.fn()
    const unsubscribe = size.subscribe(callback, { immediate: true })

    expect(observers).toHaveLength(0)
    expect(callback).toHaveBeenCalledWith({ width: 0, height: 0 })
    size['~'].notify()
    expect(callback).toHaveBeenCalledTimes(2)
    expect(unsubscribe).not.toThrow()
  })

  it('re-observes after a full unsubscribe', () => {
    const observers = stubResizeObserver()
    const el = createElement('width: 10px; height: 10px')
    const size = createElementSize({ element: el })

    size.subscribe(() => {})()
    expect(observers[0].disconnect).toHaveBeenCalledOnce()

    const seen: unknown[] = []
    const unsubscribe = size.subscribe((value) => seen.push(value))
    expect(observers).toHaveLength(2)

    el.style.width = '50px'
    observers[1].callback()
    expect(seen).toEqual([{ width: 50, height: 10 }])

    // Unobserved reads measure fresh again.
    unsubscribe()
    el.style.width = '60px'
    expect(size.get()).toEqual({ width: 60, height: 10 })
  })
})
