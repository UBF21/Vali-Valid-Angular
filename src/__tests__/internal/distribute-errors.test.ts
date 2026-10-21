import '@angular/compiler';
import { describe, it, expect } from 'vitest';
import { FormBuilder, Validators } from '@angular/forms';
import { ValiValidError } from 'vali-valid';
import { distributeErrors } from '../../internal/distribute-errors';

const fb = new FormBuilder();

describe('distributeErrors', () => {
  it('returns null and sets no errors on success', () => {
    const form = fb.group({ email: [''] });
    const result = distributeErrors(form, { success: true, data: { email: 'x@x.com' } });
    expect(result).toBeNull();
    expect(form.get('email')!.errors).toBeNull();
  });

  it('sets a flat field error via setErrors', () => {
    const form = fb.group({ email: [''] });
    const error = new ValiValidError([{ path: ['email'], code: 'invalid_string', message: 'Invalid email' }]);
    distributeErrors(form, { success: false, error });
    expect(form.get('email')!.errors).toEqual({ valiValid: ['Invalid email'] });
  });

  it('converts a nested path to Angular dot syntax', () => {
    const form = fb.group({ address: fb.group({ zip: [''] }) });
    const error = new ValiValidError([{ path: ['address', 'zip'], code: 'too_small', message: 'Zip too short' }]);
    distributeErrors(form, { success: false, error });
    expect(form.get('address.zip')!.errors).toEqual({ valiValid: ['Zip too short'] });
  });

  it('converts a bracketed array-index path ([n]) to Angular dot-index syntax', () => {
    const form = fb.group({ tags: fb.array([fb.control(''), fb.control('')]) });
    const error = new ValiValidError([{ path: ['tags', 1], code: 'too_small', message: 'Tag too short' }]);
    distributeErrors(form, { success: false, error });
    expect(form.get('tags.1')!.errors).toEqual({ valiValid: ['Tag too short'] });
    expect(form.get('tags.0')!.errors).toBeNull();
  });

  it('returns root-level (path-less) errors instead of trying form.get("")', () => {
    const form = fb.group({ start: [''], end: [''] });
    const error = new ValiValidError([{ path: [], code: 'custom', message: 'end must be after start' }]);
    const result = distributeErrors(form, { success: false, error });
    expect(result).toEqual(['end must be after start']);
    expect(form.get('start')!.errors).toBeNull();
    expect(form.get('end')!.errors).toBeNull();
  });

  it('clears a stale valiValid error on a field that is now valid', () => {
    const form = fb.group({ email: [''] });
    const bad = new ValiValidError([{ path: ['email'], code: 'invalid_string', message: 'Invalid email' }]);
    distributeErrors(form, { success: false, error: bad });
    expect(form.get('email')!.errors).toEqual({ valiValid: ['Invalid email'] });

    distributeErrors(form, { success: true, data: { email: 'ok@ok.com' } });
    expect(form.get('email')!.errors).toBeNull();
  });

  it('preserves a non-valiValid error already on the control when clearing', () => {
    const form = fb.group({ email: ['', Validators.required] });
    form.get('email')!.setValue('');
    form.get('email')!.updateValueAndValidity();
    // Validators.required already set { required: true }
    const bad = new ValiValidError([{ path: ['email'], code: 'invalid_string', message: 'Invalid email' }]);
    distributeErrors(form, { success: false, error: bad });
    expect(form.get('email')!.errors).toEqual({ required: true, valiValid: ['Invalid email'] });

    // Now the vali-valid side clears, but `required` must survive
    distributeErrors(form, { success: true, data: { email: '' } });
    expect(form.get('email')!.errors).toEqual({ required: true });
  });

  it('multiple errors on the same field accumulate into one array', () => {
    const form = fb.group({ password: [''] });
    const error = new ValiValidError([
      { path: ['password'], code: 'too_small', message: 'Too short' },
      { path: ['password'], code: 'custom', message: 'Needs a number' },
    ]);
    distributeErrors(form, { success: false, error });
    expect(form.get('password')!.errors).toEqual({ valiValid: ['Too short', 'Needs a number'] });
  });
});
