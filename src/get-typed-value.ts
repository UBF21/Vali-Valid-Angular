import type { FormGroup } from '@angular/forms';
import type { ObjectSchema, SafeParseResult } from 'vali-valid';
import type { Shape } from './internal/types';

/**
 * Re-validates the form's current value against `schema` at submit time and returns the typed,
 * validated result — never the raw `form.value`. Uses `getRawValue()` so disabled controls are
 * included. Any `.default()`/coercion the schema applies is reflected in `.data` on success.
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
): SafeParseResult<T> {
  // ponytail: Angular's FormControl normalizes an `undefined` initial/raw value to `null`
  // (confirmed via getRawValue()), but vali-valid's `.default()` only substitutes on
  // `undefined` (see modifiers/default.ts). Without this, every empty Angular control would
  // skip its schema default and fail validation on `null` instead. Shallow top-level
  // null->undefined mapping is enough since `Shape` is a flat field record; revisit if nested
  // FormGroup values need the same treatment.
  const raw = form.getRawValue();
  const normalized = Object.fromEntries(
    Object.entries(raw).map(([key, value]) => [key, value === null ? undefined : value]),
  );
  return schema.safeParse(normalized) as SafeParseResult<T>;
}
