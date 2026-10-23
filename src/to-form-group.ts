import type { AbstractControl, AsyncValidatorFn, FormBuilder, FormGroup, ValidationErrors, ValidatorFn } from '@angular/forms';
import type { ArraySchema, ObjectSchema, ParseOptions, Schema } from 'vali-valid';
import type { Shape } from './internal/types';
import { toGroupValidator, toAsyncGroupValidator } from './to-group-validator';
import { toValidator } from './to-validator';
import { toAsyncValidator } from './to-async-validator';

export interface ToFormGroupOptions<T = any> {
  initial?: Partial<T>;
  criteriaMode?: ParseOptions['criteriaMode'];
  locale?: ParseOptions['locale'];
  /** Restricts validation to only checks tagged with a matching `{ ruleSet: '...' }` (plus any
   * untagged check, which always runs regardless) — passed straight through to every validator
   * this function builds (`toValidator`/`toAsyncValidator`/`toGroupValidator`/`toAsyncGroupValidator`). */
  ruleSets?: ParseOptions['ruleSets'];
}

/** Reads a field's `.default()` without a workaround — `safeParse(undefined)` IS the documented
 * way to read a default back off a schema (no public getter exists; see spec section 2). */
function readDefault(fieldSchema: Schema<unknown, any>): unknown {
  // `safeParse()` throws synchronously (rather than returning a result) when the schema has
  // async rules anywhere — it's not a validation failure, just "wrong method for this schema".
  // No default to read in that case; the group validator (not this seeding step) is what runs
  // the real async parse later.
  if (fieldSchema._hasAsync) return undefined;
  const result = fieldSchema.safeParse(undefined);
  return result.success ? result.data : undefined;
}

function isObjectSchema(schema: Schema<unknown, any>): schema is ObjectSchema<Shape> {
  const shape = (schema as unknown as { shape?: unknown }).shape;
  return typeof shape === 'object' && shape !== null;
}

// `ArraySchema` (like `ObjectSchema`) is a type-only export from `vali-valid` — there is no
// runtime class to `instanceof`-check against (confirmed against the core's actual built
// output, which only ever emits it as a type). Duck-type on `.arrayMinLength`, a method defined
// only on the class produced by `createArraySchema()` — NOT on `.item` (bug found in review:
// `SetSchema` also has `constructor(public item: T)`, so `.item` alone misdetects `vv.set()`
// fields as arrays and silently drops their `Set` value into an empty `FormArray`).
function isArraySchema(schema: Schema<unknown, any>): schema is ArraySchema<Schema<unknown, any>> {
  return typeof (schema as unknown as { arrayMinLength?: unknown }).arrayMinLength === 'function';
}

/** `.superRefine((value, ctx) => ...)` receives `ctx`, which can read `ctx.parent` — the SAME
 * sibling/outer-context access `.when()` uses internally. `.refine((value) => ...)` never
 * receives `ctx` at all (confirmed: `Schema.refine()`, `core/schema.ts`), so a `.refine()`-only
 * schema is provably safe to validate in isolation; a schema carrying even one `superRefine`
 * check is NOT — it might be a hand-rolled, `.when()`-equivalent cross-field check, and there is
 * no way to tell from the outside whether it actually reads `ctx.parent` or not. `fieldSchema
 * .safeParse(value)` called directly (not from inside a containing object's own `_parse()`) never
 * populates `ctx.parent` — isolating such a field would silently feed it an empty parent instead
 * of throwing, producing a wrong-but-plausible result (the exact bug class `.when()` had before
 * its own fix). Treat conservatively: any `superRefine` check anywhere on a schema means "this
 * node needs the group validator", same as an actual `.when()` wrapper. */
function hasSuperRefineCheck(schema: Schema<unknown, any>): boolean {
  const checks = (schema as unknown as { _checks?: Array<{ code: string }> })._checks;
  return Array.isArray(checks) && checks.some((c) => c.code === 'superRefine');
}

