import type { AbstractControl, ValidationErrors, AsyncValidatorFn } from '@angular/forms';
import type { ParseOptions, Schema } from 'vali-valid';

/**
 * Converts a vali-valid `Schema` into an Angular `AsyncValidatorFn`. Use this when the schema
 * has async rules (`.refine(async fn)`, `vv.image()`'s dimension checks, etc.) — `toValidator()`
 * throws immediately if given a schema like this instead of running it incorrectly.
 *
 * `options` (e.g. `ruleSets`) is forwarded to `schema.safeParseAsync()` — see `toValidator()`'s
 * doc comment for why this parameter exists.
 *
 * @example
 * this.form = this.fb.group({
 *   username: ['',
 *     [],
 *     [withDebounce(toAsyncValidator(vv.string().min(3).refine(checkAvailable, 'Username taken')))]
 *   ],
 * });
 */
export function toAsyncValidator(schema: Schema<unknown, any>, options?: ParseOptions): AsyncValidatorFn {
  return async (control: AbstractControl): Promise<ValidationErrors | null> => {
    const result = await schema.safeParseAsync(control.value, options);
    if (result.success) return null;
    const flat = result.error.flatten();
    return { valiValid: flat[''] ?? Object.values(flat).flat() };
  };
}
