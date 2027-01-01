// plt-00 cycle 2: the shared swarm test kit must prove its own claims —
// per-slice DB names, fake clock, two-tenant isolation assertion, fault
// injection (throw/duplicate/drop, bounded by times), outbox collector shape.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  InjectedFault,
  assertTenantOnly,
  assertThrowawayDatabase,
  fakeClock,
  faultInjector,
  outboxCollector,
  throwawayDatabaseName,
  twoTenants,
} from '../dist/swarm-testkit.js';

test('throwawayDatabaseName: one database per slice, invalid ids refused', () => {
  assert.equal(throwawayDatabaseName('plt-03'), 'platform_test_plt03');
  assert.equal(throwawayDatabaseName('flw-07'), 'platform_test_flw07');
  assert.equal(throwawayDatabaseName('int-14'), 'platform_test_int14');
  assert.throws(() => throwawayDatabaseName('plt-3'), /invalid slice id/);
  assert.throws(() => throwawayDatabaseName('prod'), /invalid slice id/);
});

test('assertThrowawayDatabase: refuses anything but the slice database', () => {
  assert.doesNotThrow(() => assertThrowawayDatabase('platform_test_plt00', 'plt-00'));
  assert.throws(() => assertThrowawayDatabase('platform_test_plt01', 'plt-00'), /refusing/);
  assert.throws(() => assertThrowawayDatabase('ottili', 'plt-00'), /refusing/);
});

test('assertThrowawayDatabase: accepts truth-gate job naming (plt-06 measured)', () => {
  // scripts/truth/db.mjs + tooling/storage/migrate.mjs job databases.
  assert.doesNotThrow(() => assertThrowawayDatabase('truth_repo_plt_06_e', 'plt-06'));
  assert.doesNotThrow(() => assertThrowawayDatabase('truth_repo_plt_w1_09', 'plt-09'));
  assert.doesNotThrow(() => assertThrowawayDatabase('truth_plt06_b', 'plt-06'));
  // A peer slice's truth job database is still refused, as is a bare near-miss.
  assert.throws(() => assertThrowawayDatabase('truth_repo_plt_07_x', 'plt-06'), /refusing/);
  assert.throws(() => assertThrowawayDatabase('truth_repo_plt_006_x', 'plt-06'), /refusing/);
  assert.throws(() => assertThrowawayDatabase('truth_plt06x', 'plt-06'), /refusing/);
});

test('fakeClock: advance/set/install are deterministic', () => {
  const clock = fakeClock(new Date('2026-01-01T00:00:00.000Z'));
  assert.equal(clock.now().toISOString(), '2026-01-01T00:00:00.000Z');
  clock.advance(1500);
  assert.equal(clock.nowMs(), Date.parse('2026-01-01T00:00:01.500Z'));
  clock.set(Date.parse('2027-06-01T00:00:00.000Z'));
  const restore = clock.install();
  try {
    assert.equal(Date.now(), Date.parse('2027-06-01T00:00:00.000Z'));
  } finally { restore(); }
  assert.notEqual(Date.now(), Date.parse('2027-06-01T00:00:00.000Z'));
});

test('twoTenants + assertTenantOnly: cross-tenant leak is caught', () => {
  const { a, b } = twoTenants('plt00');
  assert.notEqual(a.companyId, b.companyId);
  assert.equal(b.context.company_id, b.companyId);
  assert.doesNotThrow(() => assertTenantOnly([a.companyId, a.companyId], a));
  assert.throws(() => assertTenantOnly([a.companyId, b.companyId], a), /leaked company/);
});

test('faultInjector: throw/duplicate/drop, bounded by times', async () => {
  let calls = 0;
  const port = { async charge(x) { calls += 1; return x * 2; } };
  const throwing = faultInjector(port, [{ kind: 'throw', match: 'charge', times: 1 }]);
  await assert.rejects(() => throwing.charge(2), InjectedFault);
  assert.equal(await throwing.charge(2), 4); // budget spent: passes through

  calls = 0;
  const duplicating = faultInjector(port, [{ kind: 'duplicate', match: 'charge', times: 1 }]);
  assert.equal(await duplicating.charge(3), 6);
  assert.equal(calls, 2); // delivered twice: idempotency must absorb it

  const dropping = faultInjector(port, [{ kind: 'drop', match: 'charge', times: 1 }]);
  assert.equal(await dropping.charge(5), undefined);
  assert.equal(await dropping.charge(5), 10);
});

test('outboxCollector: plan/execute shape, per-tenant views', () => {
  const clock = fakeClock(new Date('2026-02-01T00:00:00.000Z'));
  const outbox = outboxCollector(clock);
  const { a, b } = twoTenants('plt00');
  const staged = outbox.plan({ type: 'action.completed', companyId: a.companyId, payload: { id: 1 } });
  assert.equal(outbox.events.length, 0); // planned, not yet executed
  outbox.execute(staged);
  outbox.emit('action.completed', b.companyId);
  assert.equal(outbox.events.length, 2);
  assert.equal(outbox.forTenant(a.companyId).length, 1);
  assert.equal(outbox.forTenant(b.companyId).length, 1);
  assert.equal(outbox.events[0].at.toISOString(), '2026-02-01T00:00:00.000Z');
});