/** A field "needs group ownership" — no per-field validator of its own, handled exclusively by
 * the shared group validator (see `toFormGroup`'s "Hallazgo clave") — if it's a `.when()` field
 * OR carries a `superRefine` check anywhere on it (own-check or, for `.when()`, its `is`
 * predicate — already covered by `schema._isWhen`, a public getter added to `vali-valid`
 * 4.3.2+ specifically so adapters stop duck-typing `WhenSchema`'s internal shape). Everything
 * else (plain fields, `.refine()`-only fields, built-in array checks like
 * `.min()`/`.arrayUnique()`) is provably safe to validate on its own and gets its own
 * per-field/per-container validator instead — see `buildControl`. */
function needsGroupOwnership(schema: Schema<unknown, any>): boolean {
  return schema._isWhen || hasSuperRefineCheck(schema);
}

/**
 * Walks `schema.shape` (recursing into nested `vv.object()` fields only — see the array-item
 * caveat below) collecting the Angular dot-path of every field the GROUP-level validator must
 * own (see `needsGroupOwnership`). Every other field gets its own per-field/per-container
 * validator instead (see `buildControl`) and must be LEFT ALONE by the group validator's
 * `distributeErrors()` call — this is the allowlist that enforces that split.
 *
 * Does not recurse into `vv.array()` items: a `.when()`/context-sensitive check inside a
 * dynamically-sized array's element schema can't be given a static Angular path ahead of time.
 * Known, documented limitation (see README) — those specific fields fall back to the
 * pre-existing, less precise behavior rather than a path-based allowlist.
 */
function collectGroupOwnedPaths(schema: ObjectSchema<Shape>, basePath: string): Set<string> {
  const paths = new Set<string>();
  for (const [field, fieldSchema] of Object.entries(schema.shape)) {
    const path = basePath ? `${basePath}.${field}` : field;
    if (needsGroupOwnership(fieldSchema)) {
      paths.add(path);
      // A when-field's `then`/`otherwise` branches and a superRefine-bearing object's own nested
      // fields may themselves contain further when-fields — still worth collecting if this node
      // happens to also be an object we can recurse into (continue below rather than `continue`).
    }
    if (isObjectSchema(fieldSchema)) {
      for (const nested of collectGroupOwnedPaths(fieldSchema, path)) paths.add(nested);
    }
  }
  return paths;
}

/** Extracts ONLY a container schema's (object/array) own-level, path-less error messages from a
 * `SafeParseResult` — e.g. `vv.array(x).min(2)` failing, or a nested object's `.refine()`
 * failing. Deliberately ignores any item/field-indexed messages in the same result (`'0'`,
 * `'zip'`, ...): those belong to that item/field's OWN per-field validator, already attached
 * separately by `buildControl` — reporting them here too would duplicate/race with that. This is
 * possible because `vali-valid`'s container schemas (`ObjectSchema`/`ArraySchema`) only ever run
 * their own `.refine()`/built-in checks AFTER every item/field has already passed (confirmed by
 * reading `ArraySchema._parse()`: `if (anyInvalid) return INVALID;` short-circuits BEFORE its own
 * checks run) — so a failure's `flatten()` never has both an own-level (`''`) key and an
 * item-indexed key at the same time; it's one or the other. */
function ownRootErrors(result: { success: boolean; error?: unknown }): string[] | undefined {
  if (result.success) return undefined;
  const flat = (result.error as { flatten(): Record<string, string[]> }).flatten();
  return flat[''];
}

/** `ValidatorFn` for a container schema's (object/array) OWN checks only — see `ownRootErrors`.
 * Used for nested objects/arrays whose own checks are provably context-free (`!needsGroupOwnership`)
 * — e.g. `.refine()` or a built-in array check — so they can self-heal independently of any
 * sibling, instead of being starved by Angular's async-validator-skip-on-invalid-sibling rule
 * (see `toFormGroup`'s "Hallazgo clave"). */
function toContainerValidator(schema: Schema<unknown, any>, options?: ParseOptions): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const messages = ownRootErrors(schema.safeParse(control.value, options));
    return messages ? { valiValid: messages } : null;
  };
}

/** Async counterpart to `toContainerValidator()`. */
function toAsyncContainerValidator(schema: Schema<unknown, any>, options?: ParseOptions): AsyncValidatorFn {
  return async (control: AbstractControl): Promise<ValidationErrors | null> => {
    const messages = ownRootErrors(await schema.safeParseAsync(control.value, options));
    return messages ? { valiValid: messages } : null;
  };
}

