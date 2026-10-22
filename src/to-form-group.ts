import type { AbstractControl, FormBuilder, FormGroup } from '@angular/forms';
import type { ArraySchema, ObjectSchema, ParseOptions, Schema } from 'vali-valid';
import type { Shape } from './internal/types';
import { toGroupValidator, toAsyncGroupValidator } from './to-group-validator';
import { toValidator } from './to-validator';
import { toAsyncValidator } from './to-async-validator';

export interface ToFormGroupOptions<T = any> {
  initial?: Partial<T>;
  criteriaMode?: ParseOptions['criteriaMode'];
  locale?: ParseOptions['locale'];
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

// `WhenSchema` is also type-only from `vali-valid` — same `instanceof` gap. Duck-type on the
// `fields`/`config.is`/`config.then` shape unique to `.when()` instances (confirmed via grep:
// no other schema class in the core declares a `fields` array property). A field built this way
// needs its SIBLINGS' values (`ctx.parent`, only populated during a whole-object parse) to
// resolve correctly — see "Hallazgo clave" below for why that rules out a per-field validator.
function isWhenSchema(schema: Schema<unknown, any>): boolean {
  const s = schema as unknown as { fields?: unknown; config?: { is?: unknown; then?: unknown } };
  return Array.isArray(s.fields) && !!s.config && typeof s.config === 'object' && 'is' in s.config && 'then' in s.config;
}

/**
 * Walks `schema.shape` (recursing into nested `vv.object()` fields only — see the array-item
 * caveat below) collecting the Angular dot-path of every field the GROUP-level validator must
 * own: `.when()` fields (can't be validated per-field, see `isWhenSchema`) and nested-object
 * fields that have their own `.refine()`/`.superRefine()` chained onto them (`_checks.length >
 * 0`, a real own-check beyond mere field composition). Every other leaf field gets its own
 * per-field validator instead (see `buildControl`) and must be LEFT ALONE by the group
 * validator's `distributeErrors()` call — this is the allowlist that enforces that split.
 *
 * Does not recurse into `vv.array()` items: a `.when()`/own-refine inside a dynamically-sized
 * array's element schema can't be given a static Angular path ahead of time. Known, documented
 * limitation (see README) — those specific fields fall back to the pre-existing, less precise
 * behavior rather than a path-based allowlist.
 */
function collectGroupOwnedPaths(schema: ObjectSchema<Shape>, basePath: string): Set<string> {
  const paths = new Set<string>();
  for (const [field, fieldSchema] of Object.entries(schema.shape)) {
    const path = basePath ? `${basePath}.${field}` : field;
    if (isWhenSchema(fieldSchema)) {
      paths.add(path);
      continue;
    }
    if (isObjectSchema(fieldSchema)) {
      if (fieldSchema._checks.length > 0) paths.add(path);
      for (const nested of collectGroupOwnedPaths(fieldSchema, path)) paths.add(nested);
    }
  }
  return paths;
}

/** Builds one control per field of `schema.shape`, recursing into nested object/array fields.
 * Every leaf field gets its own per-field validator UNLESS it's a `.when()` field (see
 * `isWhenSchema`) — those are owned exclusively by the group-level validator instead. */
function buildControls(fb: FormBuilder, shape: Shape, initial: Record<string, unknown>): Record<string, AbstractControl> {
  const controls: Record<string, AbstractControl> = {};
  for (const [field, fieldSchema] of Object.entries(shape)) {
    const fieldInitial = field in initial ? initial[field] : readDefault(fieldSchema);
    controls[field] = buildControl(fb, fieldSchema, fieldInitial);
  }
  return controls;
}

function buildControl(fb: FormBuilder, fieldSchema: Schema<unknown, any>, initial: unknown): AbstractControl {
  if (isObjectSchema(fieldSchema)) {
    return fb.group(buildControls(fb, fieldSchema.shape, (initial as Record<string, unknown>) ?? {}));
  }
  if (isArraySchema(fieldSchema)) {
    // The public `ArraySchema<T>` TYPE (unlike the runtime instance) never declares `.item` —
    // same `instanceof`-vs-type-only gap as above, worked around the same way.
    const itemSchema = (fieldSchema as unknown as { item: Schema<unknown, any> }).item;
    const items = Array.isArray(initial) ? initial : [];
    return fb.array(items.map((item) => buildControl(fb, itemSchema, item)));
  }
  if (isWhenSchema(fieldSchema)) {
    // No per-field validator — `ctx.parent` (the sibling values `.when()` reads) only exists
    // during a whole-object parse, so this field's own-isolated validation would be wrong, not
    // just redundant. The group validator (see `toFormGroup`) owns this field exclusively.
    return fb.control(initial ?? null);
  }
  return fb.control(
    initial ?? null,
    fieldSchema._hasAsync ? { asyncValidators: [toAsyncValidator(fieldSchema)] } : { validators: [toValidator(fieldSchema)] },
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
 * Fix: every leaf field that does NOT use `.when()` on itself now gets its OWN per-field
 * `ValidatorFn`/`AsyncValidatorFn` (`toValidator`/`toAsyncValidator`) — exactly how Reactive Forms
 * is designed to work, so each field's status is freshly recomputed by Angular on every keystroke
 * to THAT field alone, independent of any sibling's status. The group-level validator still
 * exists, but now ONLY for what genuinely needs whole-object context: `.when()` fields and nested
 * objects with their own `.refine()`/`.superRefine()` (see `collectGroupOwnedPaths`) — and it's
 * only attached at all if the schema actually has one of those; a schema of purely independent
 * fields gets no group validator whatsoever, eliminating the starvation risk entirely for the
 * common case. `.when()` fields themselves keep the narrower, pre-existing limitation (documented
 * in the README): they can still be starved by an invalid sibling, same as before — a `.when()`
 * field intrinsically needs the whole-object context Angular's own engine gates on, so this
 * residual limitation cannot be fully eliminated for them specifically.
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
  const controls = buildControls(fb, schema.shape, initial);
  const parseOptions: ParseOptions = { criteriaMode: options?.criteriaMode, locale: options?.locale };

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
