import { act, render } from '@testing-library/react'
import * as React from 'react'
import { createRoot } from 'solid-js'
import { bench, describe } from 'vitest'
import { effectScope } from 'vue'
import * as z from 'zod'

import { useSubscription as useReact } from '../src/react'
import { useSubscription as useSolid } from '../src/solid'
import { useSubscription as useSvelte } from '../src/svelte'
import { useSubscription as useVue } from '../src/vue'
import { createWebStorage } from '../src/web'

;(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

const COUNT = 100

const makeStorage = (type: 'localStorage' | 'sessionStorage') =>
  createWebStorage({
    type,
    schemas: {
      count: z.number(),
      name: z.string(),
      tags: z.array(z.string()),
      flag: z.boolean(),
    },
    defaultValues: { count: 0, name: '', tags: [], flag: false },
  })

describe('100 consumers, storage.set', () => {
  {
    const storage = makeStorage('sessionStorage')
    function Item() {
      const count = useReact(storage, { selector: (s) => s.count })
      return React.createElement('span', null, count)
    }
    render(
      React.createElement(
        'div',
        null,
        Array.from({ length: COUNT }, (_, i) =>
          React.createElement(Item, { key: i })
        )
      )
    )
    let n = 0
    bench('react', () => {
      act(() => storage.set({ count: ++n }))
    })
  }

  {
    const storage = makeStorage('localStorage')
    const scope = effectScope()
    scope.run(() => {
      for (let i = 0; i < COUNT; i++)
        useVue(storage, { selector: (s) => s.count })
    })
    let n = 0
    bench('vue', () => {
      storage.set({ count: ++n })
    })
  }

  {
    const storage = makeStorage('localStorage')
    for (let i = 0; i < COUNT; i++) {
      useSvelte(storage, { selector: (s) => s.count }).subscribe(() => {})
    }
    let n = 0
    bench('svelte', () => {
      storage.set({ count: ++n })
    })
  }

  {
    const storage = makeStorage('localStorage')
    createRoot(() => {
      for (let i = 0; i < COUNT; i++)
        useSolid(storage, { selector: (s) => s.count })
    })
    let n = 0
    bench('solid', () => {
      storage.set({ count: ++n })
    })
  }
})
