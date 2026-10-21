import '@angular/compiler';
import { describe, it, expect } from 'vitest';
import { FormBuilder } from '@angular/forms';
import { object, string } from 'vali-valid';
import { toGroupValidator, toAsyncGroupValidator } from '../to-group-validator';

const fb = new FormBuilder();

describe('toGroupValidator', () => {
  it('returns null and clears field errors when the whole object is valid', () => {
    const schema = object({ email: string().email() });
    const form = fb.group({ email: [''] }, { validators: [toGroupValidator(schema)] });
    form.get('email')!.setValue('user@example.com');
    expect(form.errors).toBeNull();
    expect(form.get('email')!.errors).toBeNull();
  });

  it('distributes a field error to its control and returns null for the group itself', () => {
    const schema = object({ email: string().email() });
    const form = fb.group({ email: [''] }, { validators: [toGroupValidator(schema)] });
    form.get('email')!.setValue('not-an-email');
    expect(form.get('email')!.errors).toEqual({ valiValid: expect.any(Array) });
    expect(form.errors).toBeNull();
  });

  it('resolves a sibling field dependency via .when()', () => {
    const schema = object({
      country: string(),
      state: string().when('country', { is: 'US', then: string().min(1, 'State is required for US') }),
    });
    const form = fb.group({ country: ['US'], state: [''] }, { validators: [toGroupValidator(schema)] });
    form.updateValueAndValidity();
    expect(form.get('state')!.errors).toEqual({ valiValid: ['State is required for US'] });

    form.get('country')!.setValue('CA');
    expect(form.get('state')!.errors).toBeNull();
  });

  it('a root-level .refine() error surfaces on form.errors, not on any control', () => {
    const schema = object({ start: string(), end: string() })
      .refine((v) => v.end > v.start, 'end must be after start');
    const form = fb.group({ start: ['b'], end: ['a'] }, { validators: [toGroupValidator(schema)] });
    form.updateValueAndValidity();
    expect(form.errors).toEqual({ valiValid: ['end must be after start'] });
    expect(form.get('start')!.errors).toBeNull();
    expect(form.get('end')!.errors).toBeNull();
  });

  it('throws a clear setup-time error when given an async-wide object schema', () => {
    const schema = object({ email: string().refine(async () => true) });
    expect(() => toGroupValidator(schema)).toThrow(/toAsyncGroupValidator/);
  });
});

describe('toAsyncGroupValidator', () => {
  it('resolves cross-field async refine and distributes the result', async () => {
    const schema = object({
      username: string().min(1),
    }).refine(async (v) => v.username !== 'admin', 'Username taken');
    const form = fb.group({ username: [''] }, { asyncValidators: [toAsyncGroupValidator(schema)] });
    form.get('username')!.setValue('admin');
    const result = await (toAsyncGroupValidator(schema)(form) as Promise<any>);
    expect(result).toEqual({ valiValid: ['Username taken'] });
  });
});
