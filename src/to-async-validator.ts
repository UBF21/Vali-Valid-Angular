import type { AbstractControl, ValidationErrors, AsyncValidatorFn } from '@angular/forms';
import type { Schema } from 'vali-valid';

/**
 * Converts a vali-valid `Schema` into an Angular `AsyncValidatorFn`. Use this when the schema
 * has async rules (`.refine(async fn)`, `vv.image()`'s dimension checks, etc.) — `toValidator()`
 * throws immediately if given a schema like this instead of running it incorrectly.
 *
 * @example
 * this.form = this.fb.group({
 *   username: ['',
 *     [],
 *     [withDebounce(toAsyncValidator(vv.string().min(3).refine(checkAvailable, 'Username taken')))]
 *   ],
 * });
 */
export function toAsyncValidator(schema: Schema<unknown, any>): AsyncValidatorFn {
  return async (control: AbstractControl): Promise<ValidationErrors | null> => {
    const result = await schema.safeParseAsync(control.value ?? '');
    if (result.success) return null;
    const flat = result.error.flatten();
    return { valiValid: flat[''] ?? Object.values(flat).flat() };
  };
}
