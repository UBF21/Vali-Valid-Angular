# vali-valid-angular v4 Rewrite Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rewrite `vali-valid-angular` from the removed v3 engine (`rule()`/`RuleBuilder`/`ValiValid` class) to `vali-valid` v4's schema-first API (`Schema.safeParse()`/`safeParseAsync()`), while adding real value over raw Reactive Forms: cross-field validation (`toGroupValidator`), recursive nested `FormGroup`/`FormArray` construction (`toFormGroup`), and a typed submit snapshot (`getTypedValue`).

**Architecture:** This adapter has no form-state hook (unlike `vali-valid-react`/`-svelte`/`-vue`) — Angular Reactive Forms already owns form state. Every function here is a pure bridge: a `vali-valid` `Schema` goes in, an Angular `ValidatorFn`/`AsyncValidatorFn`/`FormGroup` comes out. `toFormGroup` is the single place that decides what gets attached to a control — per the spec's "Hallazgo clave", it NEVER attaches a per-field validator in addition to the group-level one, because `.when()` needs sibling context (`ctx.parent`) that only exists during a whole-object parse.

**Tech Stack:** TypeScript 5.4, Angular Reactive Forms (`@angular/forms` peer dep, `>=15.0.0`), RxJS (`withDebounce` only), Vitest, `vali-valid` v4.3.0 (peer dep).

**Spec:** `docs/superpowers/specs/2026-10-21-vali-valid-angular-v4-rewrite-design.md`

## Global Constraints

- `peerDependencies.vali-valid`: `>=4.3.0` (was `>=3.0.0`). `@angular/common`/`@angular/core`/`@angular/forms` peer ranges unchanged (`>=15.0.0`).
- `devDependencies.vali-valid`: `file:../Vali-Valid` during local development (swap to a real semver range only at publish time — see Task 9's `docs/RELEASE_CHECKLIST.md`).
- Version: `1.0.3` → `2.0.0` (major, breaking — bumped in Task 9, not before).
- Coverage gate: ≥95% lines/functions/statements, ≥90% branches (same as `vali-valid-react`/`-svelte`/`-vue`).
- Nothing gets pushed to `origin`. All work happens on `release/2.0.0` (already created from `main`). Final merge to `main` is local, `--ff-only`. `release/2.0.0` is NEVER deleted — reserved for a future publish PR.
- No new runtime dependencies beyond what's already in `package.json` (`rxjs` is already a transitive Angular peer, used today by `with-debounce.ts`).
- Every `.flatten()` key from `ValiValidError` uses `[n]` for array indices (e.g. `tags[0].name`); Angular's `AbstractControl.get()` path syntax uses a **dot** before a numeric index (e.g. `'tags.0.name'`) — any code converting one to the other MUST do `key.replace(/\[(\d+)\]/g, '.$1')`. This mismatch is real and verified against `vali-valid`'s `src/core/error.ts` — get it wrong and nested-array error distribution silently fails.
- `toGroupValidator`/`toAsyncGroupValidator` manage ONLY the `valiValid` key inside each control's `errors` object — never fully overwrite a control's `errors` if other keys (from other validators the user attached independently) are present. Setting: merge `{ ...control.errors, valiValid: messages }`. Clearing: drop just the `valiValid` key, keep the rest (or `null` if nothing's left).

---

### Task 1: Environment setup — point at v4, add coverage config

**Files:**
- Modify: `package.json`
- Modify: `vitest.config.ts`

**Interfaces:**
- Produces: a working `npm install` against `vali-valid` v4.3.0 (via `file:../Vali-Valid`), and a `test:coverage` script every later task's gate relies on.

- [ ] **Step 1: Update `package.json`**

Change these fields (keep everything else — `name`, `main`, `types`, `exports`, `files`, `scripts.build`/`scripts.prepublishOnly`, `keywords`, `license`, `author`, `homepage`, `repository`, `bugs`, `engines` — untouched):

```json
  "peerDependencies": {
    "@angular/common": ">=15.0.0",
    "@angular/core": ">=15.0.0",
    "@angular/forms": ">=15.0.0",
    "vali-valid": ">=4.3.0"
  },
  "devDependencies": {
    "@angular/common": "^17.0.0",
    "@angular/core": "^17.0.0",
    "@angular/forms": "^17.0.0",
    "@vitest/coverage-v8": "^1.6.1",
    "typescript": "^5.4.0",
    "vali-valid": "file:../Vali-Valid",
    "vitest": "^1.6.1"
  },
```

Also add a `test:coverage` script next to the existing `test` script:

```json
  "scripts": {
    "build": "tsc",
    "test": "vitest run",
    "test:coverage": "vitest run --coverage",
    "prepublishOnly": "npm run build"
  },
```

- [ ] **Step 2: Update `vitest.config.ts` with coverage thresholds**

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    coverage: {
      provider: 'v8',
      thresholds: {
        lines: 95,
        functions: 95,
        branches: 90,
        statements: 95,
      },
    },
  },
});
```

- [ ] **Step 3: Install and verify the baseline**

Run: `npm install`
Expected: installs cleanly, `node_modules/vali-valid` resolves to the sibling `Vali-Valid` repo (symlinked via `file:`).

Run: `npx tsc --noEmit`
Expected: FAILS — every existing `src/*.ts` file imports `rule`/`RuleBuilder`/`ValiValid` from `vali-valid`, which no longer exist in v4. This is expected; later tasks fix it file by file. Confirm the errors are all "has no exported member" for `rule`/`RuleBuilder`/`ValiValid` — not something else (e.g. a broken install).

- [ ] **Step 4: Commit**

```bash
git add package.json package-lock.json vitest.config.ts
git commit -m "chore: point vali-valid peer/dev dep at v4.3.0, add coverage gate"
```

---

### Task 2: `src/internal/types.ts` + `src/internal/distribute-errors.ts` — shared helper

**Files:**
- Create: `src/internal/types.ts`
- Create: `src/internal/distribute-errors.ts`
- Test: `src/__tests__/internal/distribute-errors.test.ts`

**Interfaces:**
- Consumes: `SafeParseResult<T>`, `ValiValidError`, `Schema` (both `import type`/`import` from `'vali-valid'`); `AbstractControl`, `FormGroup`, `FormArray` (`import type` from `'@angular/forms'`).
- Produces: `type Shape = Record<string, Schema<unknown, any>>` (from `src/internal/types.ts` — `vali-valid`'s root package export does NOT re-export its own internal `Shape` type, confirmed by reading `src/index.ts` of the core; every later task that needs `Shape` imports it from here instead of from `'vali-valid'`), and `distributeErrors<T>(form: FormGroup, result: SafeParseResult<T>): string[] | null` — called by `toGroupValidator`/`toAsyncGroupValidator` (Task 4). Returns the array of root-level (no-path) error messages if any exist, or `null`. Field-level errors are written directly onto their controls as a side effect; this return value is what the caller (the `ValidatorFn` itself) returns as `{ valiValid: string[] }` for the `FormGroup`'s own errors.

- [ ] **Step 1: Create `src/internal/types.ts`**

```ts
import type { Schema } from 'vali-valid';

/** `vali-valid`'s own `Shape` type (`src/schemas/object.ts`) isn't re-exported from the package
 * root — this is the local equivalent every file in this adapter imports instead. */
