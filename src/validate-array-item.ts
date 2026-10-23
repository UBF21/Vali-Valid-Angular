import type { ObjectSchema, ParseOptions, SafeParseResult } from 'vali-valid';
import type { Shape } from './internal/types';

// Same `.arrayMinLength` duck-type `to-form-group.ts`'s `isArraySchema` uses — `ArraySchema` is
// type-only from `vali-valid`, no runtime class to `instanceof`-check, and `.item` alone would
// misdetect a `vv.set()` field (it also has a `.item` property).
function itemSchemaOf<S extends Shape>(schema: ObjectSchema<S>, field: keyof S) {
  const fieldSchema = schema.shape[field] as unknown as { arrayMinLength?: unknown; item?: { safeParse?: unknown; safeParseAsync?: unknown } };
  if (typeof fieldSchema.arrayMinLength !== 'function' || !fieldSchema.item) {
    throw new Error(`[vali-valid-angular] Field "${String(field)}" is not a vv.array() field — validateArrayItem() needs an array schema.`);
  }
  return fieldSchema.item as { safeParse: Function; safeParseAsync: Function };
}

/**
 * Validates one array element against `field`'s item schema in isolation — e.g. live feedback on
 * an "add tag" input before it's pushed into the `FormArray` — without re-running the whole
 * array's own checks (`.min()`/`.max()`/`.arrayUnique()`/etc.), which only make sense once the
 * item is actually in the array. Throws if `field` isn't a `vv.array()` field. Mirrors
 * `vali-valid/form`'s `FormController.validateArrayItem()` for this adapter, which builds
 * `FormArray`s directly rather than through a `FormController`.
 */
export function validateArrayItem<S extends Shape>(
  schema: ObjectSchema<S>,
  field: keyof S,
  value: unknown,
  options?: ParseOptions,
): string[] | null {
  const result = itemSchemaOf(schema, field).safeParse(value, options) as SafeParseResult<unknown>;
  return result.success ? null : result.error.issues.map((i) => i.message);
}

/** Async counterpart of `validateArrayItem()` for an item schema with async rules. */
export async function validateArrayItemAsync<S extends Shape>(
  schema: ObjectSchema<S>,
  field: keyof S,
  value: unknown,
  options?: ParseOptions,
): Promise<string[] | null> {
  const result = (await itemSchemaOf(schema, field).safeParseAsync(value, options)) as SafeParseResult<unknown>;
  return result.success ? null : result.error.issues.map((i) => i.message);
}
