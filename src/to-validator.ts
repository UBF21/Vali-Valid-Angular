import type { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import type { Schema } from 'vali-valid';

/**
 * Converts a vali-valid `Schema` into an Angular sync `ValidatorFn`.
 * Throws immediately (not inside the returned function) if `schema` has async rules — use
 * `toAsyncValidator()` instead, so the caller finds out at form-construction time, not buried
 * inside Angular's change-detection cycle.
 *
 * @example
 * this.form = this.fb.group({
 *   email: ['', toValidator(vv.string().required().email())],
 * });
 */
export function toValidator(schema: Schema<unknown, any>): ValidatorFn {
  if (schema._hasAsync) {
    throw new Error('[vali-valid-angular] This schema has async rules — use toAsyncValidator() instead.');
  }
  return (control: AbstractControl): ValidationErrors | null => {
    const result = schema.safeParse(control.value ?? '');
    if (result.success) return null;
    return { valiValid: result.error.flatten()[''] ?? Object.values(result.error.flatten()).flat() };
  };
}
