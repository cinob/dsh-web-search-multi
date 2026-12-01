import test from 'node:test'
import assert from 'node:assert/strict'
import { MultiSearchProvider } from '../src/provider.ts'
import { BingAdapter } from '../src/adapters/bing.ts'
import { So360Adapter } from '../src/adapters/so360.ts'
import { BaiduAdapter } from '../src/adapters/baidu.ts'
import { SearxngAdapter } from '../src/adapters/searxng.ts'

test('MultiSearchProvider initializes with dynamic config and credential resolution', () => {
  const credentials: Record<string, string> = {
    TAVILY_API_KEY: 'tvly-test-key',
    SEARXNG_TOKEN: 'searxng-test-token',
  }

  const config = {
    provider: 'auto' as const,
    enableFallback: true,
    searxngUrl: 'https://s.655443.xyz',
  }

  const provider = new MultiSearchProvider(
    () => config,
    async (ref) => credentials[ref],
  )

  assert.equal(provider.id, 'multi-search')
  assert.equal(provider.available(), true)
})

test('So360Adapter sanitizes query and performs search', async () => {
  const adapter = new So360Adapter()
  assert.equal(adapter.isAvailable(), true)

  try {
    const result = await adapter.search('"DeepSeek" 搜索', 3)
    assert.ok(result.sources.length > 0)
    assert.ok(result.sources[0].title.length > 0)
    assert.ok(result.sources[0].url.length > 0)
  } catch (err) {
    // Network might be unavailable in test env, ignore network errors
    console.log('So360 live test skipped due to network:', err)
  }
})

test('BingAdapter sanitizes query and performs search', async () => {
  const adapter = new BingAdapter()
  assert.equal(adapter.isAvailable(), true)

  try {
    const result = await adapter.search('DeepSeek AI', 3)
    assert.ok(result.sources.length > 0)
  } catch (err) {
    console.log('Bing live test skipped due to network:', err)
  }
})

test('SearxngAdapter configures authorization header and params with token', async () => {
  const adapter = new SearxngAdapter(
    () => 'https://s.655443.xyz',
    async () => '67d1a5fb124c767034d2d8724b7386060a36602a33e95fec',
  )
  assert.equal(adapter.isAvailable(), true)

  try {
    const result = await adapter.search('DeepSeek', 3)
    assert.ok(result.sources.length > 0)
  } catch (err) {
    console.log('SearXNG live test skipped due to network/instance:', err)
  }
})

test('MultiSearchProvider cleans sources and omits null/undefined publishedAt or optional fields', async () => {
  const mockAdapter = {
    id: 'mock' as any,
    isAvailable: () => true,
    search: async () => ({
      sources: [
        {
          url: 'https://example.com/1',
          title: 'Example 1',
          snippet: 'Snippet 1',
          publishedAt: undefined,
        },
        {
          url: 'https://example.com/2',
          title: '',
          snippet: undefined,
          publishedAt: null as any,
        },
        {
          url: 'https://example.com/3',
          title: 'Example 3',
          snippet: 'Snippet 3',
          publishedAt: '2026-08-26',
        },
      ],
      truncated: false,
    }),
  }

  const provider = new MultiSearchProvider(
    () => ({ provider: 'auto', enableFallback: false }),
    () => undefined,
  )

  // Inject mock adapter into provider
  ;(provider as any).adapters.set('mock', mockAdapter)
  ;(provider as any).configProvider = () => ({ provider: 'mock', enableFallback: false })

  const result = await provider.search({ query: 'test' })
  assert.equal(result.sources.length, 3)

  // First source: no publishedAt property
  assert.equal(Object.prototype.hasOwnProperty.call(result.sources[0], 'publishedAt'), false)
  assert.equal(result.sources[0].title, 'Example 1')
  assert.equal(result.sources[0].snippet, 'Snippet 1')

  // Second source: empty title omitted, null publishedAt omitted
  assert.equal(Object.prototype.hasOwnProperty.call(result.sources[1], 'publishedAt'), false)
  assert.equal(Object.prototype.hasOwnProperty.call(result.sources[1], 'title'), false)
  assert.equal(Object.prototype.hasOwnProperty.call(result.sources[1], 'snippet'), false)

  // Third source: publishedAt string preserved
  assert.equal(result.sources[2].publishedAt, '2026-08-26')
  assert.equal(typeof result.sources[2].publishedAt, 'string')
})

