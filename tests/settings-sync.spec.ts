import test from 'node:test'
import assert from 'node:assert/strict'
import {
  apply,
  WEB_SEARCH_MULTI_SETTINGS_NAMESPACE,
} from '../src/index.ts'

/**
 * Minimal stand-in for DSH's `SettingsForms`: `describe()` returns the forms for
 * every active entry, `update()` writes the profile patch, and `on()` receives
 * the `settings/document-updated` revisions the real service emits.
 *
 * Built here instead of importing DSH so the spec runs without a local
 * `deepseek-harness` checkout.
 */
class MockSettingsForms {
  describeCalls = 0
  updates: Array<{ ns: string; patch: unknown }> = []
  rows: Array<Record<string, unknown>> = []

  describe(): Array<Record<string, unknown>> {
    this.describeCalls += 1
    return this.rows
  }

  async update(ns: string, patch: unknown): Promise<void> {
    this.updates.push({ ns, patch })
  }
}

/**
 * Duck-typed `Context`: `apply()` only touches `inject`, `get`, `on`, `effect`,
 * `web.registerSearchProvider`, and `webServer.register`.
 */
class MockContext {
  readonly services: Record<string, unknown> = {}
  readonly handlers = new Map<string, Array<(ns: string) => void>>()
  readonly registeredProviders: unknown[] = []
  readonly routes: unknown[] = []

  readonly web = {
    registerSearchProvider: (provider: unknown): void => {
      this.registeredProviders.push(provider)
    },
  }

  inject(_names: string[], callback: (sctx: any) => void): void {
    callback(this.facade())
  }

  get(name: string): unknown {
    return this.services[name]
  }

  emit(event: string, ns: string): void {
    for (const handler of this.handlers.get(event) ?? []) handler(ns)
  }

  private facade(): unknown {
    return {
      get: (name: string) => this.services[name],
      on: (event: string, handler: (ns: string) => void) => {
        const list = this.handlers.get(event) ?? []
        list.push(handler)
        this.handlers.set(event, list)
        return () => {
          this.handlers.set(event, (this.handlers.get(event) ?? []).filter((h) => h !== handler))
        }
      },
      effect: (callback: () => void) => callback(),
      web: this.web,
      webServer: {
        register: (route: unknown) => {
          this.routes.push(route)
          return () => {
            this.routes.splice(this.routes.indexOf(route), 1)
          }
        },
      },
    }
  }
}

/** Config the provider was constructed with, as handed to `ctx.web`. */
function providerConfig(ctx: MockContext): Record<string, unknown> {
  const provider = ctx.registeredProviders[0] as { configProvider: () => Record<string, unknown> }
  return provider.configProvider()
}

test('row.user overrides row.value for every persisted field', () => {
  const ctx = new MockContext()
  const settings = new MockSettingsForms()
  // `value` is the fully resolved config (schema defaults included), `user` is
  // only the profile patch. Defaults must never mask a stored choice.
  settings.rows = [
    {
      ns: WEB_SEARCH_MULTI_SETTINGS_NAMESPACE,
      value: { provider: 'auto', enableFallback: true, searxngUrl: '' },
      user: { provider: 'searxng', searxngUrl: 'https://user.example.com' },
    },
  ]
  ctx.services.settings = settings

  apply(ctx as any, {})

  const config = providerConfig(ctx)
  assert.equal(config.provider, 'searxng', 'user provider must beat the value default')
  assert.equal(config.searxngUrl, 'https://user.example.com', 'user url must beat the empty default')
  // `user` omits `enableFallback`, so the resolved value still applies.
  assert.equal(config.enableFallback, true)
})

test('settings/document-updated for another namespace does not re-read settings', () => {
  const ctx = new MockContext()
  const settings = new MockSettingsForms()
  settings.rows = [{ ns: WEB_SEARCH_MULTI_SETTINGS_NAMESPACE, value: {}, user: {} }]
  ctx.services.settings = settings

  apply(ctx as any, {})
  const afterApply = settings.describeCalls
  assert.ok(afterApply >= 1, 'apply() reads the persisted section once')

  ctx.emit('settings/document-updated', 'some-other-plugin')
  assert.equal(settings.describeCalls, afterApply, 'foreign namespace must not trigger describe()')

  ctx.emit('settings/document-updated', WEB_SEARCH_MULTI_SETTINGS_NAMESPACE)
  assert.equal(settings.describeCalls, afterApply + 1, 'own namespace still syncs')
})

test('settings/document-updated folds a freshly saved patch into the live config', () => {
  const ctx = new MockContext()
  const settings = new MockSettingsForms()
  settings.rows = [{ ns: WEB_SEARCH_MULTI_SETTINGS_NAMESPACE, value: {}, user: {} }]
  ctx.services.settings = settings

  apply(ctx as any, {})
  assert.equal(providerConfig(ctx).provider, 'auto')

  settings.rows = [
    {
      ns: WEB_SEARCH_MULTI_SETTINGS_NAMESPACE,
      value: { provider: 'auto', enableFallback: false, searxngUrl: '' },
      user: { provider: 'brave', enableFallback: true },
    },
  ]
  ctx.emit('settings/document-updated', WEB_SEARCH_MULTI_SETTINGS_NAMESPACE)

  const config = providerConfig(ctx)
  assert.equal(config.provider, 'brave')
  assert.equal(config.enableFallback, true, 'user value wins over the resolved default')
})

test('apply survives a settings service that throws on describe()', () => {
  const ctx = new MockContext()
  const settings = new MockSettingsForms()
  settings.describe = () => {
    throw new Error('settings not ready')
  }
  ctx.services.settings = settings

  apply(ctx as any, { searxngUrl: 'https://profile.example.com' })

  const config = providerConfig(ctx)
  assert.equal(config.searxngUrl, 'https://profile.example.com', 'profile config stays authoritative')
})
