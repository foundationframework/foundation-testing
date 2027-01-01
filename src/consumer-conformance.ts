// @ottili/foundation-testing — the consumer conformance assertions.
//
// v2 rewrite of the v1 module in `packages/foundation/testing/src/conformance.ts`. The intent is
// unchanged and it is the intent that matters: a product's own claims about itself — its manifest,
// its navigation, its entitlements, its actions, its styling — are checked against each other and
// against the company it is actually running for, so the failure mode v1 called Registry Fiction
// (a control that is drawn, is reachable and is never actually usable) fails the build instead of
// being discovered by a customer.
//
// Two things changed because the line changed underneath it, and both are deliberate:
//
//   1. **The manifest is optional; the claims are not.** v1 had one manifest type
//      (`OttiliProductManifest`) carrying routes, capabilities, actions and help in one document,
//      so `checkManifestCoherence(manifest)` could read everything off one value. The v2 canonical
//      manifest (`ottili.product/v2`) owns routes, actions, data classes and the host — and
//      deliberately owns *nothing* about navigation, entitlements or tokens, which are runtime
//      facts the bootstrap and the entitlements contracts answer. A consumer therefore hands this
//      module a *subject*: the manifest document when it publishes one, plus the navigation, the
//      entitlement grants and the token usage it is rendering with. Each is a value the consumer
//      holds; nothing here is read from a filesystem or guessed.
//
//   2. **A manifest that is not canonical is reported, not accepted.** A product still on a
//      pre-v2 manifest (the product starter is — see its `manifest/README.md`, WORKAROUND-E) gets
//      a warning naming the checks that could not run. Skipping them silently would be a green
//      that was not measured, which is the exact thing this module exists to stop.
//
// Every rule below is traceable to a contract, and two of them are *only* here because the
// contract says so in words:
//
//   - `ACTION_NAME_DOTTED`: the manifest states that an Action's name is "not dotted: a dot here
//     would blur where the product id ends and the Action begins, which is precisely the ambiguity
//     that lets one product squat another's namespace."
//   - `ACTION_EFFECT_CLASS_UNKNOWN` / `ACTION_EFFECT_DESTINATION_UNKNOWN`: effects use the closed
//     `contract://platform/action/v1` vocabularies, and the manifest states that an Action which
//     declares less than it does "fails closed at execution with an effect-escalation security
//     event". A name outside the closed vocabulary cannot be resolved at all, so it is caught here
//     where the author can still see it.
//
// The token rule is the other half of the job. "Uses Foundation tokens" is otherwise a style
// preference no tenant re-seed can enforce; here it fails closed, and it fails closed in the
// direction that matters: a name the consumer supplies and Foundation does not publish is an error,
// never a warning.

export const MODULE_ID = 'ottili.foundation.testing/consumer-conformance' as const;

/** The only manifest schema whose route, action and effect rules are checked as canonical. */
export const CANONICAL_PRODUCT_SCHEMA_VERSION = 'ottili.product/v2' as const;

/** The contract's vocabulary for what an Action reads and writes, copied, not invented. */
export const ACTION_DATA_CLASSES: readonly string[] = Object.freeze([
  'public',
  'operational',
  'business_contact',
  'customer_content',
  'personal_data',
  'special_category',
  'company_confidential',
  'secret',
]);

/** The contract's vocabulary for where an Action's effects land. */
export const ACTION_DATA_DESTINATIONS: readonly string[] = Object.freeze([
  'none',
  'ottili_internal',
  'customer_tenant',
  'third_party',
  'public_internet',
]);

export type ConformanceSeverity = 'error' | 'warning';