/** Builds one control per field of `schema.shape`, recursing into nested object/array fields.
 * Every field gets its own validator UNLESS `needsGroupOwnership()` says otherwise — those are
 * owned exclusively by the group-level validator instead. */
function buildControls(fb: FormBuilder, shape: Shape, initial: Record<string, unknown>, options?: ParseOptions): Record<string, AbstractControl> {
  const controls: Record<string, AbstractControl> = {};
  for (const [field, fieldSchema] of Object.entries(shape)) {
    const fieldInitial = field in initial ? initial[field] : readDefault(fieldSchema);
    controls[field] = buildControl(fb, fieldSchema, fieldInitial, options);
  }
  return controls;
}

/** Attaches a container-own validator (see `toContainerValidator`) to `control` ONLY when
 * `fieldSchema` both owns real checks of its own AND is safe to validate in isolation — shared by
 * the object and array branches of `buildControl`, which are otherwise identical on this point. */
function attachContainerValidatorIfOwned(control: AbstractControl, fieldSchema: Schema<unknown, any>, options?: ParseOptions): void {
  if (needsGroupOwnership(fieldSchema) || fieldSchema._checks.length === 0) return;
  if (fieldSchema._hasAsync) control.setAsyncValidators([toAsyncContainerValidator(fieldSchema, options)]);
  else control.setValidators([toContainerValidator(fieldSchema, options)]);
  // `setValidators()`/`setAsyncValidators()` alone only REGISTER the validator for future runs —
  // they don't invoke it. Without this, a container built with an already-invalid initial value
  // (e.g. `{ min: 10, max: 1 }` failing `.refine()`) would silently report `errors: null` until
  // something ELSE happened to touch this exact control later.
  control.updateValueAndValidity({ onlySelf: true, emitEvent: false });
}

function buildObjectControl(fb: FormBuilder, fieldSchema: ObjectSchema<Shape>, initial: unknown, options?: ParseOptions): AbstractControl {
  const group = fb.group(buildControls(fb, fieldSchema.shape, (initial as Record<string, unknown>) ?? {}, options));
  attachContainerValidatorIfOwned(group, fieldSchema, options);
  return group;
}

function buildArrayControl(fb: FormBuilder, fieldSchema: ArraySchema<Schema<unknown, any>>, initial: unknown, options?: ParseOptions): AbstractControl {
  // The public `ArraySchema<T>` TYPE (unlike the runtime instance) never declares `.item` — same
  // `instanceof`-vs-type-only gap as `isArraySchema`, worked around the same way.
  const itemSchema = (fieldSchema as unknown as { item: Schema<unknown, any> }).item;
  const items = Array.isArray(initial) ? initial : [];
  const arr = fb.array(items.map((item) => buildControl(fb, itemSchema, item, options)));
  // Fixes a real gap found running a live Angular app: the array's OWN checks (`.min()`/
  // `.max()`/`.length()`/`.arrayUnique()`/`.arrayContains()`/`.refine()` chained on the array
  // itself, not its items) were never attached to anything — `form.validator` stayed `null` even
  // for e.g. `vv.array(x).min(2)` with too few items, so the live form never reflected it (only
  // `getTypedValue()` caught it, at submit time, with zero live feedback beforehand).
  attachContainerValidatorIfOwned(arr, fieldSchema, options);
  return arr;
}

function buildControl(fb: FormBuilder, fieldSchema: Schema<unknown, any>, initial: unknown, options?: ParseOptions): AbstractControl {
  if (isObjectSchema(fieldSchema)) return buildObjectControl(fb, fieldSchema, initial, options);
  if (isArraySchema(fieldSchema)) return buildArrayControl(fb, fieldSchema, initial, options);
  if (needsGroupOwnership(fieldSchema)) {
    // No per-field validator — either a `.when()` field (needs `ctx.parent`, only populated
    // during a whole-object parse) or a field carrying its own `superRefine` check that MIGHT
    // read `ctx.parent` the same way. The group validator (see `toFormGroup`) owns this field.
    return fb.control(initial ?? null);
  }
  return fb.control(
    initial ?? null,
    fieldSchema._hasAsync ? { asyncValidators: [toAsyncValidator(fieldSchema, options)] } : { validators: [toValidator(fieldSchema, options)] },
  );
}

