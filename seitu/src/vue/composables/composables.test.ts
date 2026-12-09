import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Component } from 'vue'
import {
  createApp,
  createSSRApp,
  defineComponent,
  effectScope,
  h,
  nextTick,
  ref,
  shallowRef,
} from 'vue'
import { renderToString } from 'vue/server-renderer'
import * as z from 'zod'

import { createDebouncedFn } from '../../core/debounced-fn'
import { createStore } from '../../core/store'
import {
  createReadableSubscription,
  createSubscription,
} from '../../core/subscription'
import { createThrottledFn } from '../../core/throttled-fn'
import { createWebStorage } from '../../web/web-storage'
import type { WebStorageValue } from '../../web/web-storage-value'
import { createWebStorageValue } from '../../web/web-storage-value'
import { useSubscription } from './index'

function mount(component: Component): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(component)
  app.mount(host)
  return host
}

afterEach(() => {
  window.sessionStorage.clear()
  vi.restoreAllMocks()
  vi.useRealTimers()
  document.body.innerHTML = ''
})

/** A store whose `getServer()` differs from `get()`, counting live subscribers. */
function createServerAwareStore(server: string, client: string) {
  const store = createStore(client)
  let subscribers = 0
  const handle = {
    ...createReadableSubscription(
      store.get,
      (cb, opts) => {
        subscribers++
        const unsubscribe = store.subscribe(cb, opts)
        return () => {
          subscribers--
          unsubscribe()
        }
      },
      store['~'].notify,
      () => server
    ),
    set: store.set,
  }
  return { handle, subscribers: () => subscribers }
}

const TEST_KEY = 'seitu-vue-test-key'

