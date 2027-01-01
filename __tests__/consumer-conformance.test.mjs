// Consumer conformance: does a product's own configuration agree with itself?
//
// Each negative case below is the *same* mistake a real product made, reduced to one field. The
// point of the module is that none of them is a type error: every one of these subjects compiles,
// validates against its own schema where one applies, and ships.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ACTION_DATA_CLASSES,
  assertConsumerConformance,
  checkManifestCoherence,
  formatConformanceIssues,
} from '../dist/index.js';

const PRODUCT = 'one.hq';

function subject(overrides = {}) {
  return {
    product_id: PRODUCT,
    navigation: [
      { id: `${PRODUCT}.home`, label_key: 'nav.home', route: '/' },
      { id: `${PRODUCT}.entities`, label_key: 'nav.entities', route: '/entities' },
    ],
    routes: [
      { id: `${PRODUCT}.home`, path: '/' },
      { id: `${PRODUCT}.entities`, path: '/entities' },
    ],
    entitlements: ['hq.entities.read'],
    actions: [
      {
        name: 'create',
        required_permission: 'hq.entities.write',
        idempotency: 'required',
        effects: {
          mutation: 'create',
          externality: 'none',
          reversibility: 'reversible',
          reads: ['operational'],
          writes: ['operational'],
          destinations: ['ottili_internal'],
        },
      },
    ],
    ...overrides,
  };
}

const codes = (s) => checkManifestCoherence(s).issues.map((i) => i.code);
const errorCodes = (s) =>
  checkManifestCoherence(s)
    .issues.filter((i) => i.severity === 'error')
    .map((i) => i.code);

test('a healthy product is conformant and says so with no issues at all', () => {
  const outcome = checkManifestCoherence(subject());
  assert.deepEqual(outcome.issues, []);
  assert.equal(outcome.conformant, true);
  assert.equal(formatConformanceIssues([]), 'no issues');
});

test('no product id means nothing can be checked, so it fails rather than passes', () => {
  const outcome = checkManifestCoherence({ product_id: '  ' });
  assert.equal(outcome.conformant, false);
  assert.deepEqual(
    outcome.issues.map((i) => i.code),
    ['SUBJECT_INCOMPLETE'],
  );
});

test('navigation pointing at a route the product does not declare is an error', () => {
  assert.deepEqual(
    errorCodes(
      subject({
        navigation: [{ id: `${PRODUCT}.billing`, label_key: 'nav.billing', route: '/billing' }],
      }),
    ),
    ['NAVIGATION_ROUTE_UNKNOWN'],
  );
});

test('navigation behind an entitlement this company does not hold is an error', () => {
  assert.deepEqual(
    errorCodes(
      subject({
        entitlements: [],
        navigation: [
          {
            id: `${PRODUCT}.entities`,
            label_key: 'nav.entities',
            route: '/entities',
            required_entitlements: ['hq.entities.read'],
          },
        ],
      }),
    ),
    ['NAVIGATION_ENTITLEMENT_NOT_GRANTED'],
  );
});

test('a granted entitlement produces no issue: the check compares, it does not require', () => {
  assert.deepEqual(
    codes(
      subject({
        entitlements: ['hq.entities.read'],
        navigation: [
          {
            id: `${PRODUCT}.entities`,
            route: '/entities',
            label_key: 'nav.entities',
            required_entitlements: ['hq.entities.read'],
          },
        ],
      }),
    ),
    [],
  );
});

