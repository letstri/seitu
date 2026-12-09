import type { ServerReadable, Subscribable } from '../../core'
import { createReadableSubscription, createSubscription } from '../../core'

export type ScrollDirection = 'vertical' | 'horizontal' | 'both'

export interface ScrollStateEdge {
  reached: boolean
  remaining: number
}

export interface ScrollStateValue {
  top: ScrollStateEdge
  bottom: ScrollStateEdge
  left: ScrollStateEdge
  right: ScrollStateEdge
}

export interface ScrollStateThreshold {
  top?: number
  bottom?: number
  left?: number
  right?: number
}

export interface ScrollState
  extends Subscribable<ScrollStateValue>, ServerReadable<ScrollStateValue> {}

export interface ScrollStateOptions {
  /**
   * Element to observe, or a getter. The getter is resolved once, when the
   * first subscriber attaches; a later change to what it returns is not
   * tracked. In React pass the element from a callback ref and list it in
   * `deps` so the subscription is rebuilt on mount, unmount, and remount.
   */
  element: Element | null | (() => Element | null)
  /**
   * @default 'both'
   */
  direction?: ScrollDirection
  /**
   * @default 0
   */
  threshold?: number | ScrollStateThreshold
}

const inactive: ScrollStateEdge = { reached: false, remaining: 0 }
const inactiveState: ScrollStateValue = {
  top: inactive,
  bottom: inactive,
  left: inactive,
  right: inactive,
}

/**
 * Tracks an element's scroll position relative to each edge. Notifies on
 * `scroll` and `ResizeObserver` (not inner content growth — call `'~'.notify()`
 * after that). The element getter is resolved on first subscribe; recreate the
 * handle if the element identity changes (React: `deps`). Pass
 * `document.scrollingElement` to track the page. RTL scrollers are mapped to
 * physical `left`/`right`, overscroll is clamped to the scroll range, and a
 * sub-pixel `remaining` (zoom, HiDPI) counts as `0`.
 *
 * @example Vanilla
 * ```ts twoslash
 * import { createScrollState } from 'seitu/web'
 *
 * const scroll = createScrollState({
 *   element: document.querySelector('.container'),
 *   direction: 'vertical',
 *   threshold: 10,
 * })
 *
 * scroll.subscribe(state => {
 *   console.log(state.top.reached)
 *   console.log(state.top.remaining)
 *   console.log(state.bottom.reached)
 *   console.log(state.bottom.remaining)
 * })
 *
 * const state = scroll.get()
 * console.log(state)
 * ```
 *
 * @example React (callback ref)
 * ```tsx twoslash title="page.tsx"
 * 'use client'
 *
 * import * as React from 'react'
 * import { createScrollState } from 'seitu/web'
 * import { useSubscription } from 'seitu/react'
 *
 * function Layout() {
 *   const [ref, setRef] = React.useState<HTMLDivElement | null>(null)
 *   const state = useSubscription(() => createScrollState({
 *     element: ref,
 *     threshold: 10,
 *   }), { deps: [ref] })
 *
 *   return (
 *     <div ref={setRef}>
 *       {state.top.reached ? 'at the top' : 'scrolled'}
 *     </div>
 *   )
 * }
 * ```
 */
export function createScrollState(options: ScrollStateOptions): ScrollState {
  const { direction = 'both', threshold: rawThreshold = 0 } = options

  const t =
    typeof rawThreshold === 'number'
      ? {
          top: rawThreshold,
          bottom: rawThreshold,
          left: rawThreshold,
          right: rawThreshold,
        }
      : {
          top: rawThreshold.top ?? 0,
          bottom: rawThreshold.bottom ?? 0,
          left: rawThreshold.left ?? 0,
          right: rawThreshold.right ?? 0,
        }

  const resolveElement = () =>
    typeof options.element === 'function' ? options.element() : options.element

  const vertical = direction !== 'horizontal'
  const horizontal = direction !== 'vertical'

  // Reuse the previous edge object when it is unchanged, so `get()` keeps its
  // reference between scroll events and bindings skip deep comparison.
  const edge = (
    prev: ScrollStateEdge,
    remaining: number,
    range: number,
    threshold: number
  ): ScrollStateEdge => {
    // Clamp overscroll (iOS rubber-banding) into the scrollable range, and
    // treat a sub-pixel leftover (fractional offsets under zoom / HiDPI) as 0.
    const clamped = Math.min(Math.max(remaining, 0), range)
    const value = clamped < 1 ? 0 : clamped
    const reached = value <= threshold

    return prev.remaining === value && prev.reached === reached
      ? prev
      : { reached, remaining: value }
  }

  // `direction` needs a style read, so it is cached while subscribed and
  // refreshed on resize or a manual notify.
  let rtlCache: { element: Element; rtl: boolean } | undefined
  let observed = false

  const isRtl = (element: Element) => {
    if (rtlCache?.element === element) {
      return rtlCache.rtl
    }

    const rtl = getComputedStyle(element).direction === 'rtl'
    if (observed) {
      rtlCache = { element, rtl }
    }

    return rtl
  }

  let last = inactiveState

  const get = (): ScrollStateValue => {
    const element = resolveElement()

    if (!element) {
      return inactiveState
    }

    let top = inactive
    let bottom = inactive
    let left = inactive
    let right = inactive

    if (vertical) {
      const { scrollTop } = element
      const range = Math.max(0, element.scrollHeight - element.clientHeight)
      top = edge(last.top, scrollTop, range, t.top)
      bottom = edge(last.bottom, range - scrollTop, range, t.bottom)
    }

    if (horizontal) {
      const { scrollLeft } = element
      const range = Math.max(0, element.scrollWidth - element.clientWidth)
      // RTL: `scrollLeft` is 0 at the right edge and negative toward the left.
      const fromLeft =
        scrollLeft < 0 || (scrollLeft === 0 && isRtl(element))
          ? range + scrollLeft
          : scrollLeft
      left = edge(last.left, fromLeft, range, t.left)
      right = edge(last.right, range - fromLeft, range, t.right)
    }

    if (
      top !== last.top ||
      bottom !== last.bottom ||
      left !== last.left ||
      right !== last.right
    ) {
      last = { top, bottom, left, right }
    }

    return last
  }

  const { subscribe, notify: notifySubscribers } = createSubscription({
    onFirstSubscribe() {
      const element = resolveElement()
      if (!element) {
        return
      }

      observed = true
      const onScroll = () => notifySubscribers()
      const onResize = () => notify()
      const doc = element.ownerDocument
      const view = doc.defaultView
      // The viewport scroller fires `scroll` on the document/window, not on
      // `<html>` / `<body>`, and resizes with the window.
      const isViewport =
        element === doc.documentElement ||
        element === doc.body ||
        element === doc.scrollingElement
      const scrollTarget: EventTarget = isViewport && view ? view : element

      scrollTarget.addEventListener('scroll', onScroll, { passive: true })
      if (isViewport) {
        view?.addEventListener('resize', onResize, { passive: true })
      }

      const observer =
        typeof ResizeObserver === 'undefined'
          ? undefined
          : new ResizeObserver(onResize)
      observer?.observe(element)

      return () => {
        scrollTarget.removeEventListener('scroll', onScroll)
        if (isViewport) {
          view?.removeEventListener('resize', onResize)
        }
        observer?.disconnect()
        observed = false
        rtlCache = undefined
      }
    },
  })

  const notify = () => {
    rtlCache = undefined
    notifySubscribers()
  }

  return createReadableSubscription(get, subscribe, notify, () => inactiveState)
}
