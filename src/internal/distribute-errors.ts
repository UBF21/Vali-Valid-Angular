import type { AbstractControl, FormArray, FormGroup } from '@angular/forms';
import type { SafeParseResult, ValiValidError } from 'vali-valid';

/** `ValiValidError.flatten()` uses `[n]` for array indices (e.g. `'tags[0].name'`); Angular's
 * `AbstractControl.get()` path syntax wants a dot before a numeric segment (`'tags.0.name'`). */
function toAngularPath(flattenKey: string): string {
  return flattenKey.replace(/\[(\d+)\]/g, '.$1');
}

/** Sets or clears the `valiValid` key on a control's `errors`, never touching any other key a
 * different validator (e.g. Angular's own `Validators.required`) may have already set there. */
function patchValiValidKey(control: AbstractControl, messages: string[] | undefined): void {
  const current = control.errors;
  if (messages === undefined) {
    if (!current || !('valiValid' in current)) return;
    const { valiValid: _drop, ...rest } = current;
    control.setErrors(Object.keys(rest).length > 0 ? rest : null);
    return;
  }
  control.setErrors({ ...current, valiValid: messages });
}

/** Recursively visits every leaf/branch control under `root` (including `root` itself) so the
 * caller can clear stale `valiValid` errors on controls that are no longer in the new error set. */
function walkControls(root: AbstractControl, visit: (control: AbstractControl, path: string) => void, path = ''): void {
  visit(root, path);
  const children = (root as FormGroup | FormArray).controls;
  if (!children) return;
  if (Array.isArray(children)) {
    children.forEach((child, i) => walkControls(child, visit, path ? `${path}.${i}` : String(i)));
  } else {
    Object.entries(children).forEach(([key, child]) => walkControls(child, visit, path ? `${path}.${key}` : key));
  }
}

/** Runs the full-form `SafeParseResult` against `form`'s control tree: sets/clears the
 * `valiValid` key on each affected control, and returns any root-level (no-path) messages for
 * the caller to expose as the `FormGroup`'s own error — never attempts `form.get('')`.
 *
 * `onlyPaths`, when provided, restricts which controls this call is allowed to touch (by their
 * Angular dot-path) — every other control is left exactly as-is. `toFormGroup()` uses this so the
 * group validator never overwrites a field that already has its own per-field validator (see
 * `to-form-group.ts`'s "Hallazgo clave" — two validators racing to write the same control is
 * exactly the bug class this restricts). Callers that don't pass it (every standalone use of
 * `toGroupValidator`/`toAsyncGroupValidator`) keep the original full-distribution behavior. */
export function distributeErrors<T>(
  form: FormGroup,
  result: SafeParseResult<T>,
  onlyPaths?: ReadonlySet<string>,
): string[] | null {
  const byPath: Record<string, string[]> = result.success ? {} : (result.error as ValiValidError).flatten();

  walkControls(form, (control, path) => {
    if (path === '') return; // the root form itself is handled via the return value, not setErrors
    if (onlyPaths && !onlyPaths.has(path)) return;
    const key = Object.keys(byPath).find((k) => k !== '' && toAngularPath(k) === path);
    patchValiValidKey(control, key ? byPath[key] : undefined);
  });

  return byPath[''] ?? null;
}
