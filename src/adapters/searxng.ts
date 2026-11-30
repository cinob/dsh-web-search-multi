import type { WebSearchResult, WebSearchSource } from '@deepseek-ai/dsh-web'
import type { ProviderAdapter } from '../types.ts'

/**
 * Build the request headers for a SearXNG instance protected by a token.
 *
 * A SearXNG reverse proxy is commonly guarded by HTTP Basic auth, whose
 * credential is exactly the `user:password` pair — either pasted verbatim or
 * already base64-encoded. The upstream API-token guards use a bearer-style
 * header instead. Send the shape the token looks like; a plain opaque token is
 * still sent both ways, and the query-string parameters below carry it for
 * instances that only accept `?token=`.
 *
 * @param token - Configured token: `user:pass`, base64 of that pair, or an
 *   opaque API token.
 * @returns Headers to merge into the search request.
 */
export function buildAuthHeaders(token: string): Record<string, string> {
  const trimmed = token.trim()
  if (trimmed.length === 0) return {}

  // `user:password` — Basic auth credentials were pasted verbatim.
  if (trimmed.includes(':')) {
    const encoded = Buffer.from(trimmed, 'utf8').toString('base64')
    return { Authorization: `Basic ${encoded}` }
  }

  // Already-base64 of a `user:password` pair: decoding yields the colon.
  if (/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed) && trimmed.length % 4 === 0) {
    try {
      const decoded = Buffer.from(trimmed, 'base64').toString('utf8')
      if (decoded.includes(':')) return { Authorization: `Basic ${trimmed}` }
    } catch {
      // Not base64 after all; fall through to the token shapes.
    }
  }

  // Opaque API token: cover the bearer and X-API-Key guards in one request.
  return {
    Authorization: `Bearer ${trimmed}`,
    'X-API-Key': trimmed,
    'X-Searxng-Token': trimmed,
  }
}

export class SearxngAdapter implements ProviderAdapter {
  readonly id = 'searxng'
  private readonly urlProvider: () => string | undefined
  private readonly tokenProvider?: () => Promise<string | undefined> | string | undefined

  constructor(
    urlProvider: () => string | undefined,
    tokenProvider?: () => Promise<string | undefined> | string | undefined,
  ) {
    this.urlProvider = urlProvider
    this.tokenProvider = tokenProvider
  }

  isAvailable(): boolean {
    const url = this.urlProvider()
    return Boolean(url && typeof url === 'string' && url.trim().length > 0)
  }

  async search(query: string, maxResults: number, signal?: AbortSignal): Promise<WebSearchResult> {
    const baseUrl = this.urlProvider()
    if (!baseUrl || typeof baseUrl !== 'string') throw new Error('SearXNG URL is missing')

    const token = this.tokenProvider ? await this.tokenProvider() : undefined
    const cleanBase = baseUrl.replace(/\/+$/, '')
    const url = new URL(`${cleanBase}/search`)
    url.searchParams.set('q', query)
    url.searchParams.set('format', 'json')

    const authHeaders = token && token.trim().length > 0 ? buildAuthHeaders(token) : {}

    // Only opaque tokens belong in the query string: a `user:password` pair
    // would land in proxy access logs.
    if (token && token.trim().length > 0 && authHeaders.Authorization?.startsWith('Bearer ')) {
      url.searchParams.set('token', token.trim())
      url.searchParams.set('auth', token.trim())
    }

    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...authHeaders,
      },
      signal,
    })

    if (!response.ok) {
      const errText = await response.text().catch(() => '')
      throw new Error(`SearXNG search failed (${response.status}): ${errText || response.statusText}`)
    }

    const data = await response.json() as {
      answers?: string[]
      results?: Array<{
        title?: string
        url: string
        content?: string
        publishedDate?: string
      }>
    }

    const answer = data.answers && data.answers.length > 0 ? data.answers.join('\n').trim() : undefined
    const results = (data.results ?? []).slice(0, maxResults)

    const sources: WebSearchSource[] = results
      .filter((r): r is { url: string; [k: string]: unknown } => typeof r?.url === 'string' && r.url.trim().length > 0)
      .map((r) => ({
        url: r.url.trim(),
        ...(typeof r.title === 'string' && r.title.trim().length > 0 ? { title: r.title.trim() } : {}),
        ...(typeof r.content === 'string' && r.content.trim().length > 0 ? { snippet: r.content.trim() } : {}),
        ...(typeof r.publishedDate === 'string' && r.publishedDate.trim().length > 0 ? { publishedAt: r.publishedDate.trim() } : {}),
      }))

    return {
      ...(answer !== undefined && answer.length > 0 ? { content: answer } : {}),
      sources,
      truncated: false,
    }
  }
}