export const CONFORMANCE_CODES = [
  'SUBJECT_INCOMPLETE',
  'MANIFEST_PRODUCT_MISMATCH',
  'MANIFEST_NOT_CANONICAL',
  'ROUTE_DUPLICATE_ID',
  'ROUTE_DUPLICATE_PATH',
  'ROUTE_PATH_NOT_RELATIVE',
  'ROUTE_OUTSIDE_HOST_BASE',
  'NAVIGATION_ID_DUPLICATE',
  'NAVIGATION_ID_NOT_DOTTED',
  'NAVIGATION_LABEL_MISSING',
  'NAVIGATION_ROUTE_UNKNOWN',
  'NAVIGATION_ENTITLEMENT_NOT_GRANTED',
  'ACTION_NAME_DUPLICATE',
  'ACTION_NAME_DOTTED',
  'ACTION_PERMISSION_MISSING',
  'ACTION_PERMISSION_NOT_DOTTED',
  'ACTION_ENTITLEMENT_NOT_GRANTED',
  'ACTION_EFFECT_CLASS_UNKNOWN',
  'ACTION_EFFECT_DESTINATION_UNKNOWN',
  'ACTION_IRREVERSIBLE_WITHOUT_APPROVAL',
  'ACTION_NON_IDEMPOTENT_MUTATION',
  'UI_TOKEN_NOT_FOUNDATION',
  'UI_TOKEN_NOT_NAMESPACED',
] as const;

export type ConformanceCode = (typeof CONFORMANCE_CODES)[number];

export interface ConformanceIssue {
  readonly severity: ConformanceSeverity;
  readonly code: ConformanceCode;
  /** Dotted path into the subject, e.g. `navigation[1].route`. */
  readonly path: string;
  readonly message: string;
}

export interface ConformanceResult {
  readonly conformant: boolean;
  readonly issues: readonly ConformanceIssue[];
}

// ---------------------------------------------------------------------------
// The subject: the claims a product makes about itself.
//
// Structural types on purpose. A harness that imported a Foundation type would agree with
// Foundation by construction — the same argument `conformance.ts` makes for its probes. These are
// the shapes the contracts already state, narrowed to what a consumer must hand over; none of them
// is a second definition of a manifest, a navigation item or an action.

// --------------------------------------------------------------------------- navigation

export interface NavigationClaim {
  readonly id: string;
  readonly route: string;
  /** The contract's `label_key`. */
  readonly label_key?: string | null;
  /** Product copy, for the manifests that have not moved to message keys yet. */
  readonly label?: string | null;
  readonly required_permissions?: readonly string[];
  readonly required_entitlements?: readonly string[] | null;
  readonly children?: readonly NavigationClaim[] | null;
}

export interface RouteClaim {
  readonly id: string;
  readonly path: string;
  readonly required_permissions?: readonly string[];
}

// ----------------------------------------------------------------------------- actions

export interface ActionEffectClaim {
  readonly mutation: 'none' | 'create' | 'update' | 'delete' | 'mixed';
  readonly externality: 'none' | 'ottili' | 'third_party' | 'public';
  readonly reversibility: 'reversible' | 'compensatable' | 'irreversible';
  readonly reads?: readonly string[];
  readonly writes?: readonly string[];
  readonly destinations?: readonly string[];
}

export interface ActionClaim {
  readonly name: string;
  readonly required_permission: string;
  readonly required_entitlements?: readonly string[];
  readonly idempotency?: 'required' | 'supported' | 'none';
  readonly risk_class?: 'low' | 'moderate' | 'high' | 'critical';
  readonly approval?: { readonly policy: string; readonly expires_in_seconds: number } | null;
  readonly supports_dry_run?: boolean;
  readonly effects?: ActionEffectClaim;
}

// ------------------------------------------------------------------------------ tokens

export interface TokenUsage {
  /**
   * Every token or class name the product's own UI reaches for by name: CSS custom properties
   * (`--ottili-color-accent`) and class names (`ottili-card`).
   */
  readonly used: readonly string[];
  /**
   * The names Foundation publishes. Optional, and the difference is reported rather than hidden:
   * with the list, a name Foundation does not publish is an error; without it only the naming rule
   * can be enforced — weaker, and still fails closed on a product-private token.
   */
  readonly foundation?: readonly string[];
}

// ------------------------------------------------------------------------- the subject

