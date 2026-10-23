import '@angular/compiler';
import { describe, it, expect } from 'vitest';
import { object, string, array } from 'vali-valid';
import { validateArrayItem, validateArrayItemAsync } from '../validate-array-item';

describe('validateArrayItem', () => {
  it("validates one element against the array's item schema, ignoring the array's own min()", () => {
    const schema = object({ tags: array(string().minLength(2)).min(3, 'Need at least 3 tags') });
    expect(validateArrayItem(schema, 'tags', 'x')).toEqual(['The field must have at least 2 characters.']);
    expect(validateArrayItem(schema, 'tags', 'ok')).toBeNull(); // valid item even though the array itself has only 1 < 3
  });

  it('throws for a non-array field', () => {
    const schema = object({ name: string() });
    expect(() => validateArrayItem(schema, 'name', 'x')).toThrow(/not a vv.array\(\) field/);
  });
});

describe('validateArrayItemAsync', () => {
  it('validates one element against an async item schema', async () => {
    const schema = object({ tags: array(string().refine(async (v) => v !== 'banned', 'Tag is banned')) });
    expect(await validateArrayItemAsync(schema, 'tags', 'banned')).toEqual(['Tag is banned']);
    expect(await validateArrayItemAsync(schema, 'tags', 'ok')).toBeNull();
  });
});
