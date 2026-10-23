import type { Issue, ObjectSchema, ParseOptions } from 'vali-valid';
import type { Shape } from './internal/types';

/**
 * Re-parses `{ ...allData, [field]: value }` against `schema` (same whole-object re-parse
 * `FormController.validateField()`/`validateFieldWithWarnings()` uses, needed because
 * `.when()`-dependent fields require sibling values to evaluate correctly) and returns only
 * `field`'s non-blocking (`'warning'`/`'info'`-severity) messages — never its blocking errors.
 * Mirrors `vali-valid/form`'s `FormController.validateFieldWithWarnings().warnings` for this
 * adapter, which has no `FormController` instance of its own.
 *
 * A warning rides along on BOTH a successful parse (`result.warnings`) and a failed one
 * (`result.error.warnings`) — Severity's non-blocking issues aren't tied to the overall
 * success/failure of the parse, so both are checked here (see `vali-valid`'s
 * `core/severity.test.ts`).
 *
 * @returns `[]` (never `null`) when the field has no warnings, so callers can unconditionally
 * render it.
 *
 * @example
 * const schema = vv.object({
 *   password: vv.string().refine((v) => /[A-Z]/.test(v), 'Weak (no uppercase)', { severity: 'warning' }),
 * });
 * getFieldWarnings(schema, 'password', 'lowercaseonly', { password: 'lowercaseonly' }); // ['Weak (no uppercase)']
 */
export function getFieldWarnings<S extends Shape>(
  schema: ObjectSchema<S>,
  field: keyof S,
  value: unknown,
  allData: Record<string, unknown>,
  options?: ParseOptions,
): string[] {
  const result = schema.safeParse({ ...allData, [field]: value }, options);
  const key = String(field);
  const warnings = result.success ? result.warnings ?? [] : result.error.warnings;
  return (warnings as Issue[]).filter((i) => i.path[0] === key).map((i) => i.message);
}

/** Async counterpart of `getFieldWarnings()` for schemas with async rules. */
export async function getFieldWarningsAsync<S extends Shape>(
  schema: ObjectSchema<S>,
  field: keyof S,
  value: unknown,
  allData: Record<string, unknown>,
  options?: ParseOptions,
): Promise<string[]> {
  const result = await schema.safeParseAsync({ ...allData, [field]: value }, options);
  const key = String(field);
  const warnings = result.success ? result.warnings ?? [] : result.error.warnings;
  return (warnings as Issue[]).filter((i) => i.path[0] === key).map((i) => i.message);
}
