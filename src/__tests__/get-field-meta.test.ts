import '@angular/compiler';
import { describe, it, expect } from 'vitest';
import { object, string, number } from 'vali-valid';
import { getFieldMeta } from '../get-field-meta';

describe('getFieldMeta', () => {
  it('returns whatever was passed to .meta() on that field', () => {
    const schema = object({
      email: string().meta({ label: 'Email', widget: 'email' }),
      age: number(),
    });
    expect(getFieldMeta(schema, 'email')).toEqual({ label: 'Email', widget: 'email' });
  });

  it('returns undefined for a field that never called .meta()', () => {
    const schema = object({ age: number() });
    expect(getFieldMeta(schema, 'age')).toBeUndefined();
  });
});