describe('useSubscription', () => {
  describe('no selector', () => {
    it('should return the value', () => {
      const subscription = {
        get: () => 1,
        subscribe: () => () => {},
        '~': {
          notify: () => {},
          output: null as unknown as number,
        },
      }

      const comp = defineComponent({
        setup() {
          const value = useSubscription(subscription)
          return () =>
            h('span', { 'data-testid': 'value' }, String(value.value))
        },
      })

      const wrapper = mount(comp)
      expect(wrapper.textContent).toBe('1')
    })

    it('should update when session storage value changes', async () => {
      const storage = createWebStorageValue({
        type: 'sessionStorage',
        schema: z.number(),
        key: TEST_KEY,
        defaultValue: 0,
      })

      const comp = defineComponent({
        setup() {
          const value = useSubscription(storage)
          return () =>
            h('span', { 'data-testid': 'value' }, String(value.value))
        },
      })

      const wrapper = mount(comp)
      expect(wrapper.textContent).toBe('0')

      storage.set(42)
      await nextTick()
      expect(wrapper.textContent).toBe('42')
    })
  })

  describe('with selector', () => {
    it('should update when selected value changes', async () => {
      const storage = createWebStorage({
        type: 'sessionStorage',
        schemas: { count: z.number() },
        defaultValues: { count: 0 },
      })

      const comp = defineComponent({
        setup() {
          const value = useSubscription(storage, { selector: (v) => v.count })
          return () => h('span', null, String(value.value))
        },
      })

      const wrapper = mount(comp)
      expect(wrapper.textContent).toBe('0')

      storage.set({ count: 42 })
      await nextTick()
      expect(wrapper.textContent).toBe('42')
    })

    it('should not trigger when selected value is deeply equal', async () => {
      const storage = createWebStorage({
        type: 'sessionStorage',
        schemas: { count: z.number(), name: z.string() },
        defaultValues: { count: 0, name: '' },
      })

      let renderCount = 0

      const comp = defineComponent({
        setup() {
          const value = useSubscription(storage, { selector: (v) => v.count })
          return () => {
            renderCount++
            return h('span', null, String(value.value))
          }
        },
      })

      const wrapper = mount(comp)
      expect(wrapper.textContent).toBe('0')
      expect(renderCount).toBe(1)

      storage.set({ count: 1, name: 'test' })
      await nextTick()
      expect(wrapper.textContent).toBe('1')
      expect(renderCount).toBe(2)

      storage.set({ count: 1, name: 'new test' })
      await nextTick()
      expect(wrapper.textContent).toBe('1')
      expect(renderCount).toBe(2)
    })
  })

  describe('with custom isEqual', () => {
    it('should use custom comparator instead of deepEqual', async () => {
      const storage = createWebStorage({
        type: 'sessionStorage',
        schemas: { count: z.number(), name: z.string() },
        defaultValues: { count: 0, name: '' },
      })

      let renderCount = 0

      const comp = defineComponent({
        setup() {
          const value = useSubscription(storage, {
            isEqual: (a, b) => a.count === b.count,
          })
          return () => {
            renderCount++
            return h('span', null, value.value.name)
          }
        },
      })

      const wrapper = mount(comp)
      expect(renderCount).toBe(1)
      expect(wrapper.textContent).toBe('')

      storage.set({ count: 0, name: 'changed' })
      await nextTick()
      expect(renderCount).toBe(1)
      expect(wrapper.textContent).toBe('')

      storage.set({ count: 1, name: 'changed' })
      await nextTick()
      expect(renderCount).toBe(2)
      expect(wrapper.textContent).toBe('changed')
    })

    it('should use Object.is when passed as comparator', async () => {
      const storage = createWebStorage({
        type: 'sessionStorage',
        schemas: { count: z.number() },
        defaultValues: { count: 0 },
      })

      let renderCount = 0

      const comp = defineComponent({
        setup() {
          const value = useSubscription(storage, {
            selector: (v) => v.count,
            isEqual: Object.is,
          })
          return () => {
            renderCount++
            return h('span', null, String(value.value))
          }
        },
      })

      mount(comp)
      expect(renderCount).toBe(1)

      storage.set({ count: 1 })
      await nextTick()
      expect(renderCount).toBe(2)

      storage.set({ count: 1 })
      await nextTick()
      expect(renderCount).toBe(2)
    })
  })

  describe('with getter source', () => {
    it('should resubscribe when getter returns new subscription', async () => {
      const storageA = createWebStorageValue({
        type: 'sessionStorage',
        schema: z.number(),
        key: `${TEST_KEY}-a`,
        defaultValue: 1,
      })
      const storageB = createWebStorageValue({
        type: 'sessionStorage',
        schema: z.number(),
        key: `${TEST_KEY}-b`,
        defaultValue: 2,
      })

      const current = ref<WebStorageValue<number>>(storageA)

      const comp = defineComponent({
        setup() {
          const value = useSubscription(() => current.value)
          return () => h('span', null, String(value.value))
        },
      })

      const wrapper = mount(comp)
      expect(wrapper.textContent).toBe('1')

      current.value = storageB
      await nextTick()
      expect(wrapper.textContent).toBe('2')
    })

    it('should subscribe to the new source after switching', async () => {
      const storageA = createWebStorageValue({
        type: 'sessionStorage',
        schema: z.number(),
        key: `${TEST_KEY}-a`,
        defaultValue: 0,
      })
      const storageB = createWebStorageValue({
        type: 'sessionStorage',
        schema: z.number(),
        key: `${TEST_KEY}-b`,
        defaultValue: 10,
      })

      const current = ref<WebStorageValue<number>>(storageA)

      const comp = defineComponent({
        setup() {
          const value = useSubscription(() => current.value)
          return () => h('span', null, String(value.value))
        },
      })

      const wrapper = mount(comp)
      expect(wrapper.textContent).toBe('0')

      current.value = storageB
      await nextTick()
      expect(wrapper.textContent).toBe('10')

      storageB.set(20)
      await nextTick()
      expect(wrapper.textContent).toBe('20')
    })

    it('should not react to old source after switching', async () => {
      const storageA = createWebStorageValue({
        type: 'sessionStorage',
        schema: z.number(),
        key: `${TEST_KEY}-a`,
        defaultValue: 0,
      })
      const storageB = createWebStorageValue({
        type: 'sessionStorage',
        schema: z.number(),
        key: `${TEST_KEY}-b`,
        defaultValue: 10,
      })

      const current = ref<WebStorageValue<number>>(storageA)
      let renderCount = 0

      const comp = defineComponent({
        setup() {
          const value = useSubscription(() => current.value)
          return () => {
            renderCount++
            return h('span', null, String(value.value))
          }
        },
      })

      mount(comp)
      expect(renderCount).toBe(1)

      current.value = storageB
      await nextTick()
      const countAfterSwitch = renderCount

      storageA.set(99)
      await nextTick()
      expect(renderCount).toBe(countAfterSwitch)
    })
  })

  describe('with ref source', () => {
    it('should work with a ref wrapping the subscription', async () => {
      const storage = createWebStorageValue({
        type: 'sessionStorage',
        schema: z.number(),
        key: TEST_KEY,
        defaultValue: 0,
      })
      const storageRef = ref(storage)

      const comp = defineComponent({
        setup() {
          const value = useSubscription(storageRef)
          return () => h('span', null, String(value.value))
        },
      })

      const wrapper = mount(comp)
      expect(wrapper.textContent).toBe('0')

      storage.set(5)
      await nextTick()
      expect(wrapper.textContent).toBe('5')
    })
  })

  describe('with createStore', () => {
    it('should work with a basic store', async () => {
      const store = createStore(0)

      const comp = defineComponent({
        setup() {
          const value = useSubscription(store)
          return () => h('span', null, String(value.value))
        },
      })

      const wrapper = mount(comp)
      expect(wrapper.textContent).toBe('0')

      store.set(10)
      await nextTick()
      expect(wrapper.textContent).toBe('10')
    })
  })
})

