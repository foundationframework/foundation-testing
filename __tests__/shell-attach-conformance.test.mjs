// Shell-attach conformance (GAP-24, r3-03): does a probe-emitted record validate against the
// contract? The record is a claim about what a fresh consumer wired; this file checks the claim
// is well-formed, and the probe is the authority on whether the claim is true.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  SHELL_ATTACH_CONFORMANCE_SCHEMA,
  assertShellAttachConformance,
  checkShellAttachConformance,
} from '../dist/index.js';

const MODULE_ID = 'ottili.foundation.react/boundary';
const ATTACH_MODULE_ID = 'ottili.foundation.shell/attach';

function record(overrides = {}) {
  return {
    schema_version: 'ottili.foundation.shell-attach-conformance/v1',
    product_id: 'one.fresh',
    boundary: {
      exported: true,
      module_id: MODULE_ID,
      marker: 'error',
    },
    attach: {
      exported: true,
      module_id: ATTACH_MODULE_ID,
      idempotent: true,
      disposer: { safe_to_call_twice: true },
    },
    idempotency: {
      same_root_same_disposer: true,
      distinct_roots_distinct_disposers: true,
    },
    problem_document: { invalid_root_throws: false, code: 'SHELL_ATTACH_INVALID_ROOT' },
    tenant_isolation: {
      registry_keyed_by_root: true,
      disposer_targets_one_shell: true,
    },
    ...overrides,
  };
}

test('a healthy record validates and the schema is registered', () => {
  assert.equal(SHELL_ATTACH_CONFORMANCE_SCHEMA.$id,
    'https://contracts.ottili.one/platform/foundation-shell-attach-conformance/v1');
  assert.deepEqual(checkShellAttachConformance(record()), []);
  assert.doesNotThrow(() => assertShellAttachConformance(record()));
});

test('a record with a missing required field is reported, not accepted', () => {
  const bad = record({ boundary: { exported: true, module_id: MODULE_ID } });
  const violations = checkShellAttachConformance(bad);
  assert.ok(violations.length > 0, 'expected violations for a missing marker');
  assert.ok(violations.some((v) => v.path.includes('boundary.marker')),
    `expected a marker violation, got ${JSON.stringify(violations)}`);
  assert.throws(() => assertShellAttachConformance(bad));
});

test('an unknown problem code is rejected by the closed enum', () => {
  const bad = record({ problem_document: { invalid_root_throws: false, code: 'BOGUS_CODE' } });
  assert.ok(checkShellAttachConformance(bad).length > 0);
});

test('a record that claims attach is not idempotent still validates structurally', () => {
  const bad = record({ idempotency: { same_root_same_disposer: false, distinct_roots_distinct_disposers: false } });
  assert.deepEqual(checkShellAttachConformance(bad), []);
  // Structural validity is not behavioural truth: the probe decides whether the claim is true.
  assert.equal(bad.idempotency.same_root_same_disposer, false);
});
