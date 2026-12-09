import { bench, describe } from 'vitest'
import * as z from 'zod'

import { createWebStorage, createWebStorageValue } from '../src/web'

describe('web storage', () => {
  const others = Array.from({ length: 50 }, (_, i) =>
    createWebStorageValue({
      type: 'localStorage',
      key: `other-${i}`,
      schema: z.number(),
      defaultValue: 0,
    })
  )
  for (const h of others) h.subscribe(() => {})

  const value = createWebStorageValue({
    type: 'localStorage',
    key: 'bench-value',
    schema: z.number(),
    defaultValue: 0,
  })
  for (let i = 0; i < 20; i++) value.subscribe(() => {})
  let n = 0
  bench('value.set, 20 subscribers, 50 other handles', () => {
    value.set(++n)
  })

  const schemas = Object.fromEntries(
    Array.from({ length: 10 }, (_, i) => [`k${i}`, z.number()])
  )
  const defaults = Object.fromEntries(
    Array.from({ length: 10 }, (_, i) => [`k${i}`, 0])
  )
  const storage = createWebStorage({
    type: 'localStorage',
    schemas,
    defaultValues: defaults as never,
  })
  for (let i = 0; i < 20; i++) storage.subscribe(() => {})
  let m = 0
  bench('storage.set (10 keys), 20 subscribers, 50 other handles', () => {
    storage.set({ k0: ++m } as never)
  })
})
