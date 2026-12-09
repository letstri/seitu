import type { ServerReadable, Subscribable } from '../../core'
import { createReadableSubscription, createSubscription } from '../../core'

export interface ElementSizeValue {
  width: number
  height: number
}

export interface ElementSize
  extends Subscribable<ElementSizeValue>, ServerReadable<ElementSizeValue> {}

export interface ElementSizeOptions {
  /**
   * Element to observe, or a getter. The getter is resolved once, when the
   * first subscriber attaches; a later change to what it returns is not
   * tracked. In React pass the element from a callback ref and list it in
   * `deps` so the subscription is rebuilt on mount, unmount, and remount.
   */
  element: Element | null | (() => Element | null)
  /**
   * Which box to measure, same as `ResizeObserver`'s `box` option.
   * @default 'border-box'
   */
  box?: 'content-box' | 'border-box'
}

const emptySize: ElementSizeValue = { width: 0, height: 0 }

const isSvgGraphic = (element: Element): element is SVGGraphicsElement =>
  'getBBox' in element &&
  (element as SVGGraphicsElement).ownerSVGElement != null

const px = (value: string) => Number.parseFloat(value) || 0

function fromComputed(
  style: CSSStyleDeclaration,
  width: number,
  height: number,
  box: 'content-box' | 'border-box'
): ElementSizeValue {
  const extraX =
    px(style.paddingLeft) +
    px(style.paddingRight) +
    px(style.borderLeftWidth) +
    px(style.borderRightWidth)
  const extraY =
    px(style.paddingTop) +
    px(style.paddingBottom) +
    px(style.borderTopWidth) +
    px(style.borderBottomWidth)
  const isBorderBox = style.boxSizing === 'border-box'

  if (box === 'border-box') {
    return isBorderBox
      ? { width, height }
      : { width: width + extraX, height: height + extraY }
  }

  return isBorderBox
    ? {
        width: Math.max(0, width - extraX),
        height: Math.max(0, height - extraY),
      }
    : { width, height }
}

/**
 * Tracks an element's width and height through `ResizeObserver`. Sizes ignore
 * CSS transforms. A null element, a hidden or inline element, and the server
 * snapshot are `0 × 0`. While subscribed, `get()` returns the observer's last
 * measurement; otherwise it measures from computed style (non-root SVG
 * elements use `getBBox()`).
 *
 * @example Vanilla
 * ```ts twoslash
 * import { createElementSize } from 'seitu/web'
 *
 * const size = createElementSize({
 *   element: document.querySelector('.container'),
 * })
 *
 * size.subscribe(({ width, height }) => {
 *   console.log(width, height)
 * })
 *
 * const { width } = size.get()
 * console.log(width)
 * ```
 *
 * @example React (callback ref)
 * ```tsx twoslash title="page.tsx"
 * 'use client'
 *
 * import * as React from 'react'
 * import { createElementSize } from 'seitu/web'
 * import { useSubscription } from 'seitu/react'
 *
 * function Panel() {
 *   const [ref, setRef] = React.useState<HTMLDivElement | null>(null)
 *   const size = useSubscription(() => createElementSize({
 *     element: ref,
 *   }), { deps: [ref] })
 *
 *   return (
 *     <div ref={setRef}>
 *       {size.width} × {size.height}
 *     </div>
 *   )
 * }
 * ```
 */
export function createElementSize(options: ElementSizeOptions): ElementSize {
  const { box = 'border-box' } = options

  const resolveElement = () =>
    typeof options.element === 'function' ? options.element() : options.element

  // Fallback measurement for reads outside a ResizeObserver callback. Unlike
  // ResizeObserver's content box, a computed width includes the scrollbar.
  const measure = (): ElementSizeValue => {
    const element = resolveElement()

    if (!element) {
      return emptySize
    }

    // Non-root SVG elements have no CSS box; ResizeObserver reports their
    // bounding box for both boxes.
    if (isSvgGraphic(element)) {
      try {
        const { width, height } = element.getBBox()
        return { width, height }
      } catch {
        // Firefox throws for elements that are not rendered.
        return emptySize
      }
    }

    const style = getComputedStyle(element)

    // Hidden elements and boxes that are not laid out (inline, `contents`,
    // detached) report `auto` or an empty string; ResizeObserver sees 0 × 0.
    if (style.display === 'none' || style.display === 'contents') {
      return emptySize
    }

    const width = Number.parseFloat(style.width)
    const height = Number.parseFloat(style.height)

    if (Number.isNaN(width) && Number.isNaN(height)) {
      return emptySize
    }

    return fromComputed(
      style,
      Number.isNaN(width) ? 0 : width,
      Number.isNaN(height) ? 0 : height,
      box
    )
  }

  // Reads the selected box from a ResizeObserver entry, or `undefined` when
  // the browser lacks `borderBoxSize` and the border box must be computed.
  const fromEntry = (
    entry: ResizeObserverEntry
  ): ElementSizeValue | undefined => {
    if (box === 'content-box') {
      // `contentRect` is physical and supported everywhere.
      const { width, height } = entry.contentRect
      return { width, height }
    }

    const sizes = entry.borderBoxSize as
      | ResizeObserverEntry['borderBoxSize']
      | ResizeObserverSize
      | undefined
    // Firefox < 92 exposed a single object instead of an array.
    const size = sizes && ('inlineSize' in sizes ? sizes : sizes[0])
    if (!size) {
      return undefined
    }

    // `inlineSize` / `blockSize` are logical; swap in vertical writing modes.
    const vertical = /^(?:vertical|sideways)/u.test(
      getComputedStyle(entry.target).writingMode
    )

    return vertical
      ? { width: size.blockSize, height: size.inlineSize }
      : { width: size.inlineSize, height: size.blockSize }
  }

  let last = emptySize
  // While observed, the size only changes when ResizeObserver fires, so reads
  // reuse the observer's value instead of forcing a style recalc each time.
  let observed = false
  let stale = true

  const commit = (next: ElementSizeValue) => {
    if (next.width !== last.width || next.height !== last.height) {
      last = next
    }
  }

  const get = (): ElementSizeValue => {
    if (observed && !stale) {
      return last
    }

    commit(measure())
    stale = !observed

    return last
  }

  const { subscribe, notify: notifySubscribers } = createSubscription({
    onFirstSubscribe() {
      const element = resolveElement()
      if (!element || typeof ResizeObserver === 'undefined') {
        return
      }

      const observer = new ResizeObserver((entries) => {
        const entry = entries?.at(-1)
        const next = entry && fromEntry(entry)

        if (next) {
          commit(next)
          stale = false
        } else {
          stale = true
        }

        notifySubscribers()
      })
      observer.observe(element, { box })
      observed = true
      stale = true

      return () => {
        observer.disconnect()
        observed = false
      }
    },
  })

  // A manual notify re-measures from computed style.
  const notify = () => {
    stale = true
    notifySubscribers()
  }

  return createReadableSubscription(get, subscribe, notify, () => emptySize)
}
