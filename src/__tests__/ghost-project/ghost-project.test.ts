import '@angular/compiler';
import { describe, it, expect } from 'vitest';
import { FormBuilder, FormArray, FormGroup } from '@angular/forms';
import { toFormGroup } from '../../to-form-group';
import { toValidator } from '../../to-validator';
import { toAsyncGroupValidator } from '../../to-group-validator';
import { getTypedValue } from '../../get-typed-value';
import { makeGhostSchema, makeGhostInitial } from './schema.ghost';

const fb = new FormBuilder();

describe('ghost-project — vali-valid-angular v4 stress suite', () => {
  it('builds the full nested structure from one toFormGroup call', () => {
    const schema = makeGhostSchema();
    const form = toFormGroup(fb, schema, { initial: makeGhostInitial() });

    expect(form.get('manager')).toBeInstanceOf(FormGroup);
    expect(form.get('certifications')).toBeInstanceOf(FormArray);
    expect(form.get('emergencyContacts')).toBeInstanceOf(FormArray);
    expect(form.get('emergencyContacts.0.name')!.value).toBe('Partner');
  });

  it('resolves the .when() dependency (state required only when country is US)', async () => {
    // The ghost schema is async-wide (avatar's `.minDimensions()` is always async), so
    // toFormGroup attaches an AsyncValidatorFn at the group level. `form.asyncValidator` is
    // Angular's own composed wrapper — it always returns an Observable (even for a single
    // validator), not the Promise our toAsyncGroupValidator() returns, and subscribing to it
    // doesn't synchronously flush before the next assertion. Call toAsyncGroupValidator(schema)
    // directly and await its Promise instead — same pattern as to-group-validator.test.ts —
    // since distributeErrors()'s setErrors() side effect is what we're actually asserting on.
    const schema = makeGhostSchema();
    const form = toFormGroup(fb, schema, { initial: makeGhostInitial({ country: 'US', state: '' }) });
    await toAsyncGroupValidator(schema)(form);
    expect(form.get('state')!.errors).toEqual({ valiValid: ['State required for US'] });

    form.get('country')!.setValue('CA');
    await toAsyncGroupValidator(schema)(form);
    expect(form.get('state')!.errors).toBeNull();
  });

  it('seeds the default for department without an explicit initial value', () => {
    const schema = makeGhostSchema();
    const form = toFormGroup(fb, schema, { initial: makeGhostInitial() });
    expect(form.get('department')!.value).toBe('engineering');
  });

  it('a combined sync+async file/image field must go through toAsyncValidator, never toValidator', () => {
    const schema = makeGhostSchema();
    const avatarSchema = schema.shape.avatar; // vv.image().minDimensions() — always async
    expect(() => toValidator(avatarSchema)).toThrow(/toAsyncValidator/);
  });

  it('getTypedValue throws a clear, adapter-branded error for the async-wide ghost schema (sync-only by design — see get-typed-value.ts)', () => {
    const schema = makeGhostSchema();
    const initial = makeGhostInitial();
    const form = toFormGroup(fb, schema, { initial });
    // Integration gap found by this suite: getTypedValue()'s documented contract (Task 6) is
    // sync-only (`SafeParseResult<T>`, never a Promise). The ghost schema has an always-async
    // field (avatar's `.minDimensions()`), so there is no sync-safe way to re-validate it here —
    // the right behavior is the same clear upfront throw toValidator() already uses for the
    // same situation, not a raw, non-adapter-branded error leaking out of vali-valid core.
    expect(() => getTypedValue(form, schema)).toThrow(/getTypedValue\(\) is sync-only/);
  });

  it('mass interaction — 50 field updates across nested controls stay consistent', async () => {
    const schema = makeGhostSchema();
    const form = toFormGroup(fb, schema, { initial: makeGhostInitial() });
    for (let i = 0; i < 50; i++) {
      form.get('email')!.setValue(i % 2 === 0 ? 'good@example.com' : 'bad');
      await toAsyncGroupValidator(schema)(form);
      if (i % 2 === 0) expect(form.get('email')!.errors).toBeNull();
      else expect(form.get('email')!.errors).toEqual({ valiValid: expect.any(Array) });
    }
  });
});
