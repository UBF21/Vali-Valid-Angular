import '@angular/compiler';
import { describe, it, expect } from 'vitest';
import { object, string } from 'vali-valid';
import { getFieldWarnings, getFieldWarningsAsync } from '../get-field-warnings';

describe('getFieldWarnings', () => {
  it('returns a warning-only field\'s message (no blocking error)', () => {
    const schema = object({
      password: string().refine((v) => /[A-Z]/.test(v), 'Weak (no uppercase)', { severity: 'warning' }),
    });
    expect(getFieldWarnings(schema, 'password', 'lowercaseonly', { password: 'lowercaseonly' })).toEqual(['Weak (no uppercase)']);
  });

  it('returns only the warning, not the error, when the field has both', () => {
    const schema = object({
      password: string()
        .refine((v) => v.length >= 8, 'Too short', { severity: 'error' })
        .refine((v) => /[A-Z]/.test(v), 'Weak (no uppercase)', { severity: 'warning' }),
    });
    expect(getFieldWarnings(schema, 'password', 'short', { password: 'short' })).toEqual(['Weak (no uppercase)']);
  });

  it('returns [] (never null) for a field with neither errors nor warnings', () => {
    const schema = object({ password: string().min(8) });
    expect(getFieldWarnings(schema, 'password', 'longenough', { password: 'longenough' })).toEqual([]);
  });

  it("doesn't leak a sibling field's warning", () => {
    const schema = object({
      password: string().refine((v) => /[A-Z]/.test(v), 'Weak', { severity: 'warning' }),
      email: string(),
    });
    expect(getFieldWarnings(schema, 'email', 'a@b.com', { password: 'lowercaseonly', email: 'a@b.com' })).toEqual([]);
  });
});

describe('getFieldWarningsAsync', () => {
  it('returns a warning from an async refine()', async () => {
    const schema = object({
      username: string().refine(async (v) => v !== 'taken', 'Username looks similar to a taken one', { severity: 'warning' }),
    });
    expect(await getFieldWarningsAsync(schema, 'username', 'taken', { username: 'taken' })).toEqual(['Username looks similar to a taken one']);
  });
});