export type Shape = Record<string, Schema<unknown, any>>;
```

This is the riskiest file in the whole plan — it's the only place that converts `vali-valid`'s error shape into Angular's control tree, and it owns the merge/clear discipline from the Global Constraints section. Read that section again before writing this file.

- [ ] **Step 2: Write the failing tests**

```ts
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
```

- [ ] **Step 3: Run to verify it fails**

Run: `npx vitest run src/__tests__/internal/distribute-errors.test.ts`
Expected: FAIL — `distribute-errors.ts` doesn't exist yet.

- [ ] **Step 4: Implement**

```ts
import type { AbstractControl, FormArray, FormGroup } from '@angular/forms';
import type { SafeParseResult, ValiValidError } from 'vali-valid';

/** `ValiValidError.flatten()` uses `[n]` for array indices (e.g. `'tags[0].name'`); Angular's
 * `AbstractControl.get()` path syntax wants a dot before a numeric segment (`'tags.0.name'`). */
function toAngularPath(flattenKey: string): string {
  return flattenKey.replace(/\[(\d+)\]/g, '.$1');
}

/** Sets or clears the `valiValid` key on a control's `errors`, never touching any other key a
 * different validator (e.g. Angular's own `Validators.required`) may have already set there. */
function patchValiValidKey(control: AbstractControl, messages: string[] | undefined): void {
  const current = control.errors;
  if (messages === undefined) {
    if (!current || !('valiValid' in current)) return;
    const { valiValid: _drop, ...rest } = current;
    control.setErrors(Object.keys(rest).length > 0 ? rest : null);
    return;
  }
  control.setErrors({ ...current, valiValid: messages });
}

/** Recursively visits every leaf/branch control under `root` (including `root` itself) so the
 * caller can clear stale `valiValid` errors on controls that are no longer in the new error set. */
function walkControls(root: AbstractControl, visit: (control: AbstractControl, path: string) => void, path = ''): void {
  visit(root, path);
  const children = (root as FormGroup | FormArray).controls;
  if (!children) return;
  if (Array.isArray(children)) {
    children.forEach((child, i) => walkControls(child, visit, path ? `${path}.${i}` : String(i)));
  } else {
    Object.entries(children).forEach(([key, child]) => walkControls(child, visit, path ? `${path}.${key}` : key));
  }
}

/** Runs the full-form `SafeParseResult` against `form`'s control tree: sets/clears the
 * `valiValid` key on each affected control, and returns any root-level (no-path) messages for
 * the caller to expose as the `FormGroup`'s own error — never attempts `form.get('')`. */
