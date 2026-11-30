import test from 'node:test'
import assert from 'node:assert/strict'
import { plainConfig, readVolatile } from '../src/config-value.ts'

/**
 * Build the reference object schemastery produces for a `volatile()` field:
 * `{ get(), [Symbol.for('cosmokit.volatile.write')](value) }`. Constructed
 * here rather than imported so the spec runs without the DSH install.
 */
function volatileRef<T>(initial: T) {
  let current = initial
  return Object.freeze({
    get: () => current,
    [Symbol.for('cosmokit.volatile.write')]: (next: T) => {
      current = next
    },
  })
}

test('readVolatile unwraps a schemastery volatile reference', () => {
  assert.equal(readVolatile(volatileRef('searxng')), 'searxng')
})

test('readVolatile leaves plain values untouched', () => {
  assert.equal(readVolatile('bing'), 'bing')
  assert.equal(readVolatile(true), true)
  assert.equal(readVolatile(undefined), undefined)
  assert.equal(readVolatile(null), null)
})

test('plainConfig unwraps every volatile field, matching the loader-validated shape', () => {
  const config = {
    provider: volatileRef('searxng'),
    enableFallback: volatileRef(false),
    searxngUrl: volatileRef('https://search.example.com'),
    searxngTokenEnv: 'SEARXNG_TOKEN',
  }

  // The shape that used to reach the GUI and serialize as `{}`: the GUI bound
  // these into inputs and read them back empty, which looked like the saved
  // value being reverted.
  assert.deepEqual(JSON.parse(JSON.stringify(config)), {
    provider: {},
    enableFallback: {},
    searxngUrl: {},
    searxngTokenEnv: 'SEARXNG_TOKEN',
  })

  assert.deepEqual(plainConfig(config as any), {
    provider: 'searxng',
    enableFallback: false,
    searxngUrl: 'https://search.example.com',
    searxngTokenEnv: 'SEARXNG_TOKEN',
  })
})

test('plainConfig omits absent keys instead of inventing defaults', () => {
  assert.deepEqual(plainConfig({}), {})
  assert.deepEqual(plainConfig(undefined), {})
})