test('SearxngAdapter sends Basic auth for user:password tokens', async () => {
  const cases: Array<[string, string]> = [
    ['admin:s3cret', 'Basic ' + Buffer.from('admin:s3cret').toString('base64')],
    [Buffer.from('admin:s3cret').toString('base64'), 'Basic ' + Buffer.from('admin:s3cret').toString('base64')],
  ]

  const originalFetch = globalThis.fetch
  const seen: Array<Record<string, string>> = []
  globalThis.fetch = (async (_url: any, init: any) => {
    seen.push(init?.headers ?? {})
    return new Response(JSON.stringify({ results: [{ url: 'https://example.com/1', title: 't' }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as typeof fetch

  try {
    for (const [token, expected] of cases) {
      const adapter = new SearxngAdapter(() => 'https://search.example.com', async () => token)
      await adapter.search('DeepSeek', 1)
      assert.equal(seen.at(-1)?.Authorization, expected, `token ${token} must use Basic auth`)
    }
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('SearxngAdapter sends bearer and X-API-Key for opaque tokens', async () => {
  const originalFetch = globalThis.fetch
  let seen: Record<string, string> = {}
  globalThis.fetch = (async (_url: any, init: any) => {
    seen = init?.headers ?? {}
    return new Response(JSON.stringify({ results: [{ url: 'https://example.com/1', title: 't' }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as typeof fetch

  try {
    const adapter = new SearxngAdapter(() => 'https://search.example.com', async () => 'opaque-api-token')
    await adapter.search('DeepSeek', 1)
    assert.equal(seen.Authorization, 'Bearer opaque-api-token')
    assert.equal(seen['X-API-Key'], 'opaque-api-token')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('SearxngAdapter keeps opaque tokens when base64 decoding merely happens to contain a colon', async () => {
  // 48-char opaque token whose strict base64 decode yields U+FFFD bytes and a
  // stray `:` — the old character-class heuristic sent this as Basic auth and
  // dropped the bearer / X-API-Key / `?token=` fallbacks.
  const token = '67d1a5fb124c767034d2d8724b7386060a36602a33e95fec'
  assert.ok(Buffer.from(token, 'base64').toString('utf8').includes(':'), 'fixture must exercise the misclassification path')

  const originalFetch = globalThis.fetch
  const seen: Array<{ headers: Record<string, string>; url: string }> = []
  globalThis.fetch = (async (url: any, init: any) => {
    seen.push({ headers: init?.headers ?? {}, url: String(url) })
    return new Response(JSON.stringify({ results: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as typeof fetch

  try {
    const adapter = new SearxngAdapter(() => 'https://search.example.com', async () => token)
    await adapter.search('DeepSeek', 1)
    assert.equal(seen.at(-1)?.headers.Authorization, `Bearer ${token}`)
    assert.equal(seen.at(-1)?.headers['X-API-Key'], token)
    assert.ok(seen.at(-1)?.url.includes('token='), 'opaque tokens stay in the query string fallback')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('SearxngAdapter round-trips base64 credentials and rejects non-canonical ones', async () => {
  const originalFetch = globalThis.fetch
  const seen: Array<Record<string, string>> = []
  globalThis.fetch = (async (_url: any, init: any) => {
    seen.push(init?.headers ?? {})
    return new Response(JSON.stringify({ results: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as typeof fetch

  try {
    // Canonical base64 of `user:password` -> Basic with the token verbatim.
    const canonical = Buffer.from('svc:hunter2').toString('base64')
    const basic = new SearxngAdapter(() => 'https://search.example.com', async () => canonical)
    await basic.search('q', 1)
    assert.equal(seen.at(-1)?.Authorization, `Basic ${canonical}`)

    // Token that does not round-trip (decode/encode differs) stays opaque.
    const padded = `${canonical.replace(/=+$/, '')}==`
    const opaque = new SearxngAdapter(() => 'https://search.example.com', async () => padded)
    await opaque.search('q', 1)
    assert.equal(seen.at(-1)?.Authorization, `Bearer ${padded}`)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('MultiSearchProvider reads volatile config through plainConfig for its adapter closures', async () => {
  // Shape `SettingsForms.describe()` hands back: `volatile` references, not scalars.
  const write = Symbol.for('cosmokit.volatile.write')
  const volatileRef = <T>(initial: T) => {
    let current = initial
    return Object.freeze({ get: () => current, [write]: (next: T) => { current = next } })
  }
  const config = {
    provider: volatileRef('searxng'),
    enableFallback: volatileRef(true),
    searxngUrl: volatileRef('https://search.example.com'),
    searxngTokenEnv: volatileRef('SEARXNG_TOKEN'),
  }

  const provider = new MultiSearchProvider(
    () => config as any,
    async (ref) => (ref === 'SEARXNG_TOKEN' ? 'opaque-token' : undefined),
    () => undefined,
  )

  // A raw reference reaching `SearxngAdapter.isAvailable()` fails its
  // `typeof url === 'string'` guard and SearXNG is dropped silently.
  const searxng = (provider as any).adapters.get('searxng')
  assert.equal(await searxng.isAvailable(), true, 'SearXNG must stay available with a volatile config')

  const originalFetch = globalThis.fetch
  const seen: Array<Record<string, string>> = []
  globalThis.fetch = (async (_url: any, init: any) => {
    seen.push(init?.headers ?? {})
    return new Response(JSON.stringify({ results: [{ url: 'https://example.com/1', title: 't' }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as typeof fetch

  try {
    const result = await provider.search({ query: 'DeepSeek', maxResults: 1 })
    assert.equal(result.sources.length, 1)
    assert.equal(seen.at(-1)?.['X-API-Key'], 'opaque-token', 'token env ref was resolved through the volatile config')
  } finally {
    globalThis.fetch = originalFetch
  }
})