export function distributeErrors<T>(form: FormGroup, result: SafeParseResult<T>): string[] | null {
  const byPath: Record<string, string[]> = result.success ? {} : (result.error as ValiValidError).flatten();

  walkControls(form, (control, path) => {
    if (path === '') return; // the root form itself is handled via the return value, not setErrors
    const key = Object.keys(byPath).find((k) => k !== '' && toAngularPath(k) === path);
    patchValiValidKey(control, key ? byPath[key] : undefined);
  });

  return byPath[''] ?? null;
}
```

- [ ] **Step 5: Run to verify it passes**

Run: `npx vitest run src/__tests__/internal/distribute-errors.test.ts`
Expected: PASS, all 8 tests.

- [ ] **Step 6: Commit**

```bash
git add src/internal/types.ts src/internal/distribute-errors.ts src/__tests__/internal/distribute-errors.test.ts
git commit -m "feat(internal): add distributeErrors — vali-valid errors to Angular control tree"
```

---

### Task 3: Rewrite `toValidator`/`toAsyncValidator` + the async-guard

**Files:**
- Modify: `src/to-validator.ts`
- Modify: `src/to-async-validator.ts`
- Modify: `src/__tests__/to-validator.test.ts` (full rewrite, v3→v4)
- Modify: `src/__tests__/with-debounce.test.ts` (only the `rule()`/`toAsyncValidator` usage lines change — `withDebounce` itself is untouched)
- Test: `src/__tests__/to-async-validator.test.ts` (new — there was no dedicated test file for this in v3; `with-debounce.test.ts` exercised it indirectly)

**Interfaces:**
- Consumes: `Schema` (`import type { Schema } from 'vali-valid'`).
- Produces: `toValidator(schema: Schema<unknown, any>): ValidatorFn`, `toAsyncValidator(schema: Schema<unknown, any>): AsyncValidatorFn` — consumed directly by Task 7's `bind-file-input` ghost-project tests and documented in Task 9's README, and indirectly by anyone building a `FormControl` outside `toFormGroup`.

- [ ] **Step 1: Write the failing tests for `to-validator.test.ts` (full replacement)**

```ts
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

  it('throws a clear setup-time error when given an async schema', () => {
    // vv.image().dimensions() is always async — see Global Constraints / spec section 3.
    expect(() => toValidator(image().dimensions(10, 10))).toThrow(/toAsyncValidator/);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/__tests__/to-validator.test.ts`
Expected: FAIL — `../to-validator` still imports `RuleBuilder`/`ValiValid`, which don't exist.

- [ ] **Step 3: Implement `to-validator.ts`**

```ts
import type { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import type { Schema } from 'vali-valid';

/**
 * Converts a vali-valid `Schema` into an Angular sync `ValidatorFn`.
 * Throws immediately (not inside the returned function) if `schema` has async rules — use
 * `toAsyncValidator()` instead, so the caller finds out at form-construction time, not buried
 * inside Angular's change-detection cycle.
 *
 * @example
 * this.form = this.fb.group({
 *   email: ['', toValidator(vv.string().required().email())],
 * });
 */
export function toValidator(schema: Schema<unknown, any>): ValidatorFn {
  if (schema._hasAsync) {
    throw new Error('[vali-valid-angular] This schema has async rules — use toAsyncValidator() instead.');
  }
  return (control: AbstractControl): ValidationErrors | null => {
    const result = schema.safeParse(control.value ?? '');
    if (result.success) return null;
    return { valiValid: result.error.flatten()[''] ?? Object.values(result.error.flatten()).flat() };
  };
}
```

- [ ] **Step 4: Run to verify `to-validator.test.ts` passes**

Run: `npx vitest run src/__tests__/to-validator.test.ts`
Expected: PASS, all 7 tests.

- [ ] **Step 5: Write the failing tests for `to-async-validator.test.ts` (new)**

```ts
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
```

- [ ] **Step 6: Run to verify it fails**

Run: `npx vitest run src/__tests__/to-async-validator.test.ts`
Expected: FAIL — `../to-async-validator` still imports the removed v3 API.

- [ ] **Step 7: Implement `to-async-validator.ts`**

```ts
import type { AbstractControl, ValidationErrors, AsyncValidatorFn } from '@angular/forms';
import type { Schema } from 'vali-valid';

/**
 * Converts a vali-valid `Schema` into an Angular `AsyncValidatorFn`. Use this when the schema
 * has async rules (`.refine(async fn)`, `vv.image()`'s dimension checks, etc.) — `toValidator()`
 * throws immediately if given a schema like this instead of running it incorrectly.
 *
 * @example
 * this.form = this.fb.group({
 *   username: ['',
 *     [],
 *     [withDebounce(toAsyncValidator(vv.string().min(3).refine(checkAvailable, 'Username taken')))]
 *   ],
 * });
 */
export function toAsyncValidator(schema: Schema<unknown, any>): AsyncValidatorFn {
  return async (control: AbstractControl): Promise<ValidationErrors | null> => {
    const result = await schema.safeParseAsync(control.value ?? '');
    if (result.success) return null;
    const flat = result.error.flatten();
    return { valiValid: flat[''] ?? Object.values(flat).flat() };
  };
}
```

- [ ] **Step 8: Run to verify `to-async-validator.test.ts` passes**

Run: `npx vitest run src/__tests__/to-async-validator.test.ts`
Expected: PASS, all 3 tests.

- [ ] **Step 9: Rewrite `with-debounce.test.ts`'s `vali-valid` usage (only the import + schema-construction lines)**

`with-debounce.ts` itself is untouched (it only takes an `AsyncValidatorFn`, it never imports `vali-valid`). Its test file does — replace every `rule().required()` with `string().min(1)` and the `asyncPattern` call with `.refine(async fn, msg)`:

```ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { string } from 'vali-valid';
import { lastValueFrom } from 'rxjs';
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
});
```

- [ ] **Step 10: Run the full suite so far**

Run: `npx vitest run src/__tests__/to-validator.test.ts src/__tests__/to-async-validator.test.ts src/__tests__/with-debounce.test.ts`
Expected: PASS, all tests across the three files.

- [ ] **Step 11: Commit**

```bash
git add src/to-validator.ts src/to-async-validator.ts src/__tests__/to-validator.test.ts src/__tests__/to-async-validator.test.ts src/__tests__/with-debounce.test.ts
git commit -m "feat: rewrite toValidator/toAsyncValidator for v4 schemas, add async guard"
```

---

### Task 4: `toGroupValidator` / `toAsyncGroupValidator`

**Files:**
- Create: `src/to-group-validator.ts`
- Test: `src/__tests__/to-group-validator.test.ts`

**Interfaces:**
- Consumes: `distributeErrors` from Task 2 (`src/internal/distribute-errors.ts`); `Shape` from Task 2 (`src/internal/types.ts`); `ObjectSchema`, `ParseOptions` (`import type` from `'vali-valid'`).
- Produces: `toGroupValidator(schema: ObjectSchema<any>, options?: ParseOptions): ValidatorFn`, `toAsyncGroupValidator(schema: ObjectSchema<any>, options?: ParseOptions): AsyncValidatorFn` — consumed by Task 5's `toFormGroup`.

- [ ] **Step 1: Write the failing tests**

```ts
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
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/__tests__/to-group-validator.test.ts`
Expected: FAIL — `to-group-validator.ts` doesn't exist yet.

- [ ] **Step 3: Implement**

```ts
import type { AbstractControl, AsyncValidatorFn, FormGroup, ValidationErrors, ValidatorFn } from '@angular/forms';
import type { ObjectSchema, ParseOptions } from 'vali-valid';
import type { Shape } from './internal/types';
import { distributeErrors } from './internal/distribute-errors';

/**
 * Converts a vali-valid `vv.object({...})` into an Angular group-level `ValidatorFn`. Runs the
 * whole object through `safeParse()` (with full sibling context, so `.when()` resolves
 * correctly) and distributes each field's errors onto its own control via `setErrors()`.
 * Root-level `.refine()` errors (no field path) become the `FormGroup`'s own error instead.
 * Throws immediately if `schema` has async rules anywhere — use `toAsyncGroupValidator()`.
 */
export function toGroupValidator<S extends Shape>(schema: ObjectSchema<S>, options?: ParseOptions): ValidatorFn {
  if (schema._hasAsync) {
    throw new Error('[vali-valid-angular] This object schema has async rules — use toAsyncGroupValidator() instead.');
  }
  return (control: AbstractControl): ValidationErrors | null => {
    const form = control as FormGroup;
    const result = schema.safeParse(form.getRawValue(), options);
    const rootErrors = distributeErrors(form, result);
    return rootErrors ? { valiValid: rootErrors } : null;
  };
}

/** Async counterpart to `toGroupValidator()` — same distribution logic, via `safeParseAsync()`. */
export function toAsyncGroupValidator<S extends Shape>(schema: ObjectSchema<S>, options?: ParseOptions): AsyncValidatorFn {
  return async (control: AbstractControl): Promise<ValidationErrors | null> => {
    const form = control as FormGroup;
    const result = await schema.safeParseAsync(form.getRawValue(), options);
    const rootErrors = distributeErrors(form, result);
    return rootErrors ? { valiValid: rootErrors } : null;
  };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run src/__tests__/to-group-validator.test.ts`
Expected: PASS, all 6 tests.

- [ ] **Step 5: Commit**

```bash
git add src/to-group-validator.ts src/__tests__/to-group-validator.test.ts
git commit -m "feat: add toGroupValidator/toAsyncGroupValidator — cross-field validation"
```

---

### Task 5: Rewrite `toFormGroup` — schema-first, nested, single group-validator

**Files:**
- Modify: `src/to-form-group.ts`
- Modify: `src/__tests__/to-form-group.test.ts` (full rewrite, v3→v4)

**Interfaces:**
- Consumes: `toGroupValidator`/`toAsyncGroupValidator` (Task 4); `ObjectSchema`, `ArraySchema`, `Schema` (`import type` from `'vali-valid'`).
- Produces: `toFormGroup<S extends Shape, T = ObjectSchema<S>['_output']>(fb: FormBuilder, schema: ObjectSchema<S>, options?: ToFormGroupOptions<T>): FormGroup` — the main public entry point most consumers will use; documented extensively in Task 9's README.

This is the highest-risk task in the plan — it's the only place doing recursive structure-building. Read the spec's section 2 ("Hallazgo clave" / "Decisión de diseño") again before writing this.

- [ ] **Step 1: Write the failing tests (full replacement of `to-form-group.test.ts`)**

```ts
import { describe, it, expect } from 'vitest';
import { FormBuilder, FormArray, FormGroup } from '@angular/forms';
import { object, string, number, array } from 'vali-valid';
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

  it('validates end-to-end through the group validator after construction', () => {
    const schema = object({ email: string().email() });
    const form = toFormGroup(fb, schema);
    form.get('email')!.setValue('not-an-email');
    expect(form.get('email')!.errors).toEqual({ valiValid: expect.any(Array) });
    form.get('email')!.setValue('user@example.com');
    expect(form.get('email')!.errors).toBeNull();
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
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/__tests__/to-form-group.test.ts`
Expected: FAIL — `to-form-group.ts` still imports the removed v3 API and the test calls don't match its current (also v3) signature.

- [ ] **Step 3: Implement**

```ts
import type { AbstractControl, FormBuilder, FormGroup } from '@angular/forms';
import type { ObjectSchema, ParseOptions, Schema } from 'vali-valid';
import { ArraySchema } from 'vali-valid';
import type { Shape } from './internal/types';
import { toGroupValidator, toAsyncGroupValidator } from './to-group-validator';

export interface ToFormGroupOptions<T = any> {
  initial?: Partial<T>;
  criteriaMode?: ParseOptions['criteriaMode'];
  locale?: ParseOptions['locale'];
}

/** Reads a field's `.default()` without a workaround — `safeParse(undefined)` IS the documented
 * way to read a default back off a schema (no public getter exists; see spec section 2). */
function readDefault(fieldSchema: Schema<unknown, any>): unknown {
  const result = fieldSchema.safeParse(undefined);
  return result.success ? result.data : undefined;
}

function isObjectSchema(schema: Schema<unknown, any>): schema is ObjectSchema<Shape> {
  return typeof (schema as any).shape === 'object' && (schema as any).shape !== null;
}

function isArraySchema(schema: Schema<unknown, any>): schema is ArraySchema<Schema<unknown, any>> {
  return schema instanceof ArraySchema;
}

/** Builds one control per field of `schema.shape`, recursing into nested object/array fields.
 * Never attaches a per-field validator — see Global Constraints / spec section 2. */
function buildControls(fb: FormBuilder, shape: Shape, initial: Record<string, unknown>): Record<string, AbstractControl> {
  const controls: Record<string, AbstractControl> = {};
  for (const [field, fieldSchema] of Object.entries(shape)) {
    const fieldInitial = field in initial ? initial[field] : readDefault(fieldSchema);
    controls[field] = buildControl(fb, fieldSchema, fieldInitial);
  }
  return controls;
}

function buildControl(fb: FormBuilder, fieldSchema: Schema<unknown, any>, initial: unknown): AbstractControl {
  if (isObjectSchema(fieldSchema)) {
    return fb.group(buildControls(fb, fieldSchema.shape, (initial as Record<string, unknown>) ?? {}));
  }
  if (isArraySchema(fieldSchema)) {
    const items = Array.isArray(initial) ? initial : [];
    return fb.array(items.map((item) => buildControl(fb, fieldSchema.item, item)));
  }
  return fb.control(initial ?? '');
}

/**
 * Builds a typed Angular `FormGroup` from a single `vv.object({...})`. Recurses into nested
 * `vv.object()`/`vv.array()` fields to build nested `FormGroup`/`FormArray`. Attaches exactly
 * ONE validator at the group level (never per-field — see this file's module doc / the spec).
 *
 * @example
 * interface LoginForm { email: string; password: string; }
 * const schema = vv.object({ email: vv.string().email(), password: vv.string().min(8) });
 * this.form = toFormGroup(this.fb, schema);
 */
export function toFormGroup<S extends Shape, T = ObjectSchema<S>['_output']>(
  fb: FormBuilder,
  schema: ObjectSchema<S>,
  options?: ToFormGroupOptions<T>,
): FormGroup {
  const initial = (options?.initial as Record<string, unknown>) ?? {};
  const controls = buildControls(fb, schema.shape, initial);
  const parseOptions: ParseOptions = { criteriaMode: options?.criteriaMode, locale: options?.locale };

  const form = fb.group(controls) as FormGroup;
  if (schema._hasAsync) {
    form.setAsyncValidators([toAsyncGroupValidator(schema, parseOptions)]);
  } else {
    form.setValidators([toGroupValidator(schema, parseOptions)]);
  }
  form.updateValueAndValidity();
  return form;
}
```

Note: this file only ever needs `object`/`array`/`string`/`number`/etc.'s TYPES (`ObjectSchema`/`ArraySchema`/`Schema`), never their factory functions — it builds Angular controls from an already-constructed schema instance, it never constructs a schema itself.

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run src/__tests__/to-form-group.test.ts`
Expected: PASS, all 11 tests.

- [ ] **Step 5: Run the typecheck to catch the stray import**

Run: `npx tsc --noEmit`
Expected: no errors from `to-form-group.ts` specifically (other files may still fail until later tasks — that's expected at this point in the plan).

- [ ] **Step 6: Commit**

```bash
git add src/to-form-group.ts src/__tests__/to-form-group.test.ts
git commit -m "feat: rewrite toFormGroup for v4 — schema-first, nested forms, single group validator"
```

---

### Task 6: `getTypedValue`

**Files:**
- Create: `src/get-typed-value.ts`
- Test: `src/__tests__/get-typed-value.test.ts`

**Interfaces:**
- Consumes: `ObjectSchema`, `SafeParseResult` (`import type` from `'vali-valid'`); `Shape` from Task 2 (`src/internal/types.ts`); `FormGroup` (`import type` from `'@angular/forms'`).
- Produces: `getTypedValue<S extends Shape, T = ObjectSchema<S>['_output']>(form: FormGroup, schema: ObjectSchema<S>): SafeParseResult<T>` — documented in Task 9's README as the recommended submit pattern.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, it, expect } from 'vitest';
import { FormBuilder } from '@angular/forms';
import { object, string, number } from 'vali-valid';
import { getTypedValue } from '../get-typed-value';

const fb = new FormBuilder();

describe('getTypedValue', () => {
  it('returns success with typed data when the form value is valid', () => {
    const schema = object({ email: string().email(), age: number() });
    const form = fb.group({ email: ['user@example.com'], age: [30] });
    const result = getTypedValue(form, schema);
    expect(result).toEqual({ success: true, data: { email: 'user@example.com', age: 30 } });
  });

  it('returns failure with a ValiValidError when the form value is invalid', () => {
    const schema = object({ email: string().email() });
    const form = fb.group({ email: ['not-an-email'] });
    const result = getTypedValue(form, schema);
    expect(result.success).toBe(false);
  });

  it('applies the schema coercion/default — getTypedValue never returns the raw form value verbatim if the schema transforms it', () => {
    const schema = object({ role: string().default('guest') });
    const form = fb.group({ role: [undefined as any] });
    const result = getTypedValue(form, schema);
    expect(result).toEqual({ success: true, data: { role: 'guest' } });
  });

  it('uses getRawValue() so disabled controls are included', () => {
    const schema = object({ email: string().email() });
    const form = fb.group({ email: ['user@example.com'] });
    form.get('email')!.disable();
    const result = getTypedValue(form, schema);
    expect(result).toEqual({ success: true, data: { email: 'user@example.com' } });
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/__tests__/get-typed-value.test.ts`
Expected: FAIL — `get-typed-value.ts` doesn't exist yet.

- [ ] **Step 3: Implement**

```ts
import type { FormGroup } from '@angular/forms';
import type { ObjectSchema, SafeParseResult } from 'vali-valid';
import type { Shape } from './internal/types';

/**
 * Re-validates the form's current value against `schema` at submit time and returns the typed,
 * validated result — never the raw `form.value`. Uses `getRawValue()` so disabled controls are
 * included. Any `.default()`/coercion the schema applies is reflected in `.data` on success.
 *
 * @example
 * onSubmit(): void {
 *   const result = getTypedValue(this.form, this.schema);
 *   if (result.success) this.api.save(result.data); // fully typed, already validated
 * }
 */
export function getTypedValue<S extends Shape, T = ObjectSchema<S>['_output']>(
  form: FormGroup,
  schema: ObjectSchema<S>,
): SafeParseResult<T> {
  return schema.safeParse(form.getRawValue()) as SafeParseResult<T>;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run src/__tests__/get-typed-value.test.ts`
Expected: PASS, all 4 tests.

- [ ] **Step 5: Commit**

```bash
git add src/get-typed-value.ts src/__tests__/get-typed-value.test.ts
git commit -m "feat: add getTypedValue — typed, re-validated submit snapshot"
```

---

### Task 7: `bindFileInput` + fill the `refresh-locale.ts` test gap

**Files:**
- Create: `src/bind-file-input.ts`
- Test: `src/__tests__/bind-file-input.test.ts`
- Test: `src/__tests__/refresh-locale.test.ts` (new — `refresh-locale.ts` itself is untouched, but it has never had a dedicated test file; this closes that pre-existing gap as part of this rewrite)

**Interfaces:**
- Consumes: `FormControl` (`import type` from `'@angular/forms'`).
- Produces: `bindFileInput(event: Event, control: FormControl): void` — documented in Task 9's README alongside the `vv.file()`/`vv.image()` gotchas section.

- [ ] **Step 1: Write the failing tests for `bind-file-input.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { FormControl } from '@angular/forms';
import { bindFileInput } from '../bind-file-input';

function makeChangeEvent(files: unknown[] | null): Event {
  return { target: { files } } as unknown as Event;
}

describe('bindFileInput', () => {
  it('sets the control value to the first selected file', () => {
    const file = { name: 'a.png' };
    const control = new FormControl(null);
    bindFileInput(makeChangeEvent([file]), control);
    expect(control.value).toBe(file);
  });

  it('sets the control value to null when no file is selected', () => {
    const control = new FormControl('stale');
    bindFileInput(makeChangeEvent([]), control);
    expect(control.value).toBeNull();
  });

  it('sets the control value to null when event.target.files is null', () => {
    const control = new FormControl('stale');
    bindFileInput(makeChangeEvent(null), control);
    expect(control.value).toBeNull();
  });

  it('marks the control as dirty', () => {
    const control = new FormControl(null);
    expect(control.dirty).toBe(false);
    bindFileInput(makeChangeEvent([{ name: 'a.png' }]), control);
    expect(control.dirty).toBe(true);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/__tests__/bind-file-input.test.ts`
Expected: FAIL — `bind-file-input.ts` doesn't exist yet.

- [ ] **Step 3: Implement**

```ts
import type { FormControl } from '@angular/forms';

/**
 * Reads the selected file off a native `(change)` event and writes it into `control` — Angular's
 * `<input type="file">` is not bindable in both directions via `formControlName`, so every
 * consumer otherwise repeats this exact wiring by hand.
 *
 * @example
 * <input type="file" (change)="bindFileInput($event, form.controls.avatar)">
 */
export function bindFileInput(event: Event, control: FormControl): void {
  const files = (event.target as HTMLInputElement | { files: unknown[] | null }).files as ArrayLike<unknown> | null;
  control.setValue(files && files.length > 0 ? files[0] : null);
  control.markAsDirty();
}
```

- [ ] **Step 4: Run to verify `bind-file-input.test.ts` passes**

Run: `npx vitest run src/__tests__/bind-file-input.test.ts`
Expected: PASS, all 4 tests.

- [ ] **Step 5: Write the failing tests for `refresh-locale.test.ts` (new file, gap-fill)**

```ts
import { describe, it, expect, vi } from 'vitest';
import { FormBuilder } from '@angular/forms';
import * as valiValid from 'vali-valid';
import { refreshLocale } from '../refresh-locale';

describe('refreshLocale', () => {
  it('calls setLocale with the given locale', () => {
    const spy = vi.spyOn(valiValid, 'setLocale');
    const form = new FormBuilder().group({ email: [''] });
    refreshLocale('es', form);
    expect(spy).toHaveBeenCalledWith('es');
    spy.mockRestore();
  });

  it('forces re-validation on every control in the form', () => {
    const form = new FormBuilder().group({ email: [''], age: [0] });
    const emailSpy = vi.spyOn(form.get('email')!, 'updateValueAndValidity');
    const ageSpy = vi.spyOn(form.get('age')!, 'updateValueAndValidity');
    refreshLocale('en', form);
    expect(emailSpy).toHaveBeenCalledWith({ emitEvent: true, onlySelf: false });
    expect(ageSpy).toHaveBeenCalledWith({ emitEvent: true, onlySelf: false });
  });
});
```

- [ ] **Step 6: Run to verify it fails, then passes**

Run: `npx vitest run src/__tests__/refresh-locale.test.ts`
Expected: first FAIL only if `setLocale`/`Locale` import paths changed (they haven't — confirm by reading `src/refresh-locale.ts`'s current import line; it already does `import { setLocale } from 'vali-valid'; import type { Locale } from 'vali-valid';`, which is unchanged in v4). If the file is already correct as-is, this step goes straight to PASS with no source change needed — that's fine, the goal of this step was closing the test-coverage gap, not fixing a bug.

- [ ] **Step 7: Commit**

```bash
git add src/bind-file-input.ts src/__tests__/bind-file-input.test.ts src/__tests__/refresh-locale.test.ts
git commit -m "feat: add bindFileInput; close refresh-locale test-coverage gap"
```

---

### Task 8: `index.ts` exports + ghost-project stress suite

**Files:**
- Modify: `src/index.ts`
- Create: `src/__tests__/ghost-project/schema.ghost.ts`
- Create: `src/__tests__/ghost-project/ghost-project.test.ts`

**Interfaces:**
- Consumes: every function from Tasks 3–7.
- Produces: the final public export surface, and an end-to-end stress test exercising all of it together.

- [ ] **Step 1: Update `src/index.ts`**

```ts
export { toValidator } from './to-validator';
export { toAsyncValidator } from './to-async-validator';
export { toGroupValidator, toAsyncGroupValidator } from './to-group-validator';
export { withDebounce } from './with-debounce';
export { toFormGroup } from './to-form-group';
export type { ToFormGroupOptions } from './to-form-group';
export { getTypedValue } from './get-typed-value';
export { bindFileInput } from './bind-file-input';
export { refreshLocale } from './refresh-locale';
```

- [ ] **Step 2: Write the failing ghost-project schema**

```ts
// src/__tests__/ghost-project/schema.ghost.ts
import { object, string, number, boolean, array, file, image, type ObjectSchema } from 'vali-valid';

export function makeGhostSchema() {
  return object({
    firstName: string().min(1),
    lastName: string().min(1),
    email: string().email(),
    department: string().default('engineering'),
    country: string(),
    state: string().when('country', { is: 'US', then: string().min(1, 'State required for US') }),
    manager: object({ name: string().min(1), email: string().email() }),
    certifications: array(string()),
    emergencyContacts: array(object({ name: string().min(1), phone: string().min(1) })),
    agreedToPolicy: boolean(),
    resume: file().maxSize(5_000_000),
    avatar: image().minDimensions(1, 1),
    notes: string(),
  });
}

type GhostForm = ReturnType<typeof makeGhostSchema>['_output'];

export function makeGhostInitial(overrides: Partial<GhostForm> = {}): Partial<GhostForm> {
  return {
    firstName: 'Jane',
    lastName: 'Doe',
    email: 'jane@example.com',
    country: 'US',
    state: 'CA',
    manager: { name: 'Boss', email: 'boss@example.com' },
    certifications: ['AWS'],
    emergencyContacts: [{ name: 'Partner', phone: '+10000000000' }],
    agreedToPolicy: true,
    notes: '',
    ...overrides,
  };
}
```

Note: `resume`/`avatar` are intentionally left out of `makeGhostInitial`'s defaults — `vv.file()`/`vv.image()` schemas validate `FileLike`-shaped values, not plain strings, and the stress test below sets them explicitly per-case.

- [ ] **Step 3: Write the failing stress test**

```ts
// src/__tests__/ghost-project/ghost-project.test.ts
import { describe, it, expect } from 'vitest';
import { FormBuilder, FormArray, FormGroup } from '@angular/forms';
import { toFormGroup } from '../../to-form-group';
import { toValidator } from '../../to-validator';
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

  it('resolves the .when() dependency (state required only when country is US)', () => {
    const schema = makeGhostSchema();
    const form = toFormGroup(fb, schema, { initial: makeGhostInitial({ country: 'US', state: '' }) });
    form.updateValueAndValidity();
    expect(form.get('state')!.errors).toEqual({ valiValid: ['State required for US'] });

    form.get('country')!.setValue('CA');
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

  it('getTypedValue returns a fully typed, re-validated snapshot at submit time', () => {
    const schema = makeGhostSchema();
    const initial = makeGhostInitial();
    const form = toFormGroup(fb, schema, { initial });
    const result = getTypedValue(form, schema);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.firstName).toBe('Jane');
      expect(result.data.department).toBe('engineering');
    }
  });

  it('mass interaction — 50 field updates across nested controls stay consistent', () => {
    const schema = makeGhostSchema();
    const form = toFormGroup(fb, schema, { initial: makeGhostInitial() });
    for (let i = 0; i < 50; i++) {
      form.get('email')!.setValue(i % 2 === 0 ? 'good@example.com' : 'bad');
      if (i % 2 === 0) expect(form.get('email')!.errors).toBeNull();
      else expect(form.get('email')!.errors).toEqual({ valiValid: expect.any(Array) });
    }
  });
});
```

- [ ] **Step 4: Run to verify it fails, then implement any gaps it surfaces**

Run: `npx vitest run src/__tests__/ghost-project/ghost-project.test.ts`
Expected: first run may reveal integration gaps between Tasks 3–7 that unit tests in isolation didn't catch (e.g. a field schema's `.shape` access pattern, or a `FileSchema`/`ImageSchema` instance not satisfying `isObjectSchema`/`isArraySchema` correctly in `to-form-group.ts`). Fix forward in the already-created files from Tasks 3–7 — do not create new files for this. Re-run until green.

- [ ] **Step 5: Run the full suite + typecheck**

Run: `npx vitest run && npx tsc --noEmit`
Expected: every test file in the repo passes; typecheck is clean (no remaining v3 API references anywhere).

- [ ] **Step 6: Commit**

```bash
git add src/index.ts src/__tests__/ghost-project/
git commit -m "test: ghost-project stress suite — 13-field schema against the full v4 adapter"
```

---

### Task 9: Package metadata — version, CHANGELOG, README, release checklist

**Files:**
- Modify: `package.json`
- Create: `CHANGELOG.md`
- Modify: `README.md` (full rewrite)
- Create: `docs/RELEASE_CHECKLIST.md`

**Interfaces:** none — documentation and metadata only.

- [ ] **Step 1: Bump the version**

In `package.json`, change `"version": "1.0.3"` to `"version": "2.0.0"`. Also update the top-level `"description"` field, which still says "use `rule()` builders":

```json
  "description": "Angular adapter for vali-valid — cross-field validation, nested FormGroup/FormArray construction, and typed submit snapshots on top of Reactive Forms (ValidatorFn/AsyncValidatorFn)",
```

- [ ] **Step 2: Write `CHANGELOG.md`**

```markdown
# Changelog

All notable changes to this project are documented here. Format based on
[Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

## [2.0.0] — 2026-10-21

### Breaking

- `vali-valid` v3's `rule()`/`RuleBuilder`/`ValiValid` engine is gone — every function now takes
  a `vali-valid` v4 `Schema` (e.g. `vv.string().email()`) instead of a `rule()` builder.
- `toFormGroup()`'s signature changed completely: it now takes a single `vv.object({...})` schema
  instead of a per-field config map, and derives initial values, nested structure, and validation
  entirely from it.
- `toFormGroup()` no longer attaches a `ValidatorFn`/`AsyncValidatorFn` to each individual
  `FormControl` — it attaches exactly one validator at the `FormGroup` level instead (see
  `toGroupValidator`). This is a deliberate correctness fix, not a regression: `.when()` needs
  sibling context that a per-field validator never had.
- Minimum `vali-valid` peer version is now `>=4.3.0` (was `>=3.0.0`).

### Added

- `toGroupValidator()` / `toAsyncGroupValidator()` — cross-field validation at the `FormGroup`
  level, distributing each field's errors to its own control automatically.
- `toFormGroup()` now builds nested `FormGroup`/`FormArray` recursively for nested
  `vv.object()`/`vv.array()` fields, and seeds `initial` from a field's `.default()` when no
  explicit initial value is given.
- `getTypedValue()` — re-validates the form's current value at submit time and returns a typed,
  validated snapshot instead of the raw `form.value`.
- `bindFileInput()` — small helper for wiring `<input type="file">`, which Angular cannot bind in
  both directions via `formControlName`.
- `toValidator()`/`toGroupValidator()` now throw a clear error at setup time if given a schema
  with async rules, instead of letting the underlying `safeParse()` throw later inside Angular's
  change-detection cycle.

### Unchanged

- `withDebounce()` and `refreshLocale()` — same behavior, same signatures.
```

- [ ] **Step 3: Rewrite `README.md`**

Before writing any example into the README, write it into a throwaway `.ts` file, run it against the real installed `vali-valid`/`@angular/forms` packages (a plain Vitest file is fine — no component mount needed, this adapter never touches the DOM), confirm it compiles and behaves as described, then delete the throwaway file. Do this for every code block below.

Structure: Quick start (`toFormGroup` + a template snippet) → cross-field validation (`.when()` + `toGroupValidator`) → nested forms (`vv.object()`/`vv.array()` → `FormGroup`/`FormArray`) → async validation + `withDebounce` → file/image gotchas (the 4 points from spec section 3: always-async `vv.image()`, the setup-time guard, `bindFileInput`, SSR note with an `isPlatformBrowser` guard example) → `getTypedValue` at submit → `refreshLocale` → full options reference table for `toFormGroup`.

- [ ] **Step 4: Write `docs/RELEASE_CHECKLIST.md`**

```markdown
# Release checklist

1. Publish `vali-valid` (the core package) to npm first — this adapter's `peerDependencies`
   requires `>=4.3.0`, and a user installing this package needs a matching core version
   available on the registry.
2. In `package.json`, change `devDependencies.vali-valid` from `"file:../Vali-Valid"` to the
   real published semver range (e.g. `"^4.3.0"`).
3. Run `npm install` to pick up the real published package, then re-run the full gate:
   `npx tsc --noEmit && npm run test:coverage && npm run build`.
4. `npm publish`.
5. Revert `devDependencies.vali-valid` back to `"file:../Vali-Valid"` for local development.
```

- [ ] **Step 5: Run the full gate once more**

Run: `npx tsc --noEmit && npm run test:coverage && npm run build`
Expected: typecheck clean, all tests pass, coverage ≥95%/95%/90%/95% (lines/functions/branches/statements), build succeeds.

- [ ] **Step 6: Commit**

```bash
git add package.json CHANGELOG.md README.md docs/RELEASE_CHECKLIST.md
git commit -m "chore(release): v2.0.0 — CHANGELOG, README rewrite, release checklist"
```

---

### Task 10: Final gate, review, and local merge to `main`

**Files:** none (verification + review only)

**Interfaces:** none — this task consumes everything built in Tasks 1–9 and produces no new code.

- [ ] **Step 1: Full gate**

```bash
npx tsc --noEmit
npm run test:coverage
npm run build
```
Expected: all three PASS. Coverage ≥95%/95%/90%/95% (lines/functions/branches/statements).

- [ ] **Step 2: Dispatch `typescript-reviewer` and `silent-failure-hunter` in parallel**

Brief each on: `src/internal/distribute-errors.ts`, `src/to-group-validator.ts`, `src/to-form-group.ts` (the highest-risk files — error-distribution correctness and recursive structure-building). Ask `silent-failure-hunter` specifically to verify, by tracing actual code, not re-deriving the design:
- Does `toGroupValidator`/`toAsyncGroupValidator` ever fully overwrite a control's `errors`, wiping out a non-`valiValid` error another validator set independently? (Must only ever touch the `valiValid` key — see Global Constraints.)
- Does `distributeErrors` correctly convert `.flatten()`'s `[n]` bracket syntax to Angular's dot-index `form.get()` syntax for every nested array case, not just depth 1?
- Does a root-level (path-less) `.refine()` error ever get silently dropped, or does it always surface on `form.errors`?
- Does `toFormGroup` ever attach a per-field validator in addition to the group-level one (the exact redundancy/race this design was built to avoid)?
- Does the async guard (`toValidator`/`toGroupValidator` throwing on `_hasAsync`) actually run at construction time, not inside the returned function?

- [ ] **Step 3: Apply every finding, re-test**

For each finding: fix it, add a regression test in the file closest to where the bug lives,
re-run the full gate from Step 1 until green.

- [ ] **Step 4: Merge to `main` locally — no push**

```bash
git checkout main
git merge --ff-only release/2.0.0
```
If the merge isn't a fast-forward, stop and investigate rather than force anything.

- [ ] **Step 5: Verify `release/2.0.0` still exists**

```bash
git branch
```
Confirm `release/2.0.0` is listed — it must NOT be deleted (reserved for the future publish PR, same convention as `vali-valid-react`/`vali-valid-svelte`/`vali-valid-vue`).