test('an undotted or duplicated navigation id is refused; an unlabelled one is a warning', () => {
  assert.deepEqual(
    errorCodes(
      subject({
        navigation: [
          { id: 'home', label_key: 'nav.home', route: '/' },
          { id: `${PRODUCT}.home`, label_key: 'nav.home', route: '/' },
          { id: `${PRODUCT}.home`, label_key: 'nav.home', route: '/' },
          { id: `${PRODUCT}.other`, route: '/' },
        ],
      }),
    ),
    ['NAVIGATION_ID_NOT_DOTTED', 'NAVIGATION_ID_DUPLICATE'],
  );
  const warning = checkManifestCoherence(
    subject({ navigation: [{ id: `${PRODUCT}.other`, route: '/' }] }),
  );
  assert.deepEqual(
    warning.issues.map((i) => [i.severity, i.code]),
    [['warning', 'NAVIGATION_LABEL_MISSING']],
  );
  assert.equal(warning.conformant, true, 'a warning is reported, not thrown');
});

test('nested navigation is checked too: a child is a navigation entry', () => {
  assert.deepEqual(
    errorCodes(
      subject({
        navigation: [
          {
            id: `${PRODUCT}.billing`,
            label_key: 'nav.billing',
            route: '/',
            children: [{ id: `${PRODUCT}.billing.list`, label_key: 'nav.list', route: '/nope' }],
          },
        ],
      }),
    ),
    ['NAVIGATION_ROUTE_UNKNOWN'],
  );
  const path = checkManifestCoherence(
    subject({
      navigation: [
        {
          id: `${PRODUCT}.billing`,
          label_key: 'nav.billing',
          route: '/',
          children: [{ id: `${PRODUCT}.billing.list`, label_key: 'nav.list', route: '/nope' }],
        },
      ],
    }),
  );
  assert.equal(path.issues[0].path, 'navigation[0].children[0].route');
});

test('duplicate route ids and paths, and a route that is not relative, are errors', () => {
  assert.deepEqual(
    errorCodes(
      subject({
        routes: [
          { id: 'a', path: '/x' },
          { id: 'a', path: '/y' },
          { id: 'b', path: '/y' },
          { id: 'c', path: 'https://elsewhere.example/x' },
        ],
        navigation: [],
      }),
    ),
    ['ROUTE_DUPLICATE_ID', 'ROUTE_DUPLICATE_PATH', 'ROUTE_PATH_NOT_RELATIVE'],
  );
});

test('navigation is only checked against routes when routes were supplied', () => {
  const noRoutes = subject();
  delete noRoutes.routes;
  assert.deepEqual(codes(noRoutes), []);
});

const CANONICAL = {
  schema_version: 'ottili.product/v2',
  product_id: PRODUCT,
  host: { surface_id: `${PRODUCT}.shell`, route_base: '/c/acme' },
  routes: [
    { id: `${PRODUCT}.home`, path: '/c/acme', required_permissions: [] },
    { id: `${PRODUCT}.entities`, path: '/c/acme/entities', required_permissions: [] },
  ],
  data_classes: ['operational'],
  actions: {
    catalog_ref: 'contract://one.hq.customer/v1',
    definitions: [
      {
        name: 'create',
        version: '1.0.0',
        input_schema: { contract: 'contract://one.hq.customer/v1', version: '1.0.0' },
        output_schema: { contract: 'contract://one.hq.customer/v1', version: '1.0.0' },
        effect_summary_schema: { contract: 'contract://one.hq.customer/v1', version: '1.0.0' },
        required_permission: 'hq.entities.write',
        idempotency: 'required',
        effects: {
          mutation: 'create',
          externality: 'none',
          reversibility: 'reversible',
          reads: ['operational'],
          writes: ['operational'],
          destinations: ['ottili_internal'],
        },
      },
    ],
  },
};

test('a canonical manifest is read as the authority over the loose claims', () => {
  const outcome = checkManifestCoherence(
    subject({
      routes: [],
      navigation: [],
      actions: [],
      manifest: CANONICAL,
    }),
  );
  assert.deepEqual(outcome.issues, []);
  assert.equal(outcome.conformant, true);
});

test('a manifest about another product is refused', () => {
  assert.deepEqual(
    errorCodes(
      subject({
        navigation: [],
        routes: [],
        manifest: { ...CANONICAL, product_id: 'one.other' },
      }),
    ),
    ['MANIFEST_PRODUCT_MISMATCH'],
  );
});

