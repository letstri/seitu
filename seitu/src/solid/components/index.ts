import type { Accessor, JSX } from 'solid-js'

import type { Readable, Subscribable } from '../../core'
import type { UseSubscriptionOptions } from '../hooks'
import { useSubscription } from '../hooks'

export interface SubscriptionProps<
  S extends Subscribable<any> & Readable<any>,
  R = S['~']['output'],
> extends Pick<UseSubscriptionOptions<S, R>, 'selector'> {
  value: S
  children: (value: Accessor<R>) => JSX.Element
}

/**
 * Subscribes to a value and passes an accessor to `children` (runs once; call
 * `value()` in JSX). Prefer over the primitive when you want a component API.
 * Both `value` and `selector` are reactive props: a new `value` handle
 * re-subscribes, a new `selector` only re-selects.
 *
 * @example Basic usage
 * ```tsx
 * import { createWebStorage } from 'seitu/web'
 * import { Subscription } from 'seitu/solid'
 * import * as z from 'zod'
 *
 * const sessionStorage = createWebStorage({
 *   type: 'sessionStorage',
 *   schemas: { count: z.number(), name: z.string() },
 *   defaultValues: { count: 0, name: '' },
 * })
 *
 * function Page() {
 *   return (
 *     <Subscription value={sessionStorage}>
 *       {value => <div>{value().count}</div>}
 *     </Subscription>
 *   )
 * }
 * ```
 *
 * @example With selector
 * ```tsx
 * import { createWebStorage } from 'seitu/web'
 * import { Subscription } from 'seitu/solid'
 * import * as z from 'zod'
 *
 * const sessionStorage = createWebStorage({
 *   type: 'sessionStorage',
 *   schemas: { count: z.number(), name: z.string() },
 *   defaultValues: { count: 0, name: '' },
 * })
 *
 * function Page() {
 *   return (
 *     <Subscription value={sessionStorage} selector={v => v.count}>
 *       {count => <div>{count()}</div>}
 *     </Subscription>
 *   )
 * }
 * ```
 */
export function Subscription<
  S extends Subscribable<any> & Readable<any>,
  R = S['~']['output'],
>(props: SubscriptionProps<S, R>): JSX.Element {
  // Read `props.selector` inside the selector so swapping it re-selects
  // (tracked by the hook's selector memo) without re-subscribing.
  const value = useSubscription<S, R>(() => props.value, {
    selector: (v) => (props.selector ? props.selector(v) : v),
  })

  return props.children(value)
}
