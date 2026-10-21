import '@angular/compiler';
import { describe, it, expect } from 'vitest';
import { FormBuilder, FormArray, FormGroup } from '@angular/forms';
import { object, string, number, boolean, array, setSchema } from 'vali-valid';
import { toFormGroup } from '../to-form-group';

const fb = new FormBuilder();

describe('toFormGroup', () => {
  it('creates one FormControl per field with no per-field validators attached', () => {
    const schema = object({ email: string().email(), age: number() });
    const form = toFormGroup(fb, schema);
    expect(Object.keys(form.controls)).toEqual(['email', 'age']);
    expect(form.get('email')!.validator).toBeNull();
    expect(form.get('age')!.validator).toBeNull();
  });

  it('attaches exactly one group-level sync validator for a sync schema', () => {
    const schema = object({ email: string().email() });
    const form = toFormGroup(fb, schema);
    expect(form.validator).toBeTypeOf('function');
    expect(form.asyncValidator).toBeNull();
  });

  it('attaches exactly one group-level async validator when any field is async', () => {
    const schema = object({ username: string().refine(async () => true) });
    const form = toFormGroup(fb, schema);
    expect(form.asyncValidator).toBeTypeOf('function');
    expect(form.validator).toBeNull();
  });

  it('seeds initial values from options.initial', () => {
    const schema = object({ name: string() });
    const form = toFormGroup(fb, schema, { initial: { name: 'John' } });
    expect(form.get('name')!.value).toBe('John');
  });

  it('seeds a field default from its schema .default() when no explicit initial is given', () => {
    const schema = object({ role: string().default('guest') });
    const form = toFormGroup(fb, schema);
    expect(form.get('role')!.value).toBe('guest');
  });

  it('explicit options.initial wins over a schema .default()', () => {
    const schema = object({ role: string().default('guest') });
    const form = toFormGroup(fb, schema, { initial: { role: 'admin' } });
    expect(form.get('role')!.value).toBe('admin');
  });

  it('builds a nested FormGroup for a nested vv.object() field', () => {
    const schema = object({ address: object({ zip: string() }) });
    const form = toFormGroup(fb, schema);
    expect(form.get('address')).toBeInstanceOf(FormGroup);
    expect(form.get('address.zip')).toBeDefined();
  });

  it('builds a FormArray of FormGroups for vv.array(vv.object())', () => {
    const schema = object({ contacts: array(object({ name: string() })) });
    const form = toFormGroup(fb, schema, { initial: { contacts: [{ name: 'A' }, { name: 'B' }] } });
    const arr = form.get('contacts') as FormArray;
    expect(arr).toBeInstanceOf(FormArray);
    expect(arr.length).toBe(2);
    expect(arr.at(0)).toBeInstanceOf(FormGroup);
    expect(arr.get('0.name')!.value).toBe('A');
  });

  it('builds a FormArray of FormControls for vv.array(primitive)', () => {
    const schema = object({ tags: array(string()) });
    const form = toFormGroup(fb, schema, { initial: { tags: ['a', 'b'] } });
    const arr = form.get('tags') as FormArray;
    expect(arr.length).toBe(2);
    expect(arr.at(0).value).toBe('a');
  });

  it('does not misdetect a vv.setSchema() field as an array (regression: SetSchema also has .item)', () => {
    const schema = object({ tags: setSchema(string()) });
    const tagSet = new Set(['x', 'y']);
    const form = toFormGroup(fb, schema, { initial: { tags: tagSet } });
    const control = form.get('tags')!;
    expect(control).not.toBeInstanceOf(FormArray);
    expect(control.value).toBe(tagSet);
  });

  it('validates end-to-end through the group validator after construction', () => {
    const schema = object({ email: string().email() });
    const form = toFormGroup(fb, schema);
    form.get('email')!.setValue('not-an-email');
    expect(form.get('email')!.errors).toEqual({ valiValid: expect.any(Array) });
    form.get('email')!.setValue('user@example.com');
    expect(form.get('email')!.errors).toBeNull();
  });

  it('a defaultless vv.boolean() field seeds null, not an empty string (regression)', () => {
    const schema = object({ active: boolean() });
    const form = toFormGroup(fb, schema);
    expect(form.get('active')!.value).toBe(null);
  });

  it('a defaultless bare .nullable() field seeds null, not an empty string (regression)', () => {
    const schema = object({ nickname: string().nullable() });
    const form = toFormGroup(fb, schema);
    expect(form.get('nickname')!.value).toBe(null);
  });

  it('a sync .refine() callback that throws propagates the error instead of being swallowed as "no default" (regression)', () => {
    const schema = object({
      weird: string().default('x').refine(() => { throw new Error('boom'); }, 'never shown'),
    });
    expect(() => toFormGroup(fb, schema)).toThrow('boom');
  });

  it('cross-field .when() resolves correctly end-to-end', () => {
    const schema = object({
      country: string(),
      state: string().when('country', { is: 'US', then: string().min(1, 'State required') }),
    });
    const form = toFormGroup(fb, schema, { initial: { country: 'US', state: '' } });
    form.updateValueAndValidity();
    expect(form.get('state')!.errors).toEqual({ valiValid: ['State required'] });
  });
});
