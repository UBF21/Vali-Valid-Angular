import type { FormGroup } from '@angular/forms';
import type { ObjectSchema, ParseOptions, SafeParseResult } from 'vali-valid';
import type { Shape } from './internal/types';

/**
 * Re-validates the form's current value against `schema` at submit time and returns the typed,
 * validated result — never the raw `form.value`. Uses `getRawValue()` so disabled controls are
 * included. Any `.default()`/coercion the schema applies is reflected in `.data` on success.
 *
 * Pass the SAME `options` (e.g. `ruleSets`) given to `toFormGroup()` for this form — otherwise
 * this re-validates with every check unconditionally, which can resurface a check a multi-step
 * wizard intentionally excluded from its inline validation (found via adversarial stress testing).
 *
 * @example
 * onSubmit(): void {
 *   const result = getTypedValue(this.form, this.schema);
 *   if (result.success) this.api.save(result.data); // fully typed, already validated
 * }
 */
export function getTypedValue<S extends Shape, T = ObjectSchema<S>['_output']>(
  form: FormGroup,
  schema: ObjectSchema<S>,
  options?: ParseOptions,
): SafeParseResult<T> {
  // Same upfront guard as toValidator()/toGroupValidator() — `schema.safeParse()` throws a raw,
  // non-adapter-branded error for an async-wide schema (e.g. a `vv.image().minDimensions()`
  // field). Fail clearly at the call site instead of leaking that internal error message.
  if (schema._hasAsync) {
    throw new Error(
      '[vali-valid-angular] This schema has async rules — getTypedValue() is sync-only; call schema.safeParseAsync(form.getRawValue()) directly instead.',
    );
  }
  // ponytail: Angular's FormControl normalizes an `undefined` initial/raw value to `null`
  // (confirmed via getRawValue()), but vali-valid's `.default()` only substitutes on
  // `undefined` (see modifiers/default.ts). Without this, a default-bearing field with a
  // `null` raw value would fail validation instead of getting its default. Only normalize
  // fields whose own schema accepts `undefined` (same probe Task 5 used for `.default()`
  // detection: `fieldSchema.safeParse(undefined).success`) — a bare `.nullable()` field
  // (no default/optional) must keep its literal `null`, which its own `_parse` already
  // handles correctly. Shallow top-level mapping is enough since `Shape` is a flat field
  // record; revisit if nested FormGroup values need the same treatment.
  const raw = form.getRawValue();
  const normalized = { ...raw };
  for (const [field, fieldSchema] of Object.entries(schema.shape)) {
    if (normalized[field] === null && fieldSchema.safeParse(undefined).success) {
      normalized[field] = undefined;
    }
  }
  return schema.safeParse(normalized, options) as SafeParseResult<T>;
}
