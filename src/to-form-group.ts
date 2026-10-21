import type { AbstractControl, FormBuilder, FormGroup } from '@angular/forms';
import type { ArraySchema, ObjectSchema, ParseOptions, Schema } from 'vali-valid';
import type { Shape } from './internal/types';
import { toGroupValidator, toAsyncGroupValidator } from './to-group-validator';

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
  try {
    const result = fieldSchema.safeParse(undefined);
    return result.success ? result.data : undefined;
  } catch {
    return undefined;
  }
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

/** Builds one control per field of `schema.shape`, recursing into nested object/array fields.
 * Never attaches a per-field validator — see Global Constraints / spec section 2. */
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
  return fb.control(initial ?? '');
}

/**
 * Builds a typed Angular `FormGroup` from a single `vv.object({...})`. Recurses into nested
 * `vv.object()`/`vv.array()` fields to build nested `FormGroup`/`FormArray`. Attaches exactly
 * ONE validator at the group level (never per-field — see this file's module doc / the spec).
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
  if (schema._hasAsync) {
    form.setAsyncValidators([toAsyncGroupValidator(schema, parseOptions)]);
  } else {
    form.setValidators([toGroupValidator(schema, parseOptions)]);
  }
  form.updateValueAndValidity();
  return form;
}
