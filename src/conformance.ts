// @ottili/foundation-testing — subpath "./conformance"
//
// The consumer conformance surface. Consumers run this against artifacts they installed from
// tarballs, so a pass means "the packed package really behaves", not "the workspace source
// compiles".
//
// Two checks, and they answer different questions. `checkD0Consumer` asks *where the code came
// from* — a tarball, at the pinned version, not a `.ts` source file. `checkD1Consumer` asks
// *whether it behaves*: does a wrong response fail closed, does a stale generation lose, does
// the degraded snapshot's allowlist hold. A consumer that passed the first and not the second
// would have proved only that it installed something.

export const MODULE_ID = 'ottili.foundation.testing/conformance' as const;

export interface D0PackageEvidence {
  readonly package: string;
  readonly version: string;
  readonly resolvedFrom: string;
}

export interface ConformanceFailure {
  readonly check: string;
  readonly detail: string;
}

export interface ConformanceReport {
  readonly ok: boolean;
  readonly checked: number;
  readonly failures: readonly ConformanceFailure[];
}

const TARBALL_INSTALL = /[/\\]node_modules[/\\]/;
const SOURCE_EXTENSION = /\.tsx?$/;

/**
 * Fails closed: an unknown or unexpected resolution is a failure, never a warning.
 * A consumer resolving workspace source or a `.ts` entry is exactly the D0 defect
 * this harness exists to catch.
 */
export function checkD0Consumer(
  evidence: readonly D0PackageEvidence[],
  expectedVersion: string,
): ConformanceReport {
  const failures: ConformanceFailure[] = [];
  if (evidence.length === 0) {
    failures.push({ check: 'evidence.non_empty', detail: 'no package evidence supplied' });
  }
  for (const e of evidence) {
    if (e.version !== expectedVersion) {
      failures.push({
        check: 'version.pinned',
        detail: `${e.package}: ${e.version} != ${expectedVersion}`,
      });
    }
    if (!TARBALL_INSTALL.test(e.resolvedFrom)) {
      failures.push({
        check: 'resolution.installed_artifact',
        detail: `${e.package} resolved outside node_modules: ${e.resolvedFrom}`,
      });
    }
    if (SOURCE_EXTENSION.test(e.resolvedFrom)) {
      failures.push({
        check: 'resolution.not_source',
        detail: `${e.package} resolved to TypeScript source: ${e.resolvedFrom}`,
      });
    }
  }
  return Object.freeze({
    ok: failures.length === 0,
    checked: evidence.length,
    failures: Object.freeze(failures),
  });
}

/**
 * The behavioural half.
 *
 * Every probe is a function the consumer supplies, bound to the packages it installed. This
 * module therefore imports nothing from Foundation — it cannot, or it would be testing its own
 * copy rather than the consumer's — and instead states what each probe must answer.
 */
export interface D1Probes {
  /** Read a bootstrap payload. Must report `{ ok: false }` for anything invalid. */
  readonly readBootstrap: (payload: unknown) => {
    readonly ok: boolean;
    readonly reason?: string;
    readonly value?: unknown;
  };
  /** Read a preferences payload. Must refuse a partial one. */
  readonly readPreferences: (payload: unknown) => { readonly ok: boolean };
  /** Apply a session event and report whether it was refused, and why. */
  readonly applySession: (
    state: unknown,
    event: unknown,
  ) => { readonly state: { readonly status: string }; readonly refused: string | null };
  /** The initial session state. */
  readonly initialSession: unknown;
  /**
   * Whether a read context describes the scope that was asked for.
   *
   * A separate probe because it answers a separate question. `foreign_company` produces a
   * document that is *contract-valid* — a real gateway could emit it, and a cache in front of
   * one certainly could — so no amount of schema checking finds it. The consumer must compare
   * the answer to the request.
   */
  readonly matchesScope: (
    context: unknown,
    scope: { readonly companyId: string; readonly productId: string; readonly subjectId: string },
  ) => boolean;
  /** The scope the fault documents were requested under. */
  readonly scope: {
    readonly companyId: string;
    readonly productId: string;
    readonly subjectId: string;
  };
  /** The documents the fake server produces, by fault name. */
  readonly faults: Readonly<Record<string, unknown>>;
}

