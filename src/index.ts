// @ottili/foundation-testing — subpath "."
//
// Dev-only fixtures, the fake contract server and the consumer conformance harness.
//
// This package has no runtime dependency on any Foundation package, and that is the design
// rather than an accident. A test harness that imported the client's own types would agree with
// the client by construction; every probe it needs is passed in, so a consumer proves what *it*
// installed rather than what this package happens to bundle.
//
// It is also why the package is published at all. Chapter 59 requires consumer conformance to
// run against installed artifacts, and a harness that only existed in the workspace could never
// be run by a consumer who had installed from a tarball.

export const FOUNDATION_PACKAGE_ID = '@ottili/foundation-testing' as const;
export const FOUNDATION_PACKAGE_VERSION = '3.0.0-alpha.1' as const;
export const FOUNDATION_RUNTIME_SUPPORT = ['B', 'N', 'S', 'T'] as const;
export const MODULE_ID = 'ottili.foundation.testing/index' as const;

export {
  SERVER_FAULTS,
  bootstrapDocument,
  envelope,
  fakeFetch,
  faultyBootstrap,
} from './fake-server.js';
export type { FakeServerOptions, ServerFault } from './fake-server.js';

export { checkD0Consumer, checkD1Consumer } from './conformance.js';
export {
  InjectedFault,
  assertThrowawayDatabase,
  assertTenantOnly,
  fakeClock,
  faultInjector,
  outboxCollector,
  throwawayDatabaseName,
  twoTenants,
} from './swarm-testkit.js';
export type {
  CollectedEvent,
  FakeClock,
  FaultKind,
  FaultRule,
  SliceId,
  TenantFixture,
  TwoTenants,
} from './swarm-testkit.js';
export {
  ACTION_DATA_CLASSES,
  ACTION_DATA_DESTINATIONS,
  CANONICAL_PRODUCT_SCHEMA_VERSION,
  CONFORMANCE_CODES,
  assertConsumerConformance,
  checkManifestCoherence,
  formatConformanceIssues,
} from './conformance.js';
/**
 * Shell-attach conformance (GAP-24, r3-03). A fresh consumer emits a record describing whether
 * it wired the boundary and the attach helper rather than reimplementing them, and this
 * module validates that record against the contract. The probe is the authority on what the
 * packages actually do; this module only checks the record is well-formed.
 */
export {
  checkShellAttachConformance,
  assertShellAttachConformance,
  SHELL_ATTACH_CONFORMANCE_SCHEMA,
} from '@ottili/contracts-core/shell-attach-conformance';
export type { ShellAttachConformance } from '@ottili/contracts-core/shell-attach-conformance';

export type {
  ActionClaim,
  ActionEffectClaim,
  ConformanceCode,
  ConformanceFailure,
  ConformanceIssue,
  ConformanceReport,
  ConformanceResult,
  ConformanceSeverity,
  ConsumerConformanceSubject,
  D0PackageEvidence,
  D1Probes,
  NavigationClaim,
  RouteClaim,
  TokenUsage,
} from './conformance.js';

/**
 * A frozen clock.
 *
 * Every Foundation state machine takes time as a parameter, so a test never has to wait for one:
 * a session expires because a test moved the clock, not because a suite slept. Supplying the
 * clock from here means the same idiom appears in the Lab, in a consumer and in a product's own
 * tests rather than being reinvented three times with three different drift bugs.
 */
export function frozenClock(startIso = '2026-08-30T12:00:00.000Z'): {
  now: () => string;
  advance: (seconds: number) => string;
  set: (iso: string) => void;
} {
  let current = Date.parse(startIso);
  if (Number.isNaN(current)) throw new RangeError(`not an ISO-8601 instant: ${startIso}`);
  return {
    now: () => new Date(current).toISOString(),
    advance: (seconds) => {
      current += seconds * 1000;
      return new Date(current).toISOString();
    },
    set: (iso) => {
      const parsed = Date.parse(iso);
      if (Number.isNaN(parsed)) throw new RangeError(`not an ISO-8601 instant: ${iso}`);
      current = parsed;
    },
  };
}

/**
 * Deterministic bytes.
 *
 * Not random, and never presented as random: a fixture that produced different ids on each run
 * makes a failing test name a different actor every time, which is the difference between a bug
 * report and a ghost story. Nothing here may be used to produce a credential — the entropy ports
 * in `@ottili/foundation-auth` take a real source, and this one would be a catastrophic answer.
 */
export function deterministicBytes(seed = 1): (length: number) => Uint8Array {
  let n = seed;
  return (length) => {
    const bytes = new Uint8Array(length);
    for (let i = 0; i < length; i += 1) {
      n = (n * 1103515245 + 12345) % 2147483648;
      bytes[i] = n % 256;
    }
    return bytes;
  };
}

/** Stated as a constant so a lint rule, a review or a test can assert it. */
export const SUITABLE_FOR_PRODUCTION_ENTROPY = false as const;
