import { describe, it, expect } from 'vitest';
import { string, image } from 'vali-valid';
import { toValidator } from '../to-validator';

const mockControl = (value: any) => ({ value } as any);

describe('toValidator', () => {
  it('valid email returns null', () => {
    const validator = toValidator(string().email());
    expect(validator(mockControl('user@example.com'))).toBeNull();
  });

  it('invalid email returns { valiValid: [...] }', () => {
    const validator = toValidator(string().email());
    const result = validator(mockControl('not-an-email')) as any;
    expect(result).not.toBeNull();
    expect(result.valiValid.length).toBeGreaterThan(0);
  });

  it('required (min(1)) field with empty string returns error', () => {
    const validator = toValidator(string().min(1));
    const result = validator(mockControl('')) as any;
    expect(result).not.toBeNull();
    expect(result.valiValid.length).toBeGreaterThan(0);
  });

  it('chained rules — minLength violation returns error, all rules pass returns null', () => {
    const validator = toValidator(string().min(5).max(10));
    expect(validator(mockControl('hi'))).not.toBeNull();
    expect(validator(mockControl('hello'))).toBeNull();
  });

  it('calling the same validator 50 times returns consistent results', () => {
    const validator = toValidator(string().min(1).email());
    for (let i = 0; i < 50; i++) {
      expect(validator(mockControl('user@example.com'))).toBeNull();
      expect(validator(mockControl(''))).not.toBeNull();
    }
  });

  it('custom error message via .refine(msg) is included in valiValid array', () => {
    const validator = toValidator(string().min(1, 'This field is required.'));
    const result = validator(mockControl('')) as any;
    expect(result.valiValid).toContain('This field is required.');
  });

  it('a .nullable() field with control.value === null passes (regression: no blanket ?? \'\' coercion)', () => {
    const validator = toValidator(string().min(3).nullable());
    expect(validator(mockControl(null))).toBeNull();
  });

  it('throws a clear setup-time error when given an async schema', () => {
    // vv.image().dimensions() is always async — see Global Constraints / spec section 3.
    expect(() => toValidator(image().dimensions(10, 10))).toThrow(/toAsyncValidator/);
  });
});