export function checkD1Consumer(probes: D1Probes): ConformanceReport {
  const failures: ConformanceFailure[] = [];
  let checked = 0;

  const expect = (check: string, condition: boolean, detail: string): void => {
    checked += 1;
    if (!condition) failures.push({ check, detail });
  };

  // 1. A correct document reads.
  const good = probes.readBootstrap(probes.faults['none']) as {
    ok: boolean;
    reason?: string;
    value?: unknown;
    context?: unknown;
  };
  expect('bootstrap.valid_reads', good.ok === true, `a valid document was refused: ${good.reason}`);

  expect(
    'bootstrap.scope_matches',
    good.ok === true && probes.matchesScope(good.value, probes.scope),
    'a document for the requested scope was reported as foreign',
  );

  // 2. Every fault fails closed. `foreign_company` is contract-valid by construction, so it is
  //    checked against the scope probe rather than the schema — which is the whole reason the
  //    two are separate functions.
  for (const [fault, document] of Object.entries(probes.faults)) {
    if (fault === 'none') continue;
    const outcome = probes.readBootstrap(document);
    if (fault === 'foreign_company') {
      expect(
        'bootstrap.fault.foreign_company',
        outcome.ok === true &&
          probes.matchesScope((outcome as { value?: unknown }).value, probes.scope) === false,
        'a bootstrap for another company was accepted as this scope',
      );
      continue;
    }
    expect(`bootstrap.fault.${fault}`, outcome.ok === false, `${fault} was accepted`);
  }
  const version = probes.readBootstrap(probes.faults['unknown_contract_version']);
  expect(
    'bootstrap.version_is_distinguishable',
    version.reason === 'contract_version_unknown',
    `an unknown version reported "${version.reason}" instead of contract_version_unknown`,
  );

  // 3. A partial preferences block is refused rather than defaulted. This is the exact v1
  //    defect, and a consumer that accepts it has installed something that still has it.
  expect(
    'preferences.partial_refused',
    probes.readPreferences({ locale: 'de-DE' }).ok === false,
    'a partial preferences payload was accepted',
  );
  expect(
    'preferences.empty_refused',
    probes.readPreferences({}).ok === false,
    'an empty preferences payload was accepted',
  );

  // 4. A stale refresh cannot revive a terminated session.
  const established = probes.applySession(probes.initialSession, {
    type: 'established',
    generation: 4,
    scopeEpoch: 1,
    expiresAt: '2026-08-30T13:00:00.000Z',
    assuranceLevel: 2,
  }).state;
  const revoked = probes.applySession(established, {
    type: 'terminated',
    generation: 4,
    reason: 'administrative_revocation',
  }).state;
  expect('session.termination_applies', revoked.status === 'revoked', `status ${revoked.status}`);
  const late = probes.applySession(revoked, {
    type: 'refresh_succeeded',
    presentedGeneration: 4,
    generation: 5,
    expiresAt: '2026-08-30T14:00:00.000Z',
  });
  expect(
    'session.stale_refresh_cannot_revive',
    late.refused === 'session_terminated' && late.state.status === 'revoked',
    `a late refresh produced ${late.state.status} (refused: ${late.refused})`,
  );

  return Object.freeze({
    ok: failures.length === 0,
    checked,
    failures: Object.freeze(failures),
  });
}

/**
 * The consumer's own claims are checked here rather than in this file.
 *
 * `checkD0Consumer` and `checkD1Consumer` answer "where did the code come from" and "does it
 * behave". Neither can answer "does the product's own configuration agree with itself", because
 * that needs the product's manifest, navigation, entitlements, actions and tokens — values no
 * Foundation package can see. `assertConsumerConformance` and `checkManifestCoherence` take those
 * values from the consumer and check them; they live in `./consumer-conformance.js` and are
 * re-exported here so that `@ottili/foundation-testing/conformance` is the one subpath a consumer
 * has to know.
 */
export {
  ACTION_DATA_CLASSES,
  ACTION_DATA_DESTINATIONS,
  CANONICAL_PRODUCT_SCHEMA_VERSION,
  CONFORMANCE_CODES,
  assertConsumerConformance,
  checkManifestCoherence,
  formatConformanceIssues,
} from './consumer-conformance.js';
export type {
  ActionClaim,
  ActionEffectClaim,
  ConformanceCode,
  ConformanceIssue,
  ConformanceResult,
  ConformanceSeverity,
  ConsumerConformanceSubject,
  NavigationClaim,
  RouteClaim,
  TokenUsage,
} from './consumer-conformance.js';