/**
 * Builds a typed Angular `FormGroup` from a single `vv.object({...})`. Recurses into nested
 * `vv.object()`/`vv.array()` fields to build nested `FormGroup`/`FormArray`.
 *
 * **Hallazgo clave (found validating this adapter against a real Angular app, not in review):**
 * Angular's own Reactive Forms engine refuses to run a `FormGroup`'s async validator whenever ANY
 * descendant control already reports `INVALID` status — this is `AbstractControl`'s own
 * `_calculateStatus()`, not something an adapter can opt out of. The original design here
 * (confirmed correct for `.when()`, but incomplete) attached exactly ONE validator at the group
 * level for EVERY field, using `setErrors()` to push results onto every control. That works for
 * `.when()` (which genuinely needs the whole-object context), but for an ordinary independent
 * field — e.g. an async "username taken" check — it means: the moment ANY other field in the
 * form is invalid (an empty required field on initial load is the common case), Angular stops
 * calling the group's async validator at all, so the username field's own check never runs again,
 * no matter how long you wait, until every sibling becomes valid first. A real, common-case
 * regression this plan didn't anticipate.
 *
 * Fix: every field, container (object/array), or leaf, gets its OWN validator UNLESS
 * `needsGroupOwnership()` says it genuinely needs whole-object context — a `.when()` field, or
 * any field/container carrying a `superRefine` check (which MIGHT read `ctx.parent` the same way
 * `.when()` does internally; there's no way to tell from the outside, so it's treated the same,
 * conservatively). Everything else — plain fields, `.refine()`-only fields and nested objects,
 * built-in array checks like `.min()`/`.arrayUnique()` — gets its own real per-field/per-container
 * `ValidatorFn`/`AsyncValidatorFn`, exactly how Reactive Forms is designed to work, so Angular
 * recomputes its status fresh on every change to THAT node alone, independent of any sibling. A
 * schema made entirely of such provably-independent nodes gets NO group-level validator
 * whatsoever, eliminating the starvation risk entirely for the common case.
 *
 * Residual, documented limitation: a `.when()` field (or anything carrying `superRefine`) still
 * goes through the shared group validator, which is still subject to the Angular engine rule
 * above — so that specific field's async check (if it has one) can still be delayed/skipped while
 * a *different*, independent field is mid-invalid. Intrinsic to needing whole-object context in
 * the first place; there is no way to give such a field an isolated, self-healing validator
 * without risking an incorrect result (the exact class of bug `.when()`'s own fix closed).
 *
 * @example
 * interface LoginForm { email: string; password: string; }
 * const schema = vv.object({ email: vv.string().email(), password: vv.string().min(8) });
 * this.form = toFormGroup(this.fb, schema);
 */
export function toFormGroup<S extends Shape, T = ObjectSchema<S>['_output']>(
  fb: FormBuilder,
  schema: ObjectSchema<S>,
  options?: ToFormGroupOptions<T>,
): FormGroup {
  const initial = (options?.initial as Record<string, unknown>) ?? {};
  const parseOptions: ParseOptions = { criteriaMode: options?.criteriaMode, locale: options?.locale, ruleSets: options?.ruleSets };
  const controls = buildControls(fb, schema.shape, initial, parseOptions);

  const form = fb.group(controls) as FormGroup;

  const groupOwnedPaths = collectGroupOwnedPaths(schema, '');
  const needsGroupValidator = groupOwnedPaths.size > 0 || schema._checks.length > 0;
  if (needsGroupValidator) {
    if (schema._hasAsync) {
      form.setAsyncValidators([toAsyncGroupValidator(schema, parseOptions, groupOwnedPaths)]);
    } else {
      form.setValidators([toGroupValidator(schema, parseOptions, groupOwnedPaths)]);
    }
  }
  form.updateValueAndValidity();
  return form;
}
