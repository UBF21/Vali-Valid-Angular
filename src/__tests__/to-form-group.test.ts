import '@angular/compiler';
import { describe, it, expect } from 'vitest';
import { FormBuilder, FormArray, FormGroup } from '@angular/forms';
import { object, string, number, boolean, array, setSchema } from 'vali-valid';
import { toFormGroup } from '../to-form-group';

const fb = new FormBuilder();

describe('toFormGroup', () => {
  it('creates one FormControl per field, each with its own per-field validator (independent fields, no .when())', () => {
    const schema = object({ email: string().email(), age: number() });
    const form = toFormGroup(fb, schema);
    expect(Object.keys(form.controls)).toEqual(['email', 'age']);
    expect(form.get('email')!.validator).toBeTypeOf('function');
    expect(form.get('age')!.validator).toBeTypeOf('function');
  });

  it('attaches no group-level validator at all when the schema has no .when()/own-refine (pure independent fields)', () => {
    const schema = object({ email: string().email(), age: number() });
    const form = toFormGroup(fb, schema);
    expect(form.validator).toBeNull();
    expect(form.asyncValidator).toBeNull();
  });

  it('attaches an async per-field validator (not a group validator) for an independent async field', () => {
    const schema = object({ username: string().refine(async () => true) });
    const form = toFormGroup(fb, schema);
    expect(form.get('username')!.asyncValidator).toBeTypeOf('function');
    expect(form.get('username')!.validator).toBeNull();
    expect(form.validator).toBeNull();
    expect(form.asyncValidator).toBeNull();
  });

  it('attaches a group-level sync validator only for the .when() field\'s own path when a .when() field exists', () => {
    const schema = object({
      country: string(),
      state: string().when('country', { is: 'US', then: string().min(1, 'State required') }),
    });
    const form = toFormGroup(fb, schema);
    expect(form.validator).toBeTypeOf('function');
    expect(form.asyncValidator).toBeNull();
    // `country` is a plain independent field — it gets its own per-field validator, same as always.
    expect(form.get('country')!.validator).toBeTypeOf('function');
    // `state` is the .when() field — no per-field validator, owned exclusively by the group.
    expect(form.get('state')!.validator).toBeNull();
  });

  it('attaches a group-level ASYNC validator when a .when() field exists in a schema with any async rule', () => {
    const schema = object({
      country: string(),
      state: string().when('country', { is: 'US', then: string().min(1, 'State required') }),
      username: string().refine(async () => true),
    });
    const form = toFormGroup(fb, schema);
    expect(form.asyncValidator).toBeTypeOf('function');
    expect(form.validator).toBeNull();
    // the independent async field still gets its OWN per-field async validator too.
    expect(form.get('username')!.asyncValidator).toBeTypeOf('function');
  });

  it('regression: an independent async field validates correctly even while a sibling required field is empty/invalid (the real starvation bug found in a live Angular app)', async () => {
    const schema = object({
      email: string().min(1), // required, empty at start — deliberately left invalid
      username: string().refine(async (v) => v !== 'admin', 'Username taken'),
    });
    const form = toFormGroup(fb, schema, { initial: { email: '', username: '' } });
    expect(form.get('email')!.valid).toBe(false); // sibling is invalid, as in the real repro

    form.get('username')!.setValue('admin');
    await new Promise((r) => setTimeout(r, 0)); // let the async per-field validator resolve
    expect(form.get('username')!.errors).toEqual({ valiValid: ['Username taken'] });

    form.get('username')!.setValue('someoneelse');
    await new Promise((r) => setTimeout(r, 0));
    expect(form.get('username')!.errors).toBeNull();
  });

  it('toFormGroup({ ruleSets }) restricts which tagged checks the group validator runs', () => {
    const schema = object({ a: string() }).refine(() => false, 'step1 check failed', { ruleSet: 'step1' });
    const initial = { initial: { a: 'x' } }; // valid independent of the root check, so only the root check drives validity

    const formDefault = toFormGroup(fb, schema, initial); // ruleSets omitted -> tagged check still runs
    expect(formDefault.valid).toBe(false);

    const formExcluded = toFormGroup(fb, schema, { ...initial, ruleSets: ['other'] }); // step1 not requested -> excluded
    expect(formExcluded.valid).toBe(true);

    const formIncluded = toFormGroup(fb, schema, { ...initial, ruleSets: ['step1'] }); // step1 requested -> runs
    expect(formIncluded.valid).toBe(false);
  });

  it('toFormGroup({ ruleSets }) also restricts a plain FIELD-level tagged .refine() check, not just group-owned ones (regression, v2.4.1)', () => {
    const schema = object({ promoCode: string().refine((v) => v === 'VALID', 'Invalid promo code', { ruleSet: 'step1' }) });
    const initial = { initial: { promoCode: 'BADCODE' } };

    const formExcluded = toFormGroup(fb, schema, { ...initial, ruleSets: ['step2'] }); // step1 not requested -> excluded
    expect(formExcluded.get('promoCode')!.valid).toBe(true);

    const formIncluded = toFormGroup(fb, schema, { ...initial, ruleSets: ['step1'] }); // step1 requested -> runs
    expect(formIncluded.get('promoCode')!.valid).toBe(false);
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

  it('a nested object with ONLY a .refine() own-check is provably context-free and gets its own container validator (not the group\'s)', () => {
    const schema = object({
      range: object({ min: number(), max: number() }).refine((v) => v.max >= v.min, 'max must be >= min'),
    });
    const form = toFormGroup(fb, schema, { initial: { range: { min: 10, max: 1 } } });
    expect(form.get('range')!.errors).toEqual({ valiValid: ['max must be >= min'] });
    expect(form.get('range')!.validator).toBeTypeOf('function');
    // the whole form has no .when()/superRefine anywhere — no group validator at all.
    expect(form.validator).toBeNull();
    expect(form.asyncValidator).toBeNull();
    // the nested object's own leaf fields (min/max) are still independent, per-field-validated.
    expect(form.get('range.min')!.validator).toBeTypeOf('function');
  });

  it('a nested object carrying a .superRefine() own-check is NOT isolated — owned by the group validator instead (might read ctx.parent)', () => {
    const schema = object({
      range: object({ min: number(), max: number() }).superRefine((v, ctx) => {
        if (v.max < v.min) ctx.addIssue({ code: 'custom', message: 'max must be >= min (superRefine)' });
      }),
    });
    const form = toFormGroup(fb, schema, { initial: { range: { min: 10, max: 1 } } });
    // owned by the group validator this time — no validator of its own on the nested group.
    expect(form.get('range')!.validator).toBeNull();
    expect(form.validator).toBeTypeOf('function');
    form.updateValueAndValidity();
    expect(form.get('range')!.errors).toEqual({ valiValid: ['max must be >= min (superRefine)'] });
  });

  it('a leaf field carrying a hand-rolled .superRefine() cross-field check (a manual .when()-equivalent) is routed to the group validator, not given its own per-field one', () => {
    const schema = object({
      country: string(),
      state: string().superRefine((v, ctx) => {
        const country = (ctx.parent as { country?: string } | undefined)?.country;
        if (country === 'US' && v.length < 1) ctx.addIssue({ code: 'custom', message: 'State required (superRefine)' });
      }),
    });
    const form = toFormGroup(fb, schema, { initial: { country: 'US', state: '' } });
    expect(form.get('state')!.validator).toBeNull();
    expect(form.validator).toBeTypeOf('function');
    form.updateValueAndValidity();
    expect(form.get('state')!.errors).toEqual({ valiValid: ['State required (superRefine)'] });
  });

  it('regression: vv.array(x).min(n) (an own-check on the array itself, not its items) is actually validated live — previously form.validator stayed null forever', () => {
    const schema = object({ tags: array(string()).min(2, 'Need at least 2 tags') });
    const form = toFormGroup(fb, schema, { initial: { tags: ['only-one'] } });
    const arr = form.get('tags') as FormArray;
    expect(arr.errors).toEqual({ valiValid: ['Need at least 2 tags'] });
    expect(arr.validator).toBeTypeOf('function');
    // the whole form has no .when()/superRefine anywhere — no group validator needed.
    expect(form.validator).toBeNull();

    arr.push(fb.control('second-tag'));
    arr.updateValueAndValidity();
    expect(arr.errors).toBeNull();
  });

  it('an array-level .refine() (not a built-in length check) is also caught by the array\'s own container validator', () => {
    const schema = object({
      pair: array(number()).refine((arr) => arr.length === 0 || arr[0] < arr[arr.length - 1], 'first must be < last'),
    });
    const form = toFormGroup(fb, schema, { initial: { pair: [5, 1] } });
    expect((form.get('pair') as FormArray).errors).toEqual({ valiValid: ['first must be < last'] });
  });

  it('an async own-check on a nested object gets its own ASYNC container validator', async () => {
    const schema = object({
      range: object({ min: number(), max: number() }).refine(
        async (v) => { await new Promise((r) => setTimeout(r, 0)); return v.max >= v.min; },
        'max must be >= min (async)',
      ),
    });
    const form = toFormGroup(fb, schema, { initial: { range: { min: 10, max: 1 } } });
    expect(form.get('range')!.asyncValidator).toBeTypeOf('function');
    expect(form.get('range')!.validator).toBeNull();
    await new Promise((r) => setTimeout(r, 10));
    expect(form.get('range')!.errors).toEqual({ valiValid: ['max must be >= min (async)'] });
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