export interface ConsumerConformanceSubject {
  /** The product these claims are about. */
  readonly product_id: string;
  /** The navigation the product renders, in the shape the bootstrap contract returns. */
  readonly navigation?: readonly NavigationClaim[];
  /** The routes the product implements. Absent means the navigation check is skipped, not passed. */
  readonly routes?: readonly RouteClaim[];
  /** Entitlement ids the current company is granted, from `ottili.entitlements/v2`. */
  readonly entitlements?: readonly string[];
  /** The actions the product declares, in the shape `actions.definitions` carries them. */
  readonly actions?: readonly ActionClaim[];
  readonly tokens?: TokenUsage;
  /** The canonical `ottili.product/v2` document, when the product publishes one. */
  readonly manifest?: Readonly<Record<string, unknown>>;
}

// --------------------------------------------------------------------------- the rules

function issue(
  severity: ConformanceSeverity,
  code: ConformanceCode,
  path: string,
  message: string,
): ConformanceIssue {
  return { severity, code, path, message };
}

function result(issues: readonly ConformanceIssue[]): ConformanceResult {
  return {
    conformant: !issues.some((i) => i.severity === 'error'),
    issues: Object.freeze([...issues]),
  };
}

/** Foundation's own naming. Anything else is a product-private token no tenant re-seed can reach. */
const FOUNDATION_TOKEN_NAME = /^--ottili-[a-z0-9-]+$/;
const FOUNDATION_CLASS_NAME = /^ottili-[a-z0-9-]*$/;
/** `ottili.foundation`'s `dottedId`: at least one dot, lowercase, no leading or trailing dot. */
const DOTTED_ID = /^[a-z][a-z0-9]*(\.[a-z0-9_-]+)+$/;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asStringArray(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === 'string');
}

type Resolved = Readonly<Record<string, unknown>> | null;

/**
 * Routes, from whichever source is present.
 *
 * The canonical manifest wins when there is one: it is the signed document, and a product that
 * publishes it has said where its truth is. The loose `routes` claim is the pre-v2 path.
 */
function resolveRoutes(
  subject: ConsumerConformanceSubject,
  manifest: Resolved,
  issues: ConformanceIssue[],
): readonly RouteClaim[] | null {
  if (manifest === null) return subject.routes ?? null;
  const declared = manifest['routes'];
  if (!Array.isArray(declared)) {
    issues.push(
      issue(
        'warning',
        'MANIFEST_NOT_CANONICAL',
        'manifest.routes',
        'The manifest declares ottili.product/v2 but carries no routes array, so no route rule could be checked.',
      ),
    );
    return null;
  }
  return declared.filter(isRecord).map((route) => ({
    id: String(route['id'] ?? ''),
    path: String(route['path'] ?? ''),
  }));
}

/**
 * Built field by field rather than with conditional spreads.
 *
 * `exactOptionalPropertyTypes` is on in this workspace, and spreading a union (`{} | { x: T }`)
 * produces an optional property *with* `undefined` in its type — which `ActionClaim` refuses. A
 * member the manifest does not carry is genuinely absent here, and this is the only way to say so
 * without widening the claim's type.
 */
function resolveActions(
  subject: ConsumerConformanceSubject,
  manifest: Resolved,
): readonly ActionClaim[] | null {
  if (manifest === null) return subject.actions ?? null;
  const actions = manifest['actions'];
  if (!isRecord(actions) || !Array.isArray(actions['definitions'])) return null;
  const definitions = actions['definitions'].filter(isRecord);
  return definitions.map((action) => {
    const claim = {
      name: String(action['name'] ?? ''),
      required_permission: String(action['required_permission'] ?? ''),
    } as {
      name: string;
      required_permission: string;
      required_entitlements?: readonly string[];
      idempotency?: ActionClaim['idempotency'];
      approval?: ActionClaim['approval'];
      supports_dry_run?: boolean;
      effects?: ActionEffectClaim;
    };
    const entitlements = action['required_entitlements'];
    if (entitlements !== undefined) claim.required_entitlements = asStringArray(entitlements);
    if (action['idempotency'] !== undefined) {
      claim.idempotency = action['idempotency'] as ActionClaim['idempotency'];
    }
    if (action['approval'] !== undefined) {
      claim.approval = action['approval'] as ActionClaim['approval'];
    }
    if (action['supports_dry_run'] !== undefined) {
      claim.supports_dry_run = action['supports_dry_run'] as boolean;
    }
    if (isRecord(action['effects'])) {
      claim.effects = action['effects'] as unknown as ActionEffectClaim;
    }
    return claim as ActionClaim;
  });
}

