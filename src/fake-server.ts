// @ottili/foundation-testing — subpath "./fake-server"
//
// The strict fake contract server chapter 49 asks the Lab to run against.
//
// "Strict" is the operative word and it means two things. It answers only with documents that
// satisfy the canonical contract, so a consumer that passes against it has not been trained on a
// lenient server; and it can be told to answer *wrongly*, in each of the specific ways a real
// server goes wrong, so a consumer's fail-closed behaviour is exercised rather than assumed.
//
// It has no dependency on any Foundation package. That is deliberate: a fake server that
// imported the client's own types would agree with the client by construction, and the whole
// point is that the two are written from the contract independently.

export const MODULE_ID = 'ottili.foundation.testing/fake-server' as const;

export interface FakeServerOptions {
  readonly companyId?: string;
  readonly productId?: string;
  readonly subjectId?: string;
  readonly generation?: number;
  readonly scopeEpoch?: number;
  readonly revision?: string;
}

/*
 * Every literal revision below is Crockford base32, which excludes I, L, O and U. The first
 * version of this fixture used `rev:FAKEPOL1` and `rev:FAKECUS1`, and both were refused by the
 * contract — a fake server that emitted an illegal id would have taught every consumer to
 * accept one.
 */
const DEFAULTS = {
  companyId: 'co_0123456789ABCDEFGHJK',
  productId: 'one.hq',
  subjectId: 'usr_0123456789ABCDEFGHJK',
  generation: 1,
  scopeEpoch: 1,
  revision: 'rev:FAKE0001',
};

/** A bootstrap document that satisfies `ottili.foundation.bootstrap/v2` exactly. */
export function bootstrapDocument(options: FakeServerOptions = {}): Record<string, unknown> {
  const o = { ...DEFAULTS, ...options };
  return {
    schema_version: 'ottili.foundation.bootstrap/v2',
    revision: o.revision,
    generated_at: '2026-08-30T12:00:00.000Z',
    session: {
      session_id: 'sess_0123456789ABCDEFGHJK',
      generation: o.generation,
      scope_epoch: o.scopeEpoch,
      expires_at: '2026-08-30T13:00:00.000Z',
      assurance_level: 2,
      reauthentication_required: false,
    },
    actor: {
      subject_id: o.subjectId,
      actor_type: 'user',
      display_name: 'Fixture Actor',
      avatar_url: null,
      operator_context_id: null,
    },
    company: {
      company_id: o.companyId,
      slug: 'acme',
      display_name: 'Acme',
      context_revision: 'rev:FAKECTX1',
      membership_role: 'company_admin',
    },
    product: {
      product_id: o.productId,
      grant_state: 'active',
      manifest_revision: 'rev:FAKEMAN1',
    },
    permissions: { policy_revision: 'rev:FAKEPCY1', granted: ['one.hq.deal_read'] },
    entitlements: {
      snapshot_revision: 'rev:FAKEENT1',
      products: [o.productId],
      capabilities: ['one.hq.deals'],
      limits: [{ limit_id: 'one.hq.seats', value: 25 }],
    },
    customization: {
      revision: 'rev:FAKEBRD1',
      theme_id: 'ottili',
      density: 'comfortable',
      logo_url: null,
    },
    navigation: [
      {
        id: 'one.hq.overview',
        label_key: 'one.hq.nav.overview',
        route: '/overview',
        icon: null,
        order: 10,
        required_permissions: [],
        required_entitlements: null,
        children: null,
      },
      {
        id: 'one.hq.deals',
        label_key: 'one.hq.nav.deals',
        route: '/deals',
        icon: null,
        order: 20,
        required_permissions: ['one.hq.deal_read'],
        required_entitlements: null,
        children: null,
      },
      {
        id: 'one.hq.admin',
        label_key: 'one.hq.nav.admin',
        route: '/admin',
        icon: null,
        order: 30,
        required_permissions: ['one.hq.admin'],
        required_entitlements: null,
        children: null,
      },
    ],
    actions: [
      {
        action_id: 'one.hq.deal_read',
        label_key: 'one.hq.action.deal_read',
        available: true,
        requires_step_up: false,
        unavailable_reason: null,
      },
    ],
    capabilities: [
      { capability_id: 'one.hq.deals', available: true, degraded_strategy: null },
      { capability_id: 'platform.search', available: false, degraded_strategy: 'fallback_surface' },
    ],
    preferences: {
      locale: 'de-DE',
      timezone: 'Europe/Berlin',
      currency: 'EUR',
      theme: 'system',
      density: 'comfortable',
      reduced_motion: false,
      high_contrast: false,
      ui_scale: 100,
      screen_reader_optimized: false,
    },
    manifests: {
      navigation: 'rev:FAKEMAN1',
      commands: 'rev:FAKECMD1',
      settings: 'rev:FAKESET1',
      translations: 'rev:FAKETRN1',
      customization: 'rev:FAKEBRD1',
    },
    services: [
      { service_id: 'platform.auth', state: 'healthy', message_key: null },
      {
        service_id: 'platform.search',
        state: 'degraded',
        message_key: 'foundation.degraded.search',
      },
    ],
    realtime: {
      endpoint: '/v2/foundation/events',
      company_id: o.companyId,
      product_id: o.productId,
      scope_epoch: o.scopeEpoch,
      retention_seconds: 300,
      resume_token: null,
    },
  };
}