describe('useSubscription snapshot identity', () => {
  it('preserves object snapshot identity (no deep readonly proxy)', () => {
    const obj = { count: 1 }
    const store = createStore(obj)

    let snapshot: unknown
    const comp = defineComponent({
      setup() {
        const value = useSubscription(store)
        snapshot = value.value
        return () => h('span')
      },
    })

    mount(comp)
    expect(snapshot).toBe(obj)
  })
})

describe('useSubscription SSR', () => {
  it('does not leak subscribers when rendered on the server', async () => {
    const { renderToString } = await import('vue/server-renderer')
    const { createSSRApp } = await import('vue')
    const store = createStore({ count: 1 })
    let subscribers = 0
    const tracked = {
      ...store,
      subscribe: (
        cb: (value: { count: number }) => any,
        opts?: { immediate?: boolean }
      ) => {
        subscribers++
        const unsubscribe = store.subscribe(cb, opts)
        return () => {
          subscribers--
          unsubscribe()
        }
      },
    }

    const comp = defineComponent({
      setup() {
        const value = useSubscription(tracked)
        return () => h('span', String(value.value.count))
      },
    })

    const html = await renderToString(createSSRApp(comp))
    expect(html).toContain('1')
    expect(subscribers).toBe(0)
  })
})

describe('useSubscription callable handles', () => {
  it('uses a createDebouncedFn handle as-is without invoking it', async () => {
    vi.useFakeTimers()
    const fn = vi.fn((n: number) => n * 2)
    const debounced = createDebouncedFn(fn, 100)

    const comp = defineComponent({
      setup() {
        const value = useSubscription(debounced)
        return () => h('span', null, String(value.value))
      },
    })

    const wrapper = mount(comp)
    expect(wrapper.textContent).toBe('undefined')
    vi.runAllTimers()
    expect(fn).not.toHaveBeenCalled()

    debounced(21)
    vi.runAllTimers()
    await nextTick()
    expect(wrapper.textContent).toBe('42')
  })

  it('uses a createThrottledFn handle as-is, also through a ref and a getter', async () => {
    const fn = vi.fn((n: number) => n + 1)
    const throttled = createThrottledFn(fn, 100)
    const handleRef = shallowRef(throttled)

    const comp = defineComponent({
      setup() {
        const a = useSubscription(throttled)
        const b = useSubscription(handleRef)
        const c = useSubscription(() => throttled)
        return () => h('span', null, `${a.value}|${b.value}|${c.value}`)
      },
    })

    const wrapper = mount(comp)
    expect(fn).not.toHaveBeenCalled()
    expect(wrapper.textContent).toBe('undefined|undefined|undefined')

    throttled(1)
    await nextTick()
    expect(wrapper.textContent).toBe('2|2|2')
  })
})

