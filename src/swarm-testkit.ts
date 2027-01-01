// @ottili/foundation-testing — subpath "./swarm-testkit"
//
// The ONE shared test kit for the Platform core, Flows and Integrations swarms
// (plt-00 decision plt-00-20261209-shared-test-kit, cycle 2 implementation).
//
// What was missing from this package (measured cycle 1): no two-tenant fixture,
// no fake clock, no throwaway-database helper, no generic fault injector.
// This module adds exactly those four, plus an outbox-event collector shape.
// It stays dependency-free (node built-ins only) so any slice can import it
// without pulling the client's own types into the harness — the same rule the
// fake-server module states. Tenancy/RLS/durability claims still need a real
// throwaway Postgres (see throwawayDatabaseName); this kit only names and
// guards it, it never mocks the database away.

export const MODULE_ID = 'ottili.foundation.testing/swarm-testkit' as const;

/** Slice ids that own a throwaway database name (base prompt §3). */
export type SliceId =
  | 'plt-00' | 'plt-01' | 'plt-02' | 'plt-03' | 'plt-04' | 'plt-05'
  | 'plt-06' | 'plt-07' | 'plt-08' | 'plt-09' | 'plt-10' | 'plt-11'
  | 'flw-00' | 'flw-01' | 'flw-02' | 'flw-03' | 'flw-04' | 'flw-05'
  | 'flw-06' | 'flw-07' | 'flw-08' | 'flw-09' | 'flw-10' | 'flw-11'
  | 'int-00' | 'int-01' | 'int-02' | 'int-03' | 'int-04' | 'int-05'
  | 'int-06' | 'int-07' | 'int-08' | 'int-09' | 'int-10' | 'int-11'
  | 'int-12' | 'int-13' | 'int-14';

/**
 * Canonical throwaway database name for a slice, e.g. `platform_test_plt03`.
 * One name per slice so parallel test runs never share a database.
 */
export function throwawayDatabaseName(slice: SliceId): string {
  if (!/^(plt|flw|int)-\d{2}$/.test(slice)) {
    throw new Error(`throwawayDatabaseName: invalid slice id ${JSON.stringify(slice)}`);
  }
  return `platform_test_${slice.replace('-', '')}`;
}

/**
 * Refuse to run destructive setup against anything but a per-slice throwaway DB.
 *
 * Two accepted naming families, both carrying the slice identity so parallel
 * job databases never collide:
 *   - canonical: `platform_test_<prefix><nn>` (throwawayDatabaseName), e.g.
 *     `platform_test_plt06`;
 *   - truth-gate job databases (scripts/truth/db.mjs and
 *     tooling/storage/migrate.mjs): `truth_repo_<prefix>_<nn>_…` (e.g.
 *     `truth_repo_plt_06_e`), `truth_<prefix><nn>_…` (e.g. `truth_plt06_b`).
 * plt-06 measured cycle 17 that the exact-name-only guard refused every truth
 * harness database; accepting the job families keeps the guard's purpose
 * (never a production or peer slice database) while unblocking adoption.
 */
export function assertThrowawayDatabase(name: string, slice: SliceId): void {
  const expected = throwawayDatabaseName(slice);
  if (name === expected) return;
  const match = /^(plt|flw|int)-(\d{2})$/.exec(slice);
  if (match === null) {
    throw new Error(`assertThrowawayDatabase: invalid slice id ${JSON.stringify(slice)}`);
  }
  const [, prefix, num] = match;
  // Job families: truth_repo_<prefix>_<nn>_… / truth_<prefix><nn>_… and the
  // workstream-tagged truth_repo_<prefix>_<letters><digits>_<nn>_… shape
  // (tooling/storage/migrate.mjs documents truth_repo_plt_w1_09).
  const accepted = new RegExp(
    `^truth_(repo_)?${prefix}_?${num}([_].*)?$` +
      `|^truth_(repo_)?${prefix}_[a-z]+[0-9]*_?${num}([_].*)?$`,
  );
  if (!accepted.test(name)) {
    throw new Error(
      `assertThrowawayDatabase: refusing ${JSON.stringify(name)}; slice ${slice} must use ${expected} ` +
        `or a truth-gate job database (truth_repo_${prefix}_${num}_…, truth_${prefix}${num}_…, ` +
        `truth_repo_${prefix}_<workstream>_${num}_…)`,
    );
  }
}

// ---------------------------------------------------------------- fake clock

export interface FakeClock {
  now(): Date;
  /** Current fake instant in epoch ms. */
  nowMs(): number;
  /** Advance by deltaMs (may be negative only in tests that say so). */
  advance(deltaMs: number): Date;
  /** Jump to an absolute epoch-ms instant. */
  set(epochMs: number): Date;
  /** Install as Date.now (returns a restore function). */
  install(): () => void;
}

export function fakeClock(start: Date | number = new Date('2026-01-01T00:00:00.000Z')): FakeClock {
  let current = typeof start === 'number' ? start : start.getTime();
  const clock: FakeClock = {
    now: () => new Date(current),
    nowMs: () => current,
    advance: (deltaMs) => { current += deltaMs; return new Date(current); },
    set: (epochMs) => { current = epochMs; return new Date(current); },
    install: () => {
      const original = Date.now;
      Date.now = () => current;
      return () => { Date.now = original; };
    },
  };
  return clock;
}