test('a pre-v2 manifest is reported as not canonical, and the loose claims are still checked', () => {
  const outcome = checkManifestCoherence(
    subject({
      manifest: { product_id: PRODUCT, navigation: [], dev_fixture_alias: {} },
      navigation: [{ id: `${PRODUCT}.billing`, label_key: 'nav.billing', route: '/billing' }],
    }),
  );
  assert.deepEqual(
    outcome.issues.map((i) => [i.severity, i.code]),
    [
      ['warning', 'MANIFEST_NOT_CANONICAL'],
      ['error', 'NAVIGATION_ROUTE_UNKNOWN'],
    ],
  );
});

test('a route outside the host route_base is a warning, because a relative reading is possible', () => {
  const outcome = checkManifestCoherence(
    subject({
      navigation: [],
      manifest: {
        ...CANONICAL,
        routes: [
          { id: `${PRODUCT}.home`, path: '/c/acme', required_permissions: [] },
          { id: `${PRODUCT}.legacy`, path: '/legacy', required_permissions: [] },
        ],
      },
    }),
  );
  assert.deepEqual(
    outcome.issues.map((i) => [i.severity, i.code]),
    [['warning', 'ROUTE_OUTSIDE_HOST_BASE']],
  );
});

test('a dotted Action name is refused: the contract says the name is inside the namespace', () => {
  assert.deepEqual(
    errorCodes(
      subject({
        actions: [{ name: 'hq.entities.create', required_permission: 'hq.entities.write' }],
      }),
    ),
    ['ACTION_NAME_DOTTED'],
  );
});

test('two actions with one name are refused', () => {
  assert.deepEqual(
    errorCodes(
      subject({
        actions: [
          { name: 'create', required_permission: 'hq.entities.write' },
          { name: 'create', required_permission: 'hq.entities.admin' },
        ],
      }),
    ),
    ['ACTION_NAME_DUPLICATE'],
  );
});

test('an Action with no permission is the dead button this module exists to catch', () => {
  assert.deepEqual(
    errorCodes(subject({ actions: [{ name: 'create', required_permission: '' }] })),
    ['ACTION_PERMISSION_MISSING'],
  );
  assert.deepEqual(
    errorCodes(subject({ actions: [{ name: 'create', required_permission: 'write' }] })),
    ['ACTION_PERMISSION_NOT_DOTTED'],
  );
});

test('an Action behind an entitlement this company does not hold is an error', () => {
  assert.deepEqual(
    errorCodes(
      subject({
        entitlements: [],
        actions: [
          {
            name: 'create',
            required_permission: 'hq.entities.write',
            required_entitlements: ['hq.entities.write'],
          },
        ],
      }),
    ),
    ['ACTION_ENTITLEMENT_NOT_GRANTED'],
  );
});

test('an effect class outside contract://platform/action/v1 is an error, not a warning', () => {
  const outcome = checkManifestCoherence(
    subject({
      actions: [
        {
          name: 'create',
          required_permission: 'hq.entities.write',
          effects: {
            mutation: 'create',
            externality: 'none',
            reversibility: 'reversible',
            reads: ['business_contact', 'customer_data'],
            writes: [],
            destinations: ['ottili_internal'],
          },
        },
      ],
    }),
  );
  assert.deepEqual(
    outcome.issues.map((i) => i.code),
    ['ACTION_EFFECT_CLASS_UNKNOWN'],
  );
  assert.equal(outcome.conformant, false);
  // The known half of the same list is accepted, which is what makes the refusal meaningful.
  assert.ok(ACTION_DATA_CLASSES.includes('business_contact'));
});

