/**
 * Helpers for reading `volatile` config fields as plain values.
 *
 * DSH marks settings-page fields `volatile()` so they can be written without
 * remounting the plugin. schemastery resolves such a field into a reference
 * object (`{ get(), [Symbol.for('cosmokit.volatile.write')] }`) instead of the
 * declared scalar. Code that echoes, compares, or serializes the field has to
 * read through that reference — otherwise it sees an empty object.
 *
 * @module dsh-web-search-multi/config-value
 */

import type { MultiSearchConfig } from './types.ts'

/**
 * Write hook Cosmokit stamps on a `volatile` reference. Checking for it keeps
 * the detection identical to Cosmokit's own `isVolatile()` across ESM/CJS
 * copies of the shared library.
 */
const VOLATILE_WRITE = Symbol.for('cosmokit.volatile.write')

/** A schemastery volatile reference, detected structurally across ESM/CJS copies. */
interface VolatileRef<T> {
  get: () => T
}

/** Whether a value is a schemastery `volatile` reference. */
export function isVolatileRef(value: unknown): value is VolatileRef<unknown> {
  return typeof value === 'object' && value !== null && VOLATILE_WRITE in value
}

/**
 * Unwrap a value that schemastery resolved through a `volatile` field.
 *
 * @param value - A raw or already-unwrapped config value.
 * @returns The plain value behind the reference, `value` untouched when it is
 *   not a reference, or `undefined` when the reference refuses to read.
 */
export function readVolatile<T>(value: T): T | undefined {
  if (isVolatileRef(value)) {
    try {
      return value.get() as T
    } catch {
      // A reference that cannot be read yields `undefined` rather than the
      // reference itself, so the caller's `??`/`||` fallback still runs
      // (a reference object is truthy and would mask the default).
      return undefined
    }
  }
  return value
}

/** Every field `plainConfig()` unwraps, in declaration order. */
const CONFIG_KEYS = [
  'provider',
  'enableFallback',
  'searxngUrl',
  'tavilyApiKeyEnv',
  'braveApiKeyEnv',
  'serperApiKeyEnv',
  'bochaApiKeyEnv',
  'searxngTokenEnv',
] as const satisfies ReadonlyArray<keyof MultiSearchConfig>

/**
 * Unwrap every field of a config object, whether it arrived as raw profile
 * config or as an already-validated `volatile`-bearing result.
 *
 * @param config - Partial config from the loader, the settings service, or a
 *   GUI request body.
 * @returns The same keys with every `volatile` reference replaced by its value.
 */
export function plainConfig(config: Partial<MultiSearchConfig> | undefined): MultiSearchConfig {
  const source = (config ?? {}) as Record<string, unknown>
  const result: MultiSearchConfig = {}

  for (const key of CONFIG_KEYS) {
    const value = readVolatile(source[key])
    // Absent keys stay absent: `plainConfig()` must not invent defaults here,
    // the layers it is merged into already carry them.
    if (value !== undefined) Object.assign(result, { [key]: value })
  }

  return result
}