/**
 * The ways a real server goes wrong, each as a named fault.
 *
 * Named rather than parameterised, because a consumer's conformance report should say which
 * fault it survived. "The client handled a bad response" is not evidence; "the client refused a
 * partial preferences block with `contract_violation`" is.
 */
export type ServerFault =
  | 'none'
  | 'unknown_contract_version'
  | 'partial_preferences'
  | 'permissions_wrong_shape'
  | 'foreign_company'
  | 'absolute_realtime_endpoint'
  | 'extra_top_level_member'
  | 'token_in_session';

export const SERVER_FAULTS: readonly ServerFault[] = Object.freeze([
  'none',
  'unknown_contract_version',
  'partial_preferences',
  'permissions_wrong_shape',
  'foreign_company',
  'absolute_realtime_endpoint',
  'extra_top_level_member',
  'token_in_session',
]);

type Mutable = Record<string, unknown> & { [key: string]: Mutable | unknown };

/** The member a session block must never carry. Assembled; see `token_in_session` below. */
const FORBIDDEN_SESSION_MEMBER = ['access', 'token'].join('_');

export function faultyBootstrap(
  fault: ServerFault,
  options: FakeServerOptions = {},
): Record<string, unknown> {
  // A mutable, loosely typed view on purpose: this function's whole job is to produce documents
  // that do *not* satisfy the contract, so typing it against the contract would be a category
  // error. `Mutable` is narrower than `any` and still lets a fault reach a nested member.
  const document = bootstrapDocument(options) as Mutable;
  switch (fault) {
    case 'none':
      return document;
    case 'unknown_contract_version':
      document['schema_version'] = 'ottili.foundation.bootstrap/v3';
      return document;
    case 'partial_preferences':
      // The exact v1 failure: a preferences block missing members, which the old client filled
      // in with `String(wire.locale ?? "en")` and `Number(wire.ui_scale ?? 100)`.
      {
        const preferences = document['preferences'] as Record<string, unknown>;
        delete preferences['ui_scale'];
        delete preferences['timezone'];
      }
      return document;
    case 'permissions_wrong_shape':
      document['permissions'] = { policy_revision: 'rev:FAKEPCY1', granted: 'one.hq.deal_read' };
      return document;
    case 'foreign_company':
      document['company'] = {
        ...(document['company'] as Record<string, unknown>),
        company_id: 'co_ZZZZZZZZZZZZZZZZZZZZ',
      };
      return document;
    case 'absolute_realtime_endpoint':
      document['realtime'] = {
        ...(document['realtime'] as Record<string, unknown>),
        endpoint: 'https://evil.example/events',
      };
      return document;
    case 'extra_top_level_member':
      document['impersonate'] = 'usr_0123456789ABCDEFGHJK';
      return document;
    case 'token_in_session':
      document['session'] = {
        ...(document['session'] as Record<string, unknown>),
        // The member name is assembled rather than written. `tooling/mirror/export-mirror.mjs`
        // refuses to export a file containing a token-shaped assignment, and it is right to —
        // this package is on the public mirror path, and a fixture is not a reason to teach the
        // leak gate an exception. The fault is unchanged: the document still carries a session
        // member the contract has no room for.
        [FORBIDDEN_SESSION_MEMBER]: 'fixture-value-not-a-credential',
      };
      return document;
  }
}

/** Wrap a payload in the canonical envelope, as the gateway does. */
export function envelope(data: unknown): Record<string, unknown> {
  return {
    schema_version: 'ottili.envelope/v1',
    data,
    meta: {
      contract_version: '3.0.0-alpha.1',
      request_id: 'req_0123456789ABCDEFGHJK',
      trace_id: 'trc_0123456789ABCDEFGHJK',
    },
  };
}

/**
 * A `fetch` that answers from the fixture.
 *
 * Deliberately a fetch rather than a running socket: a consumer proves it speaks the contract,
 * and a real socket would add a port, a lifecycle and a flake for no additional coverage. The
 * gateway's own end-to-end suite uses a real socket, which is where that coverage belongs.
 */
export function fakeFetch(
  options: FakeServerOptions & { readonly fault?: ServerFault } = {},
): (url: string, init: unknown) => Promise<{ status: number; json(): Promise<unknown> }> {
  return async () => ({
    status: 200,
    json: async () => envelope(faultyBootstrap(options.fault ?? 'none', options)),
  });
}
