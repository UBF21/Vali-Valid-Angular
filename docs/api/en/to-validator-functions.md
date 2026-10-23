# `toValidator` / `toAsyncValidator` / `toGroupValidator` / `toAsyncGroupValidator`

Low-level bridge functions. `toFormGroup()` uses all four of these internally — reach for them
directly only when you're building a `FormGroup`/`FormControl` by hand instead of through
`toFormGroup()`.

---

## `toValidator(schema, options?)`

```ts
function toValidator(schema: Schema<unknown, any>, options?: ParseOptions): ValidatorFn
```

Converts a single-field `vali-valid` schema into a sync Angular `ValidatorFn`.

- **Throws immediately** (at setup time, not inside the returned function) if `schema._hasAsync`
  is `true` — use `toAsyncValidator()` instead. This surfaces the mistake where you build the
  form, not buried inside Angular's change-detection cycle.
- On failure, returns `{ valiValid: string[] }` — the field's own flattened messages
  (`result.error.flatten()['']`), or every message in the flattened result if there's no
  root-level key.
- `options` (e.g. `{ ruleSets: [...] }`) is forwarded as-is to `schema.safeParse()`.

```ts
this.form = this.fb.group({
  email: ['', toValidator(vv.string().required().email())],
});
```

---

## `toAsyncValidator(schema, options?)`

```ts
function toAsyncValidator(schema: Schema<unknown, any>, options?: ParseOptions): AsyncValidatorFn
```

Async counterpart of `toValidator()` — use for any schema with async rules
(`.refine(async fn)`, `vv.image()`'s dimension checks, etc.). Does not throw regardless of
whether the schema is actually async-wide; same `{ valiValid: string[] }` error shape on failure.

```ts
this.form = this.fb.group({
  username: [
    '',
    [],
    [withDebounce(toAsyncValidator(vv.string().min(3).refine(checkAvailable, 'Username taken')))],
  ],
});
```

---

## `toGroupValidator(schema, options?, onlyPaths?)`

```ts
function toGroupValidator<S extends Shape>(
  schema: ObjectSchema<S>,
  options?: ParseOptions,
  onlyPaths?: ReadonlySet<string>,
): ValidatorFn
```

Converts a `vv.object({...})` into a sync group-level `ValidatorFn` for a `FormGroup`. Runs the
whole object through `schema.safeParse(form.getRawValue(), options)` — with full sibling
context, so `.when()` resolves correctly — and distributes each field's errors onto its own
control via `control.setErrors()`. A root-level `.refine()` error (no field path) becomes the
`FormGroup`'s own `{ valiValid: [...] }` error instead of any individual control's.

- Throws immediately if `schema._hasAsync` — use `toAsyncGroupValidator()` instead.
- `onlyPaths`, when given, restricts which Angular dot-paths this validator is allowed to write
  to via `setErrors()` — every control whose path isn't in the set is left untouched. This is how
  `toFormGroup()` stops its group validator from ever overwriting a field that already has its
  own independent per-field validator (see
  [../../guides/en/architecture.md](../../guides/en/architecture.md)). Omit it for the original
  full-distribution behavior (every standalone direct use of this function).

```ts
const schema = vv.object({
  country: vv.string(),
  state: vv.string().when('country', { is: 'US', then: vv.string().min(1, 'State is required') }),
});

const form = new FormBuilder().group(
  { country: ['US'], state: [''] },
  { validators: [toGroupValidator(schema)] },
);
// form.get('state')!.errors -> { valiValid: ['State is required'] }
```

---

## `toAsyncGroupValidator(schema, options?, onlyPaths?)`

```ts
function toAsyncGroupValidator<S extends Shape>(
  schema: ObjectSchema<S>,
  options?: ParseOptions,
  onlyPaths?: ReadonlySet<string>,
): AsyncValidatorFn
```

Async counterpart of `toGroupValidator()` — same distribution logic, via
`schema.safeParseAsync(form.getRawValue(), options)`. Use whenever the object schema (or any
field inside it) has async rules anywhere.
