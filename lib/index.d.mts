/**
 * `dsh-web-search-multi`: Multi-provider WebSearchProvider for DeepSeek Harness.
 * Supports Tavily, Brave, Serper (Google), Bocha, SearXNG, Bing, Baidu, 360, and DuckDuckGo.
 *
 * @module dsh-web-search-multi
 */
import { Context } from "@deepseek-ai/cordis";
import z from "@deepseek-ai/schemastery";
import { WebSearchProvider, WebSearchRequest, WebSearchResult } from "@deepseek-ai/dsh-web";
type SearchProviderKind = 'auto' | 'so360' | 'bing' | 'baidu' | 'tavily' | 'brave' | 'serper' | 'bocha' | 'searxng' | 'duckduckgo';
interface MultiSearchConfig {
  /**
   * Preferred search provider. Defaults to 'auto' (tries available keys in priority order, falling back to 360 / Bing / Baidu).
   */
  provider?: SearchProviderKind;
  /**
   * Whether to automatically fall back to another provider if the active one fails or hits rate limits.
   * Defaults to true.
   */
  enableFallback?: boolean;
  /** SearXNG instance URL (e.g. https://s.655443.xyz). */
  searxngUrl?: string;
  /** Credential reference for Tavily (default: TAVILY_API_KEY). */
  tavilyApiKeyEnv?: string;
  /** Credential reference for Brave (default: BRAVE_API_KEY). */
  braveApiKeyEnv?: string;
  /** Credential reference for Serper (default: SERPER_API_KEY). */
  serperApiKeyEnv?: string;
  /** Credential reference for Bocha (default: BOCHA_API_KEY). */
  bochaApiKeyEnv?: string;
  /** Credential reference for SearXNG Token (default: SEARXNG_TOKEN). */
  searxngTokenEnv?: string;
}
export declare const MULTI_SEARCH_PROVIDER_ID = "multi-search";
export declare class MultiSearchProvider implements WebSearchProvider {
  readonly id = "multi-search";
  private readonly adapters;
  private readonly configProvider;
  private readonly resolveCredential;
  private readonly resolveEnv;
  constructor(configOrProvider: MultiSearchConfig | (() => MultiSearchConfig), resolveCredential: (ref: string) => Promise<string | undefined> | string | undefined, resolveEnv?: (key: string) => string | undefined);
  /**
   * Current config with every `volatile` reference unwrapped.
   *
   * Adapter closures read through this rather than through `configProvider()`
   * directly: a reference object reaching `SearxngAdapter.isAvailable()` fails
   * its `typeof url === 'string'` guard and the provider is dropped silently.
   *
   * @returns The plain config the adapters and the search loop act on.
   */
  private readConfig;
  available(): boolean;
  search(request: WebSearchRequest, signal?: AbortSignal): Promise<WebSearchResult>;
}
export declare const WEB_SEARCH_MULTI_SETTINGS_NAMESPACE = "web-search-multi";
/** Cordis plugin name used by loader diagnostics. */
export declare const name = "dsh-web-search-multi";
/** The web seam this provider registers into. */
export declare const inject: string[];
/** Schemastery configuration schema for multi-search plugin and settings persistence. */
export declare const Config: z<MultiSearchConfig>;
/** Register the multi-provider search backend with `ctx.web` and Web GUI routes. */
export declare function apply(ctx: Context, initialConfig?: MultiSearchConfig): void;
export type { MultiSearchConfig, SearchProviderKind };