test('an unknown destination is refused with its own code', () => {
  assert.deepEqual(
    errorCodes(
      subject({
        actions: [
          {
            name: 'create',
            required_permission: 'hq.entities.write',
            effects: {
              mutation: 'none',
              externality: 'none',
              reversibility: 'reversible',
              reads: [],
              writes: [],
              destinations: ['the_internet'],
            },
          },
        ],
      }),
    ),
    ['ACTION_EFFECT_DESTINATION_UNKNOWN'],
  );
});

const destructive = (over = {}) => ({
  name: 'delete',
  required_permission: 'hq.entities.admin',
  idempotency: 'supported',
  effects: {
    mutation: 'delete',
    externality: 'none',
    reversibility: 'irreversible',
    reads: ['operational'],
    writes: ['operational'],
    destinations: ['ottili_internal'],
  },
  ...over,
});

test('an irreversible deletion needs an approval policy or a dry run', () => {
  assert.deepEqual(errorCodes(subject({ actions: [destructive()] })), [
    'ACTION_IRREVERSIBLE_WITHOUT_APPROVAL',
  ]);
  assert.deepEqual(errorCodes(subject({ actions: [destructive({ supports_dry_run: true })] })), []);
  assert.deepEqual(
    errorCodes(
      subject({
        actions: [
          destructive({ approval: { policy: 'hq.entities.delete', expires_in_seconds: 900 } }),
        ],
      }),
    ),
    [],
  );
  // A reversible deletion is a different claim, and it does not need one.
  assert.deepEqual(
    errorCodes(
      subject({
        actions: [
          destructive({
            effects: { ...destructive().effects, reversibility: 'compensatable' },
          }),
        ],
      }),
    ),
    [],
  );
});

test('a mutating Action with no idempotency is reported but does not fail the build', () => {
  const outcome = checkManifestCoherence(
    subject({
      actions: [destructive({ idempotency: 'none', supports_dry_run: true })],
    }),
  );
  assert.deepEqual(
    outcome.issues.map((i) => [i.severity, i.code]),
    [['warning', 'ACTION_NON_IDEMPOTENT_MUTATION']],
  );
  assert.equal(outcome.conformant, true);
});

test('a token Foundation does not publish is an error when the published set is known', () => {
  assert.deepEqual(
    errorCodes(
      subject({
        tokens: {
          used: ['--ottili-color-accent', 'ottili-card', '--brand-blue'],
          foundation: ['--ottili-color-accent', 'ottili-card'],
        },
      }),
    ),
    ['UI_TOKEN_NOT_FOUNDATION'],
  );
});

test('without the published set only the naming rule can be enforced, and it still refuses', () => {
  assert.deepEqual(
    errorCodes(subject({ tokens: { used: ['--ottili-color-accent', 'ottili-card'] } })),
    [],
  );
  assert.deepEqual(
    errorCodes(subject({ tokens: { used: ['--ottili-color-accent', '--brand-blue'] } })),
    ['UI_TOKEN_NOT_NAMESPACED'],
  );
  assert.deepEqual(errorCodes(subject({ tokens: { used: ['Card'] } })), [
    'UI_TOKEN_NOT_NAMESPACED',
  ]);
});

test('assert throws on an error, names the code, and returns the warnings when conformant', () => {
  assert.throws(
    () => assertConsumerConformance(subject({ tokens: { used: ['--brand-blue'] } })),
    (error) => {
      assert.match(
        error.message,
        new RegExp(`^${PRODUCT} is not Foundation-conformant \\(1 error\\)`),
      );
      assert.match(error.message, /UI_TOKEN_NOT_NAMESPACED/);
      assert.match(error.message, /tokens\.used\[0\]/);
      return true;
    },
  );
  const warned = checkManifestCoherence(subject({ manifest: { product_id: PRODUCT } }));
  assert.equal(warned.conformant, true);
  assert.doesNotThrow(() =>
    assertConsumerConformance(subject({ manifest: { product_id: PRODUCT } })),
  );
});
