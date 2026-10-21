import { describe, it, expect } from 'vitest';
import { string, image } from 'vali-valid';
import { toAsyncValidator } from '../to-async-validator';

const mockControl = (value: any) => ({ value } as any);

describe('toAsyncValidator', () => {
  it('resolves to null when a .refine(async) rule passes', async () => {
    const taken = new Set(['admin']);
    const schema = string().min(1).refine(async (v) => !taken.has(v), 'Username taken');
    const validator = toAsyncValidator(schema);
    expect(await validator(mockControl('newuser'))).toBeNull();
  });

  it('resolves to { valiValid: [...] } when a .refine(async) rule fails', async () => {
    const taken = new Set(['admin']);
    const schema = string().min(1).refine(async (v) => !taken.has(v), 'Username taken');
    const validator = toAsyncValidator(schema);
    const result = await validator(mockControl('admin')) as any;
    expect(result).not.toBeNull();
    expect(result.valiValid).toContain('Username taken');
  });

  it('a .nullable() field with control.value === null passes (regression: no blanket ?? \'\' coercion)', async () => {
    const validator = toAsyncValidator(string().min(3).nullable());
    expect(await validator(mockControl(null))).toBeNull();
  });

  it('works with an always-async vv.image() dimension check', async () => {
    const schema = image().minDimensions(1, 1);
    const validator = toAsyncValidator(schema);
    // a FileLike-shaped plain object a test environment can satisfy without a real File
    const fileLike = { size: 10, type: 'image/png', arrayBuffer: async () => new ArrayBuffer(0) };
    const result = await validator(mockControl(fileLike)) as any;
    // unknownImageFormat is expected here (no real PNG bytes) — this test only proves the async
    // path runs end-to-end without throwing, not that dimension parsing itself succeeds.
    expect(result).not.toBeNull();
    expect(result.valiValid.length).toBeGreaterThan(0);
  });
});
