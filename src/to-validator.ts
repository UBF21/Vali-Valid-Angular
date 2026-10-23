import type { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import type { ParseOptions, Schema } from 'vali-valid';

/**
 * Converts a vali-valid `Schema` into an Angular sync `ValidatorFn`.
 * Throws immediately (not inside the returned function) if `schema` has async rules — use
 * `toAsyncValidator()` instead, so the caller finds out at form-construction time, not buried
 * inside Angular's change-detection cycle.
 *
 * `options` (e.g. `ruleSets`) is passed straight through to `schema.safeParse()` — `toFormGroup()`
 * forwards its own `options` here for every field it builds (found missing via adversarial
 * stress testing: `ruleSets` used to silently have no effect on any field/container-owned check,
 * only on checks owned by the group validator).
 *
 * @example
 * this.form = this.fb.group({
 *   email: ['', toValidator(vv.string().required().email())],
 * });
 */
export function toValidator(schema: Schema<unknown, any>, options?: ParseOptions): ValidatorFn {
  if (schema._hasAsync) {
    throw new Error('[vali-valid-angular] This schema has async rules — use toAsyncValidator() instead.');
  }
  return (control: AbstractControl): ValidationErrors | null => {
    const result = schema.safeParse(control.value, options);
    if (result.success) return null;
    const flat = result.error.flatten();
    return { valiValid: flat[''] ?? Object.values(flat).flat() };
  };
}
