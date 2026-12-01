/**
 * `dsh-web-search-multi`: Multi-provider WebSearchProvider for DeepSeek Harness.
 * Supports Tavily, Brave, Serper (Google), Bocha, SearXNG, Bing, Baidu, 360, and DuckDuckGo.
 *
 * @module dsh-web-search-multi
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-web'
import { MultiSearchProvider, MULTI_SEARCH_PROVIDER_ID } from './provider.ts'
import type { MultiSearchConfig, SearchProviderKind } from './types.ts'
import { plainConfig } from './config-value.ts'
import { MultiSearchWebBackend, installMultiSearchWeb } from './web.ts'

// Polyfill .volatile() for schemastery < 3.18.6 compatibility
const schemaProto = Object.getPrototypeOf(z.string())
if (typeof schemaProto.volatile !== 'function') {
  schemaProto.volatile = function () {
    return this.extra('volatile', true)
  }
}

export { MULTI_SEARCH_PROVIDER_ID, MultiSearchProvider }
export type { MultiSearchConfig, SearchProviderKind } from './types.ts'

export const WEB_SEARCH_MULTI_SETTINGS_NAMESPACE = 'web-search-multi'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'dsh-web-search-multi'

/** The web seam this provider registers into. */
export const inject = ['web']

/** Schemastery configuration schema for multi-search plugin and settings persistence. */
export const Config: z<MultiSearchConfig> = z.object({
  provider: z.union([
    'auto',
    'so360',
    'bing',
    'baidu',
    'tavily',
    'brave',
    'serper',
    'bocha',
    'searxng',
    'duckduckgo',
  ] as const).default('auto').volatile(),
  enableFallback: z.boolean().default(true).volatile(),
  searxngUrl: z.string().default('').volatile(),
  tavilyApiKeyEnv: z.string().role('credential-ref').default('TAVILY_API_KEY'),
  braveApiKeyEnv: z.string().role('credential-ref').default('BRAVE_API_KEY'),
  serperApiKeyEnv: z.string().role('credential-ref').default('SERPER_API_KEY'),
  bochaApiKeyEnv: z.string().role('credential-ref').default('BOCHA_API_KEY'),
  searxngTokenEnv: z.string().role('credential-ref').default('SEARXNG_TOKEN'),
})

/** Register the multi-provider search backend with `ctx.web` and Web GUI routes. */
export function apply(ctx: Context, initialConfig: MultiSearchConfig = {}): void {
  let currentConfig: MultiSearchConfig = {
    provider: 'auto',
    enableFallback: true,
    tavilyApiKeyEnv: 'TAVILY_API_KEY',
    braveApiKeyEnv: 'BRAVE_API_KEY',
    serperApiKeyEnv: 'SERPER_API_KEY',
    bochaApiKeyEnv: 'BOCHA_API_KEY',
    searxngTokenEnv: 'SEARXNG_TOKEN',
    ...plainConfig(initialConfig),
  }

  /**
   * Re-read the persisted values from `ctx.settings` and fold them into the
   * live config.
   *
   * `SettingsForms` exposes `describe()`/`update()`/`replace()`/`mutate()` and
   * has no `register()` scope, so the persisted section has to be read back out
   * of `describe()` rather than through a subscription. Every read is
   * defensive: a settings service that is absent, still starting, or shaped
   * differently must leave the current config intact.
   */
  let syncing = false
  const syncFromSettings = (settings: any): void => {
    // `describe()` itself announces document revisions, so re-entering here
    // from the event it emits would recurse.
    if (syncing) return
    syncing = true
    try {
      let section: unknown
      try {
        section = settings.describe?.()?.find?.((row: any) => row.ns === WEB_SEARCH_MULTI_SETTINGS_NAMESPACE)
      } catch {
        return
      }
      if (!section || typeof section !== 'object') return

      const row = section as { value?: unknown; user?: unknown }
      // `user` holds only the profile-patch fields this page writes; `value` is
      // the fully resolved config (defaults included). Apply `value` first and
      // `user` last, so a schema default never masks a stored choice.
      for (const layer of [row.value, row.user]) {
        if (!layer || typeof layer !== 'object') continue
        const next = plainConfig(layer as MultiSearchConfig)
        for (const key of ['provider', 'enableFallback', 'searxngUrl'] as const) {
          if (next[key] !== undefined) currentConfig = { ...currentConfig, [key]: next[key] }
        }
      }
    } finally {
      syncing = false
    }
  }

  // Fold in values already persisted to the profile patch, then follow later
  // document revisions (the settings page saves through `configEditor`, which
  // emits this event).
  ctx.inject(['settings'], (sctx) => {
    try {
      const settings = sctx.get('settings')
      if (!settings) return
      syncFromSettings(settings)
      // `settings/document-updated` fires for every plugin, and `describe()`
      // synchronously re-reads the whole profile directory from disk. Ignore
      // revisions from other namespaces so only this plugin's saves cost a read.
      const onUpdated = (ns: string): void => {
        if (ns !== WEB_SEARCH_MULTI_SETTINGS_NAMESPACE) return
        try {
          syncFromSettings(settings)
        } catch {
          // A settings read failure must not take down the search provider.
        }
      }
      sctx.on('settings/document-updated', onUpdated)
    } catch {
      // Settings is optional; without it the plugin runs on profile config.
    }
  })

  const resolveCredential = async (ref: string): Promise<string | undefined> => {
    try {
      const credentials = ctx.get('credentials')
      if (credentials) {
        const hit = await credentials.resolve(ref).catch(() => undefined)
        if (hit && hit.value && hit.value.trim().length > 0) return hit.value
      }
    } catch {
      // ignore
    }

    try {
      const launchEnv = ctx.get('launchEnvironment')
      if (launchEnv && typeof launchEnv.get === 'function') {
        const val = launchEnv.get(ref)?.value
        if (val && val.trim().length > 0) return val
      }
    } catch {
      // ignore
    }

    return typeof process !== 'undefined' ? process.env[ref] : undefined
  }

  const resolveEnv = (key: string): string | undefined => {
    try {
      const launchEnv = ctx.get('launchEnvironment')
      if (launchEnv && typeof launchEnv.get === 'function') {
        const val = launchEnv.get(key)?.value
        if (val) return val
      }
    } catch {
      // ignore
    }
    return typeof process !== 'undefined' ? process.env[key] : undefined
  }

  // Register with ctx.web
  const searchProvider = new MultiSearchProvider(
    () => currentConfig,
    resolveCredential,
    resolveEnv,
  )

  ctx.web.registerSearchProvider(searchProvider)

  // Web GUI backend
  const backend = new MultiSearchWebBackend(
    ctx,
    () => currentConfig,
    async (updated) => {
      // Unwrap first: `updated` may still carry volatile references, and
      // `settings.update()` rejects a reference where a plain value is required.
      const plain = plainConfig(updated)
      currentConfig = { ...currentConfig, ...plain }
      try {
        const settings = ctx.get('settings')
        if (settings && typeof settings.update === 'function') {
          const patch: MultiSearchConfig = {}
          if (plain.provider !== undefined) patch.provider = plain.provider
          if (plain.enableFallback !== undefined) patch.enableFallback = plain.enableFallback
          if (plain.searxngUrl !== undefined) patch.searxngUrl = plain.searxngUrl
          await settings.update(WEB_SEARCH_MULTI_SETTINGS_NAMESPACE, patch)
        }
      } catch (err) {
        console.warn('[dsh-web-search-multi] Failed to persist settings to ctx.settings:', err)
      }
    },
  )

  installMultiSearchWeb(ctx, backend)
}
