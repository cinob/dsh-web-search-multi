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

import type { MultiSearchConfig, SearchProviderKind } from './types.ts'

/** A schemastery volatile reference, detected structurally across ESM/CJS copies. */
interface VolatileRef<T> {
  get: () => T
}

/**
 * Unwrap a value that schemastery resolved through a `volatile` field.
 *
 * @param value - A raw or already-unwrapped config value.
 * @returns The plain value behind the reference, or `value` untouched.
 */
export function readVolatile<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    const candidate = value as unknown as Partial<VolatileRef<unknown>>
    if (typeof candidate.get === 'function') {
      try {
        return candidate.get() as T
      } catch {
        // A reference that refuses to read stays as-is so the caller's
        // `??`/`||` fallbacks still produce a usable value.
      }
    }
  }
  return value
}

/**
 * Unwrap every field of a config object, whether it arrived as raw profile
 * config or as an already-validated `volatile`-bearing result.
 *
 * @param config - Partial config from the loader, the settings service, or a
 *   GUI request body.
 * @returns The same keys with every `volatile` reference replaced by its value.
 */
export function plainConfig(config: Partial<MultiSearchConfig> | undefined): MultiSearchConfig {
  const source = (config ?? {}) as Partial<MultiSearchConfig>
  const result: MultiSearchConfig = {}

  const provider = readVolatile(source.provider)
  if (provider !== undefined) result.provider = provider as SearchProviderKind
  const enableFallback = readVolatile(source.enableFallback)
  if (enableFallback !== undefined) result.enableFallback = enableFallback
  const searxngUrl = readVolatile(source.searxngUrl)
  if (searxngUrl !== undefined) result.searxngUrl = searxngUrl
  const tavilyApiKeyEnv = readVolatile(source.tavilyApiKeyEnv)
  if (tavilyApiKeyEnv !== undefined) result.tavilyApiKeyEnv = tavilyApiKeyEnv
  const braveApiKeyEnv = readVolatile(source.braveApiKeyEnv)
  if (braveApiKeyEnv !== undefined) result.braveApiKeyEnv = braveApiKeyEnv
  const serperApiKeyEnv = readVolatile(source.serperApiKeyEnv)
  if (serperApiKeyEnv !== undefined) result.serperApiKeyEnv = serperApiKeyEnv
  const bochaApiKeyEnv = readVolatile(source.bochaApiKeyEnv)
  if (bochaApiKeyEnv !== undefined) result.bochaApiKeyEnv = bochaApiKeyEnv
  const searxngTokenEnv = readVolatile(source.searxngTokenEnv)
  if (searxngTokenEnv !== undefined) result.searxngTokenEnv = searxngTokenEnv

  return result
}
