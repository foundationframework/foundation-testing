# @ottili/foundation-testing

Ottili Foundation v2 package, stage **D0**.

Runtime support (declared): `B / N / S / T` (B/N/S/T).
Runtime support proven by the D0 packed-consumer harness: `N, S`.

Public subpaths: `.`, `./fake-server`, `./conformance`.

D0 contains no domain logic and no service behavior. It fixes the package identity,
export surface and dependency edges so consumers can be tested against real artifacts.

## Consumer conformance

`assertConsumerConformance(subject)` and `checkManifestCoherence(subject)` check a product's own
claims against each other and against the company it is running for, so a control that is drawn and
can never work fails the consumer's build. Exported from `.` and from `./conformance`.

```js
import { assertConsumerConformance } from '@ottili/foundation-testing/conformance';

assertConsumerConformance({
  product_id: 'one.hq',
  navigation: [{ id: 'one.hq.entities', label_key: 'nav.entities', route: '/entities' }],
  routes: [{ id: 'one.hq.entities', path: '/entities' }],
  entitlements: ['hq.entities.read'],
  actions: [{ name: 'create', required_permission: 'hq.entities.write' }],
  tokens: { used: ['--ottili-color-accent', 'ottili-card'] },
});
```

The checks are: navigation reaches routes the product declares and no entitlement the company lacks;
routes are unique, relative and under the host's `route_base`; an Action's name is undotted and
inside the product's namespace, names the permission it runs against, and declares effects in the
`contract://platform/action/v1` vocabularies; an irreversible deletion carries an approval policy or
a dry run; and the product's styling uses tokens Foundation publishes. A canonical
`ottili.product/v2` manifest is read as the authority and a pre-v2 one is reported as
`MANIFEST_NOT_CANONICAL` — a warning, not a silent pass, because a check that did not run is not a
check that passed. Errors throw from `assertConsumerConformance`; warnings do not.