// ------------------------------------------------------------ two tenants

export interface TenantFixture {
  readonly companyId: string;
  readonly actorId: string;
  /** Verified-context shape most Platform handlers accept (company from context, never body). */
  readonly context: Readonly<Record<string, unknown>>;
}

export interface TwoTenants {
  readonly a: TenantFixture;
  readonly b: TenantFixture;
  /** True when a value belongs to tenant B (used for cross-tenant leak assertions). */
  isOtherTenant(companyId: string): boolean;
}

/**
 * Two isolated tenants with distinct company + actor ids. Tests assert tenant
 * A's reads never contain B's ids (and vice versa) — the cheapest tenancy
 * proof that needs no database. For RLS proof, pair with a throwaway Postgres.
 */
export function twoTenants(seed = 'test'): TwoTenants {
  const make = (label: 'a' | 'b'): TenantFixture => {
    const companyId = `company-${seed}-${label}`;
    const actorId = `actor-${seed}-${label}`;
    return Object.freeze({
      companyId,
      actorId,
      context: Object.freeze({ company_id: companyId, actor_id: actorId, source: 'swarm-testkit' }),
    });
  };
  const a = make('a');
  const b = make('b');
  return Object.freeze({
    a, b,
    isOtherTenant: (companyId: string) => companyId === b.companyId,
  });
}

/** Assert a read result carries only the expected tenant's company id. */
export function assertTenantOnly(actualCompanyIds: Iterable<string>, expected: TenantFixture): void {
  for (const id of actualCompanyIds) {
    if (id !== expected.companyId) {
      throw new Error(`assertTenantOnly: leaked company ${id}; expected only ${expected.companyId}`);
    }
  }
}

// ---------------------------------------------------------- fault injector

export type FaultKind = 'throw' | 'timeout' | 'duplicate' | 'drop';

export interface FaultRule {
  readonly kind: FaultKind;
  /** Only apply to calls whose key contains this substring (all calls when omitted). */
  readonly match?: string;
  /** Times to apply before passing through (default: always). */
  readonly times?: number;
}

export class InjectedFault extends Error {
  readonly kind: FaultKind;
  constructor(kind: FaultKind, key: string) {
    super(`injected fault ${kind} on ${key}`);
    this.name = 'InjectedFault';
    this.kind = kind;
  }
}

/**
 * Wrap an async port (keyed by operation name) with kill/duplicate/reorder-ish
 * faults: throw, hang past a deadline (caller races it), invoke twice, or drop
 * the result. `times` bounds each rule so recovery paths get exercised.
 */
export function faultInjector<T extends Record<string, (...args: never[]) => unknown>>(
  port: T,
  rules: readonly FaultRule[],
  options: { readonly timeoutMs?: number } = {},
): T {
  const timeoutMs = options.timeoutMs ?? 50;
  const remaining = rules.map((r) => r.times ?? Number.POSITIVE_INFINITY);
  const apply = (rule: FaultRule, idx: number, key: string): FaultRule | null => {
    if (rule.match && !key.includes(rule.match)) return null;
    const left = remaining[idx] ?? 0;
    if (left <= 0) return null;
    remaining[idx] = left - 1;
    return rule;
  };
  const wrapped = {} as Record<string, unknown>;
  for (const key of Object.keys(port)) {
    const original = port[key] as (...args: unknown[]) => unknown;
    wrapped[key] = async (...args: unknown[]) => {
      for (let i = 0; i < rules.length; i += 1) {
        const rule = rules[i];
        if (!rule) continue;
        if (!apply(rule, i, key)) continue;
        switch (rule.kind) {
          case 'throw': throw new InjectedFault('throw', key);
          case 'timeout': return new Promise(() => { /* never resolves; caller must race a deadline */ });
          case 'drop': return undefined;
          case 'duplicate': {
            const first = await original(...args);
            await original(...args); // second delivery: idempotency is the port's problem to prove
            return first;
          }
        }
      }
      void timeoutMs;
      return original(...args);
    };
  }
  return wrapped as T;
}

// ------------------------------------------------------- outbox collector

export interface CollectedEvent {
  readonly type: string;
  readonly companyId: string;
  readonly payload?: unknown;
  readonly at: Date;
}

/** In-memory sink with the plan/execute emission shape (R3: mutations emit via outbox). */
export function outboxCollector(clock: FakeClock = fakeClock()) {
  const events: CollectedEvent[] = [];
  return Object.freeze({
    events,
    /** planEmission shape: stage intent inside the caller's transaction. */
    plan(event: { type: string; companyId: string; payload?: unknown }) {
      return Object.freeze({ ...event, at: clock.now() });
    },
    /** executeEmission shape: commit the staged event. */
    execute(staged: ReturnType<ReturnType<typeof outboxCollector>['plan']>) {
      events.push(staged);
      return staged;
    },
    emit(type: string, companyId: string, payload?: unknown) {
      const staged = this.plan({ type, companyId, payload });
      return this.execute(staged);
    },
    forTenant(companyId: string) { return events.filter((e) => e.companyId === companyId); },
    clear() { events.length = 0; },
  });
}
