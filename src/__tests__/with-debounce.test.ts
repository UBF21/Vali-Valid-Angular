import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { string } from 'vali-valid';
import { lastValueFrom, of } from 'rxjs';
import { toAsyncValidator } from '../to-async-validator';
import { withDebounce } from '../with-debounce';

const mockControl = (value: any) => ({ value } as any);

describe('withDebounce', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('returns a function (AsyncValidatorFn shape)', () => {
    const inner = toAsyncValidator(string().min(1));
    expect(typeof withDebounce(inner, 300)).toBe('function');
  });

  it('returns an Observable (has subscribe method) when called', () => {
    const debounced = withDebounce(toAsyncValidator(string().min(1)), 100);
    const result = debounced(mockControl('hello'));
    expect(typeof (result as any).subscribe).toBe('function');
  });

  it('resolves to null when validation passes after delay', async () => {
    const debounced = withDebounce(toAsyncValidator(string().min(1)), 100);
    const promise = lastValueFrom(debounced(mockControl('hello')) as any);
    vi.advanceTimersByTime(100);
    expect(await promise).toBeNull();
  });

  it('resolves to ValidationErrors when validation fails after delay', async () => {
    const debounced = withDebounce(toAsyncValidator(string().min(1)), 100);
    const promise = lastValueFrom(debounced(mockControl('')) as any);
    vi.advanceTimersByTime(100);
    const result = await promise;
    expect(result).not.toBeNull();
    expect(result).toHaveProperty('valiValid');
  });

  it('default delay is 300ms', async () => {
    const debounced = withDebounce(toAsyncValidator(string().min(1)));
    const promise = lastValueFrom(debounced(mockControl('hello')) as any);
    vi.advanceTimersByTime(300);
    expect(await promise).toBeNull();
  });

  it('custom delay parameter is respected', async () => {
    const debounced = withDebounce(toAsyncValidator(string().min(1)), 500);
    const promise = lastValueFrom(debounced(mockControl('hello')) as any);
    vi.advanceTimersByTime(499);
    vi.advanceTimersByTime(1);
    expect(await promise).toBeNull();
  });

  it('works with an async refine validator', async () => {
    const taken = new Set(['admin']);
    const inner = toAsyncValidator(string().min(1).refine(async (v) => !taken.has(v), 'Username taken'));
    const debounced = withDebounce(inner, 200);

    const takenPromise = lastValueFrom(debounced(mockControl('admin')) as any);
    vi.advanceTimersByTime(200);
    const takenResult = await takenPromise;
    expect((takenResult as any).valiValid).toContain('Username taken');

    const freePromise = lastValueFrom(debounced(mockControl('newuser')) as any);
    vi.advanceTimersByTime(200);
    expect(await freePromise).toBeNull();
  });

  it('surfaces the emitted value of a hand-rolled Observable-returning AsyncValidatorFn, not the Observable itself (regression)', async () => {
    const observableValidator = () => of({ valiValid: ['x'] });
    const debounced = withDebounce(observableValidator, 100);
    const promise = lastValueFrom(debounced(mockControl('anything')) as any);
    vi.advanceTimersByTime(100);
    const result = await promise;
    expect(result).toEqual({ valiValid: ['x'] });
  });
});
