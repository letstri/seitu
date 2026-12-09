/** @jsxImportSource solid-js */
import { cleanup, render, waitFor } from '@solidjs/testing-library'
import { createEffect, createSignal } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as z from 'zod'

import { createWebStorage } from '../../web/web-storage'
import type { WebStorageValue } from '../../web/web-storage-value'
import { createWebStorageValue } from '../../web/web-storage-value'
import { Subscription } from './index'
import '@testing-library/jest-dom/vitest'

afterEach(() => {
  cleanup()
  window.sessionStorage.clear()
})

const TEST_KEY = 'seitu-solid-components-test-key'

describe('subscription', () => {
  describe('without selector', () => {
    it('should render children with the current value', () => {
      const storage = createWebStorageValue({
        type: 'sessionStorage',
        schema: z.number(),
        key: TEST_KEY,
        defaultValue: 42,
      })

      const { getByTestId } = render(() => (
        <Subscription value={storage}>
          {(value) => <span data-testid="subscription-value">{value()}</span>}
        </Subscription>
      ))
      expect(getByTestId('subscription-value')).toHaveTextContent('42')
    })

    it('should update children when subscription value changes', async () => {
      const storage = createWebStorageValue({
        type: 'sessionStorage',
        schema: z.number(),
        key: TEST_KEY,
        defaultValue: 0,
      })

      const { getByTestId } = render(() => (
        <Subscription value={storage}>
          {(value) => <span data-testid="subscription-value">{value()}</span>}
        </Subscription>
      ))
      expect(getByTestId('subscription-value')).toHaveTextContent('0')

      storage.set(99)
      await waitFor(() =>
        expect(getByTestId('subscription-value')).toHaveTextContent('99')
      )
    })
  })

  describe('with selector', () => {
    it('should render children with the selected value', () => {
      const storage = createWebStorage({
        type: 'sessionStorage',
        schemas: { count: z.number() },
        defaultValues: { count: 10 },
      })

      const { getByTestId } = render(() => (
        <Subscription value={storage} selector={(value) => value.count}>
          {(value) => <span data-testid="subscription-value">{value()}</span>}
        </Subscription>
      ))
      expect(getByTestId('subscription-value')).toHaveTextContent('10')
    })

    it('should update children when subscription value changes', async () => {
      const storage = createWebStorage({
        type: 'sessionStorage',
        schemas: { count: z.number() },
        defaultValues: { count: 0 },
      })

      const { getByTestId } = render(() => (
        <Subscription value={storage} selector={(value) => value.count}>
          {(value) => <span data-testid="subscription-value">{value()}</span>}
        </Subscription>
      ))
      expect(getByTestId('subscription-value')).toHaveTextContent('0')

      storage.set({ count: 42 })
      await waitFor(() =>
        expect(getByTestId('subscription-value')).toHaveTextContent('42')
      )
    })

    it('should not update when value is the same', async () => {
      const storage = createWebStorage({
        type: 'sessionStorage',
        schemas: { count: z.number(), name: z.string() },
        defaultValues: { count: 0, name: '' },
      })

      let runs = 0
      const { getByTestId } = render(() => (
        <Subscription value={storage} selector={(value) => value.count}>
          {(value) => {
            createEffect(() => {
              value()
              runs++
            })
            return <span data-testid="subscription-value">{value()}</span>
          }}
        </Subscription>
      ))
      expect(getByTestId('subscription-value')).toHaveTextContent('0')
      expect(runs).toBe(1)

      storage.set({ count: 0, name: 'test' })
      await Promise.resolve()
      expect(getByTestId('subscription-value')).toHaveTextContent('0')
      expect(runs).toBe(1)
    })
  })

  describe('reactive props', () => {
    it('should re-select when the selector prop changes, without re-subscribing', async () => {
      const storage = createWebStorage({
        type: 'sessionStorage',
        schemas: { count: z.number(), name: z.string() },
        defaultValues: { count: 3, name: 'seitu' },
      })
      // Bindings subscribe through the value-less `'~'.subscribe`.
      const subscribe = vi.spyOn(
        storage['~'] as Required<(typeof storage)['~']>,
        'subscribe'
      )
      const [selector, setSelector] = createSignal<
        (v: { count: number; name: string }) => string | number
      >((v) => v.count)

      const { getByTestId } = render(() => (
        <Subscription value={storage} selector={selector()}>
          {(value) => <span data-testid="subscription-value">{value()}</span>}
        </Subscription>
      ))
      expect(getByTestId('subscription-value')).toHaveTextContent('3')

      setSelector(() => (v: { count: number; name: string }) => v.name)
      await waitFor(() =>
        expect(getByTestId('subscription-value')).toHaveTextContent('seitu')
      )
      expect(subscribe).toHaveBeenCalledOnce()
    })

    it('should switch to a new source when the value prop changes', async () => {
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
      const [current, setCurrent] =
        createSignal<WebStorageValue<number>>(storageA)

      const { getByTestId } = render(() => (
        <Subscription value={current()}>
          {(value) => <span data-testid="subscription-value">{value()}</span>}
        </Subscription>
      ))
      expect(getByTestId('subscription-value')).toHaveTextContent('1')

      setCurrent(storageB)
      await waitFor(() =>
        expect(getByTestId('subscription-value')).toHaveTextContent('2')
      )

      storageA.set(10)
      await Promise.resolve()
      expect(getByTestId('subscription-value')).toHaveTextContent('2')

      storageB.set(20)
      await waitFor(() =>
        expect(getByTestId('subscription-value')).toHaveTextContent('20')
      )
    })
  })
})
