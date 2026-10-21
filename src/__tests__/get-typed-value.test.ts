import '@angular/compiler';
import { describe, it, expect } from 'vitest';
import { FormBuilder } from '@angular/forms';
import { object, string, number } from 'vali-valid';
import { getTypedValue } from '../get-typed-value';

const fb = new FormBuilder();

describe('getTypedValue', () => {
  it('returns success with typed data when the form value is valid', () => {
    const schema = object({ email: string().email(), age: number() });
    const form = fb.group({ email: ['user@example.com'], age: [30] });
    const result = getTypedValue(form, schema);
    expect(result).toEqual({ success: true, data: { email: 'user@example.com', age: 30 } });
  });

  it('returns failure with a ValiValidError when the form value is invalid', () => {
    const schema = object({ email: string().email() });
    const form = fb.group({ email: ['not-an-email'] });
    const result = getTypedValue(form, schema);
    expect(result.success).toBe(false);
  });

  it('applies the schema coercion/default — getTypedValue never returns the raw form value verbatim if the schema transforms it', () => {
    const schema = object({ role: string().default('guest') });
    const form = fb.group({ role: [undefined as any] });
    const result = getTypedValue(form, schema);
    expect(result).toEqual({ success: true, data: { role: 'guest' } });
  });

  it('uses getRawValue() so disabled controls are included', () => {
    const schema = object({ email: string().email() });
    const form = fb.group({ email: ['user@example.com'] });
    form.get('email')!.disable();
    const result = getTypedValue(form, schema);
    expect(result).toEqual({ success: true, data: { email: 'user@example.com' } });
  });

  it('keeps a literal null for a .nullable() field without a default — a cleared control legitimately holds null', () => {
    const schema = object({ nickname: string().nullable() });
    const form = fb.group({ nickname: [null] });
    const result = getTypedValue(form, schema);
    expect(result).toEqual({ success: true, data: { nickname: null } });
  });
});