describe('useSubscription SSR and hydration', () => {
  it('renders getServer() on the server without subscribing', async () => {
    const { handle, subscribers } = createServerAwareStore('server', 'client')
    const comp = defineComponent({
      setup() {
        const value = useSubscription(handle)
        return () => h('span', null, value.value)
      },
    })

    const html = await renderToString(createSSRApp(comp))
    expect(html).toBe('<span>server</span>')
    expect(subscribers()).toBe(0)
  })

  it('applies the selector to getServer() on the server', async () => {
    const { handle } = createServerAwareStore('server', 'client')
    const comp = defineComponent({
      setup() {
        const value = useSubscription(handle, {
          selector: (v) => v.toUpperCase(),
        })
        return () => h('span', null, value.value)
      },
    })

    expect(await renderToString(createSSRApp(comp))).toBe('<span>SERVER</span>')
  })

  it('hydrates with getServer() (no mismatch), then switches to get()', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { handle, subscribers } = createServerAwareStore('server', 'client')
    const seenAtSetup: string[] = []

    const comp = defineComponent({
      setup() {
        const value = useSubscription(handle)
        seenAtSetup.push(value.value)
        return () => h('span', { class: value.value }, value.value)
      },
    })

    const html = await renderToString(createSSRApp(comp))
    expect(html).toBe('<span class="server">server</span>')

    const host = document.createElement('div')
    host.innerHTML = html
    document.body.append(host)
    const app = createSSRApp(comp)
    app.mount(host)

    expect(seenAtSetup).toEqual(['server', 'server'])
    const mismatch = [...warn.mock.calls, ...error.mock.calls].filter((args) =>
      String(args[0]).toLowerCase().includes('mismatch')
    )
    expect(mismatch).toEqual([])

    await nextTick()
    expect(host.innerHTML).toBe('<span class="client">client</span>')

    handle.set('next')
    await nextTick()
    expect(host.innerHTML).toBe('<span class="next">next</span>')

    app.unmount()
    expect(subscribers()).toBe(0)
  })

  it('detects hydration mismatches in this environment (sanity check)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const host = document.createElement('div')
    host.innerHTML = '<span class="server">server</span>'
    createSSRApp(() => h('span', { class: 'client' }, 'client')).mount(host)
    const mismatch = [...warn.mock.calls, ...error.mock.calls].filter((args) =>
      String(args[0]).toLowerCase().includes('mismatch')
    )
    expect(mismatch.length).toBeGreaterThan(0)
  })

  it('hydrates nested children with getServer(); components mounted later use get()', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { handle } = createServerAwareStore('server', 'client')
    const show = ref(false)
    const lateSeen: string[] = []

    const Child = defineComponent({
      setup() {
        const value = useSubscription(handle)
        return () => h('i', null, value.value)
      },
    })
    const Late = defineComponent({
      setup() {
        const value = useSubscription(handle)
        lateSeen.push(value.value)
        return () => h('b', null, value.value)
      },
    })
    const Parent = defineComponent({
      setup() {
        return () => h('div', null, [h(Child), show.value ? h(Late) : null])
      },
    })

    const html = await renderToString(createSSRApp(Parent))
    const host = document.createElement('div')
    host.innerHTML = html
    document.body.append(host)
    createSSRApp(Parent).mount(host)
    expect(
      warn.mock.calls.filter((a) => String(a[0]).includes('mismatch'))
    ).toEqual([])

    await nextTick()
    expect(host.querySelector('i')!.textContent).toBe('client')

    show.value = true
    await nextTick()
    expect(lateSeen).toEqual(['client'])
    expect(host.querySelector('b')!.textContent).toBe('client')
  })

  it('starts from get() on a plain client mount (no server-value flash)', () => {
    const { handle } = createServerAwareStore('server', 'client')
    const seen: string[] = []

    const comp = defineComponent({
      setup() {
        const value = useSubscription(handle)
        seen.push(value.value)
        return () => {
          seen.push(value.value)
          return h('span', null, value.value)
        }
      },
    })

    const wrapper = mount(comp)
    expect(seen).toEqual(['client', 'client'])
    expect(wrapper.textContent).toBe('client')
  })
})