function flattenNavigation(
  items: readonly NavigationClaim[],
  path = 'navigation',
): readonly { readonly claim: NavigationClaim; readonly path: string }[] {
  const out: { claim: NavigationClaim; path: string }[] = [];
  items.forEach((claim, index) => {
    const here = `${path}[${index}]`;
    out.push({ claim, path: here });
    if (claim.children !== undefined && claim.children !== null) {
      out.push(...flattenNavigation(claim.children, `${here}.children`));
    }
  });
  return out;
}

/**
 * The manifest, the navigation, the entitlements, the actions and the styling agree.
 *
 * Every rule is a contradiction that produces a dead control, and none of them is caught by a type
 * check: each of them is structurally valid on its own.
 */
export function checkManifestCoherence(subject: ConsumerConformanceSubject): ConformanceResult {
  const issues: ConformanceIssue[] = [];

  // --- fail closed on a subject that cannot answer the question ---------------------------
  if (typeof subject.product_id !== 'string' || subject.product_id.trim().length === 0) {
    issues.push(
      issue(
        'error',
        'SUBJECT_INCOMPLETE',
        'product_id',
        'No product id: every id below is checked against the product it belongs to, so without one nothing can be checked.',
      ),
    );
    return result(issues);
  }
  const productId = subject.product_id;

  // --- the manifest, when there is one ---------------------------------------------------
  let manifest: Resolved = null;
  if (subject.manifest !== undefined) {
    if (!isRecord(subject.manifest)) {
      issues.push(
        issue('error', 'SUBJECT_INCOMPLETE', 'manifest', 'The manifest is not an object.'),
      );
    } else if (subject.manifest['schema_version'] === CANONICAL_PRODUCT_SCHEMA_VERSION) {
      manifest = subject.manifest;
      if (manifest['product_id'] !== productId) {
        issues.push(
          issue(
            'error',
            'MANIFEST_PRODUCT_MISMATCH',
            'manifest.product_id',
            `The subject is about "${productId}" but the manifest declares "${String(manifest['product_id'])}".`,
          ),
        );
      }
    } else {
      issues.push(
        issue(
          'warning',
          'MANIFEST_NOT_CANONICAL',
          'manifest.schema_version',
          `The manifest declares ${JSON.stringify(subject.manifest['schema_version'] ?? null)} rather than "${CANONICAL_PRODUCT_SCHEMA_VERSION}", so the route and Action rules were checked against the loose claims instead.`,
        ),
      );
    }
  }

  const routes = resolveRoutes(subject, manifest, issues);
  const actions = resolveActions(subject, manifest);
  const granted = new Set(subject.entitlements ?? []);

  // --- routes ----------------------------------------------------------------------------
  const routeIds = new Set<string>();
  const routePaths = new Map<string, string>();
  const host = manifest === null ? null : manifest['host'];
  const hostBase = isRecord(host) ? String(host['route_base'] ?? '') : '';
  for (const route of routes ?? []) {
    if (routeIds.has(route.id)) {
      issues.push(
        issue(
          'error',
          'ROUTE_DUPLICATE_ID',
          `routes.${route.id}`,
          `Duplicate route id "${route.id}".`,
        ),
      );
    }
    routeIds.add(route.id);
    const owner = routePaths.get(route.path);
    if (owner !== undefined) {
      issues.push(
        issue(
          'error',
          'ROUTE_DUPLICATE_PATH',
          `routes.${route.id}`,
          `Route path "${route.path}" is claimed by both "${owner}" and "${route.id}".`,
        ),
      );
    }
    routePaths.set(route.path, route.id);
    // An absolute URL here would retarget a consumer at a foreign origin; the contract says so.
    if (!route.path.startsWith('/') || /^\/\//.test(route.path)) {
      issues.push(
        issue(
          'error',
          'ROUTE_PATH_NOT_RELATIVE',
          `routes.${route.id}`,
          `Route "${route.id}" has path "${route.path}", which is not relative to the product host.`,
        ),
      );
    }
    if (hostBase.length > 0 && route.path !== hostBase && !route.path.startsWith(`${hostBase}/`)) {
      issues.push(
        issue(
          'warning',
          'ROUTE_OUTSIDE_HOST_BASE',
          `routes.${route.id}`,
          `Route "${route.path}" is not under the host's route_base "${hostBase}"; the host serves it at ${hostBase}${route.path}.`,
        ),
      );
    }
  }

  // --- navigation against routes and grants ----------------------------------------------
  const navIds = new Set<string>();
  for (const { claim, path } of flattenNavigation(subject.navigation ?? [])) {
    if (navIds.has(claim.id)) {
      issues.push(
        issue(
          'error',
          'NAVIGATION_ID_DUPLICATE',
          `${path}.id`,
          `Duplicate navigation id "${claim.id}".`,
        ),
      );
    }
    navIds.add(claim.id);
    if (!DOTTED_ID.test(claim.id)) {
      issues.push(
        issue(
          'error',
          'NAVIGATION_ID_NOT_DOTTED',
          `${path}.id`,
          `Navigation id "${claim.id}" is not a dotted id, so it cannot be matched against a route, a permission or an entitlement.`,
        ),
      );
    }
    if ((claim.label_key ?? claim.label ?? '') === '') {
      issues.push(
        issue(
          'warning',
          'NAVIGATION_LABEL_MISSING',
          `${path}.label_key`,
          `Navigation entry "${claim.id}" has neither a label_key nor a label, so it renders as an unnamed link.`,
        ),
      );
    }
    if (routes !== null && !routePaths.has(claim.route)) {
      issues.push(
        issue(
          'error',
          'NAVIGATION_ROUTE_UNKNOWN',
          `${path}.route`,
          `Navigation entry "${claim.id}" points at "${claim.route}", which is not a route this product declares.`,
        ),
      );
    }
    for (const entitlement of claim.required_entitlements ?? []) {
      if (!granted.has(entitlement)) {
        issues.push(
          issue(
            'error',
            'NAVIGATION_ENTITLEMENT_NOT_GRANTED',
            `${path}.required_entitlements`,
            `Navigation entry "${claim.id}" requires entitlement "${entitlement}", which this company is not granted: the entry can never be drawn.`,
          ),
        );
      }
    }
  }

  // --- actions against grants and the contract's effect vocabularies ----------------------
  const actionNames = new Set<string>();
  for (const [index, action] of (actions ?? []).entries()) {
    const path = `actions[${index}]`;
    if (actionNames.has(action.name)) {
      issues.push(
        issue(
          'error',
          'ACTION_NAME_DUPLICATE',
          `${path}.name`,
          `Duplicate action name "${action.name}".`,
        ),
      );
    }
    actionNames.add(action.name);
    if (action.name.includes('.')) {
      issues.push(
        issue(
          'error',
          'ACTION_NAME_DOTTED',
          `${path}.name`,
          `Action name "${action.name}" is dotted. The contract requires the name inside the product's namespace: a dot blurs where the product id ends and the Action begins, which is the ambiguity that lets one product squat another's namespace.`,
        ),
      );
    }
    if (action.required_permission.trim().length === 0) {
      issues.push(
        issue(
          'error',
          'ACTION_PERMISSION_MISSING',
          `${path}.required_permission`,
          `Action "${action.name}" declares no permission: the UI cannot decide whether to draw it, and a button that is always drawn and always denied is the defect this module exists to catch.`,
        ),
      );
    } else if (!DOTTED_ID.test(action.required_permission)) {
      issues.push(
        issue(
          'error',
          'ACTION_PERMISSION_NOT_DOTTED',
          `${path}.required_permission`,
          `Action "${action.name}" declares permission "${action.required_permission}", which is not a dotted id.`,
        ),
      );
    }
    for (const entitlement of action.required_entitlements ?? []) {
      if (!granted.has(entitlement)) {
        issues.push(
          issue(
            'error',
            'ACTION_ENTITLEMENT_NOT_GRANTED',
            `${path}.required_entitlements`,
            `Action "${action.name}" requires entitlement "${entitlement}", which this company is not granted.`,
          ),
        );
      }
    }
    const effects = action.effects;
    if (effects === undefined) continue;
    for (const [kind, classes] of [
      ['reads', effects.reads ?? []],
      ['writes', effects.writes ?? []],
    ] as const) {
      for (const value of classes) {
        if (!ACTION_DATA_CLASSES.includes(value)) {
          issues.push(
            issue(
              'error',
              'ACTION_EFFECT_CLASS_UNKNOWN',
              `${path}.effects.${kind}`,
              `Action "${action.name}" ${kind} data class "${value}", which is not in contract://platform/action/v1. An Action that declares less than it does fails closed at execution with an effect-escalation security event.`,
            ),
          );
        }
      }
    }
    for (const value of effects.destinations ?? []) {
      if (!ACTION_DATA_DESTINATIONS.includes(value)) {
        issues.push(
          issue(
            'error',
            'ACTION_EFFECT_DESTINATION_UNKNOWN',
            `${path}.effects.destinations`,
            `Action "${action.name}" declares destination "${value}", which is not in contract://platform/action/v1.`,
          ),
        );
      }
    }
    // An irreversible deletion with neither an approval policy nor a dry run is a claim the
    // product cannot keep: the operation happens before anyone can see what it would do.
    const destroys = effects.mutation === 'delete' || effects.mutation === 'mixed';
    if (
      destroys &&
      effects.reversibility === 'irreversible' &&
      action.approval === undefined &&
      action.supports_dry_run !== true
    ) {
      issues.push(
        issue(
          'error',
          'ACTION_IRREVERSIBLE_WITHOUT_APPROVAL',
          `${path}.effects`,
          `Action "${action.name}" destroys data irreversibly with neither an approval policy nor a dry run.`,
        ),
      );
    }
    if (effects.mutation !== 'none' && action.idempotency === 'none') {
      issues.push(
        issue(
          'warning',
          'ACTION_NON_IDEMPOTENT_MUTATION',
          `${path}.idempotency`,
          `Action "${action.name}" mutates and declares no idempotency, so a retried call repeats it.`,
        ),
      );
    }
  }

  // --- styling ----------------------------------------------------------------------------
  const tokens = subject.tokens;
  if (tokens !== undefined) {
    const known = tokens.foundation === undefined ? null : new Set(tokens.foundation);
    for (const [index, name] of tokens.used.entries()) {
      if (known !== null) {
        if (!known.has(name)) {
          issues.push(
            issue(
              'error',
              'UI_TOKEN_NOT_FOUNDATION',
              `tokens.used[${index}]`,
              `"${name}" is not a token Foundation publishes, so no theme, density or contrast appearance resolves it.`,
            ),
          );
        }
        continue;
      }
      if (!FOUNDATION_TOKEN_NAME.test(name) && !FOUNDATION_CLASS_NAME.test(name)) {
        issues.push(
          issue(
            'error',
            'UI_TOKEN_NOT_NAMESPACED',
            `tokens.used[${index}]`,
            `"${name}" is not a Foundation token or class (--ottili-* / ottili-*). A product-private token cannot be re-seeded by a tenant.`,
          ),
        );
      }
    }
  }

  return result(issues);
}

/** Renders issues as a readable block for an assertion message. */
export function formatConformanceIssues(issues: readonly ConformanceIssue[]): string {
  if (issues.length === 0) return 'no issues';
  return issues
    .map((i) => `  [${i.severity}] ${i.code} at ${i.path}\n      ${i.message}`)
    .join('\n');
}

/**
 * Throws when the consumer is not conformant. Warnings do not throw.
 *
 * One call in a consumer's `test/conformance.test.mjs` is what makes a dead control build-breaking
 * rather than a documentation problem.
 */
export function assertConsumerConformance(subject: ConsumerConformanceSubject): ConformanceResult {
  const outcome = checkManifestCoherence(subject);
  if (!outcome.conformant) {
    const errors = outcome.issues.filter((i) => i.severity === 'error');
    throw new Error(
      `${subject.product_id} is not Foundation-conformant (${errors.length} error${errors.length === 1 ? '' : 's'}):\n${formatConformanceIssues(outcome.issues)}`,
    );
  }
  return outcome;
}
