import { bench, describe } from 'vitest'

import { createComputed, createStore } from '../src/core'

describe('store.set → subscribers', () => {
  const one = createStore(0)
  one.subscribe(() => {})
  bench('1 subscriber', () => {
    one.set((n) => n + 1)
  })

  const many = createStore(0)
  for (let i = 0; i < 100; i++) many.subscribe(() => {})
  bench('100 subscribers', () => {
    many.set((n) => n + 1)
  })
})

describe('computed', () => {
  const a = createStore(0)
  const b = createStore(0)
  const c = createStore(0)
  const sum = createComputed([a, b, c], ([a, b, c]) => a + b + c)
  for (let i = 0; i < 10; i++) sum.subscribe(() => {})
  bench('3 sources, 10 subscribers', () => {
    a.set((n) => n + 1)
  })
})
