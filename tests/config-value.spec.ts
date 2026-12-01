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

test('readVolatile returns undefined when a reference refuses to read', () => {
  // The reference must not be returned as-is: it is a truthy object, so the
  // caller's `??`/`||` fallback would never run.
  const broken = {
    get: () => { throw new Error('stale volatile ref') },
    [Symbol.for('cosmokit.volatile.write')]: () => {},
  }
  assert.equal(readVolatile(broken as any), undefined)
})

test('plainConfig drops a field whose volatile reference refuses to read', () => {
  const config = {
    searxngUrl: {
      get: () => { throw new Error('stale volatile ref') },
      [Symbol.for('cosmokit.volatile.write')]: () => {},
    },
    provider: volatileRef('bing'),
  }
  assert.deepEqual(plainConfig(config as any), { provider: 'bing' })
})