describe('useSubscription lifecycle', () => {
  it('unsubscribes when the component unmounts', () => {
    const { handle, subscribers } = createServerAwareStore('s', 'c')
    const host = document.createElement('div')
    const app = createApp(
      defineComponent({
        setup() {
          const value = useSubscription(handle)
          return () => h('span', null, value.value)
        },
      })
    )
    app.mount(host)
    expect(subscribers()).toBe(1)
    app.unmount()
    expect(subscribers()).toBe(0)
  })

  it('unsubscribes when its effectScope stops, without warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { handle, subscribers } = createServerAwareStore('s', 'c')
    const scope = effectScope()
    const value = scope.run(() => useSubscription(handle))!
    expect(value.value).toBe('c')
    expect(subscribers()).toBe(1)
    expect(warn).not.toHaveBeenCalled()

    handle.set('d')
    expect(value.value).toBe('d')

    scope.stop()
    expect(subscribers()).toBe(0)
  })

  it('warns in dev when called outside an effect scope', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { handle } = createServerAwareStore('s', 'c')
    const value = useSubscription(handle)
    expect(value.value).toBe('c')
    expect(warn).toHaveBeenCalledOnce()
    expect(String(warn.mock.calls[0]![0])).toContain(
      'outside of an effect scope'
    )
  })
})

describe('useSubscription reactive selector', () => {
  it('re-selects when a selector ref changes, without resubscribing', async () => {
    const { handle, subscribers } = createServerAwareStore('s', 'hello')
    const selector = shallowRef((v: string) => v.length)

    const comp = defineComponent({
      setup() {
        const value = useSubscription(handle, { selector })
        return () => h('span', null, String(value.value))
      },
    })

    const wrapper = mount(comp)
    expect(wrapper.textContent).toBe('5')

    selector.value = (v: string) => v.toUpperCase().length * 2
    await nextTick()
    expect(wrapper.textContent).toBe('10')
    expect(subscribers()).toBe(1)

    handle.set('hi')
    await nextTick()
    expect(wrapper.textContent).toBe('4')
  })
})

describe('useSubscription errors', () => {
  it('routes an initial get()/selector throw to app.config.errorHandler', () => {
    const store = createStore(0)
    const errorHandler = vi.fn()
    const app = createApp(
      defineComponent({
        setup() {
          useSubscription(store, {
            selector: () => {
              throw new Error('boom')
            },
          })
          return () => h('span')
        },
      })
    )
    app.config.errorHandler = errorHandler
    app.mount(document.createElement('div'))
    expect(errorHandler).toHaveBeenCalledOnce()
    expect((errorHandler.mock.calls[0]![0] as Error).message).toBe('boom')
  })

  it('lets a selector throw on update propagate to the notifier and keeps the last value', async () => {
    const store = createStore(1)
    const comp = defineComponent({
      setup() {
        const value = useSubscription(store, {
          selector: (v) => {
            if (v < 0) throw new Error('negative')
            return v
          },
        })
        return () => h('span', null, String(value.value))
      },
    })

    const wrapper = mount(comp)
    expect(() => store.set(-1)).toThrow('negative')
    await nextTick()
    expect(wrapper.textContent).toBe('1')

    store.set(2)
    await nextTick()
    expect(wrapper.textContent).toBe('2')
  })
})

describe('useSubscription reads', () => {
  it('reads get() once per change', () => {
    const { subscribe, notify } = createSubscription()
    let current = 0
    const get = vi.fn(() => current)
    const source = createReadableSubscription(get, subscribe, notify)
    const scope = effectScope()
    const value = scope.run(() => useSubscription(source))!
    get.mockClear()

    current = 1
    notify()
    expect(value.value).toBe(1)
    expect(get).toHaveBeenCalledOnce()
    scope.stop()
  })
})
