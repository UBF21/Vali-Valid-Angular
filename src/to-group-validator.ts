import type { AbstractControl, AsyncValidatorFn, FormGroup, ValidationErrors, ValidatorFn } from '@angular/forms';
import type { ObjectSchema, ParseOptions } from 'vali-valid';
import type { Shape } from './internal/types';
import { distributeErrors } from './internal/distribute-errors';

/**
 * Converts a vali-valid `vv.object({...})` into an Angular group-level `ValidatorFn`. Runs the
 * whole object through `safeParse()` (with full sibling context, so `.when()` resolves
 * correctly) and distributes each field's errors onto its own control via `setErrors()`.
 * Root-level `.refine()` errors (no field path) become the `FormGroup`'s own error instead.
 * Throws immediately if `schema` has async rules anywhere — use `toAsyncGroupValidator()`.
 */
export function toGroupValidator<S extends Shape>(
  schema: ObjectSchema<S>,
  options?: ParseOptions,
  onlyPaths?: ReadonlySet<string>,
): ValidatorFn {
  if (schema._hasAsync) {
    throw new Error('[vali-valid-angular] This object schema has async rules — use toAsyncGroupValidator() instead.');
  }
  return (control: AbstractControl): ValidationErrors | null => {
    const form = control as FormGroup;
    const result = schema.safeParse(form.getRawValue(), options);
    const rootErrors = distributeErrors(form, result, onlyPaths);
    return rootErrors ? { valiValid: rootErrors } : null;
  };
}

/** Async counterpart to `toGroupValidator()` — same distribution logic, via `safeParseAsync()`. */
export function toAsyncGroupValidator<S extends Shape>(
  schema: ObjectSchema<S>,
  options?: ParseOptions,
  onlyPaths?: ReadonlySet<string>,
): AsyncValidatorFn {
  return async (control: AbstractControl): Promise<ValidationErrors | null> => {
    const form = control as FormGroup;
    const result = await schema.safeParseAsync(form.getRawValue(), options);
    const rootErrors = distributeErrors(form, result, onlyPaths);
    return rootErrors ? { valiValid: rootErrors } : null;
  };
}
