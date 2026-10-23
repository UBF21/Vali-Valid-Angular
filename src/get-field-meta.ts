import type { ObjectSchema } from 'vali-valid';
import type { Shape } from './internal/types';

/**
 * Reads back whatever was passed to `field`'s `.meta({...})` call on `schema` (e.g.
 * `.meta({ label: 'Email', widget: 'email' })` → `{ label: 'Email', widget: 'email' }`), so a
 * template can auto-render a label/placeholder/widget without reaching into `schema.shape`'s
 * internal `_metaInfo` directly. Mirrors `vali-valid/form`'s `FormController.fieldMeta()` for
 * this adapter, which has no `FormController` instance of its own (Angular's Reactive Forms is
 * the state layer here, not `FormController`).
 *
 * @example
 * const schema = vv.object({ email: vv.string().email().meta({ label: 'Email' }) });
 * getFieldMeta(schema, 'email'); // { label: 'Email' }
 */
export function getFieldMeta<S extends Shape>(schema: ObjectSchema<S>, field: keyof S): Record<string, unknown> | undefined {
  const fieldSchema = schema.shape[field] as unknown as { _metaInfo?: { data?: Record<string, unknown> } };
  return fieldSchema._metaInfo?.data;
}
