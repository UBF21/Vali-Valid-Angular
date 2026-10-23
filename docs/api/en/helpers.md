# Helpers

## `getTypedValue(form, schema, options?)`

```ts
function getTypedValue<S extends Shape, T = ObjectSchema<S>['_output']>(
  form: FormGroup,
  schema: ObjectSchema<S>,
  options?: ParseOptions,
): SafeParseResult<T>
```

Re-validates the form's current value against `schema` at submit time and returns the typed,
validated result — never the raw, loosely-typed `form.value`. Uses `form.getRawValue()`, so
**disabled controls are included**. Any `.default()`/coercion the schema applies is reflected in
`.data` on success.

- **Pass the same `options` (especially `ruleSets`) given to `toFormGroup()` for this form** —
  otherwise this re-validates with every check unconditionally, which can resurface a check a
  multi-step wizard deliberately excluded from its inline validation. See
  [../../guides/en/rulesets-wizards.md](../../guides/en/rulesets-wizards.md).
- Throws if `schema._hasAsync` — this function is sync-only by design; call
  `schema.safeParseAsync(form.getRawValue())` directly instead for an async-wide schema.
- Normalizes a top-level field's raw `null` back to `undefined` before parsing, but **only** when
  that field's own schema accepts `undefined` (i.e. it has a `.default()` or is `.optional()`).
  This exists because Angular's `FormControl` normalizes an untouched/`undefined` initial value
  to `null`, while `vali-valid`'s `.default()` only substitutes on an actual `undefined` input —
  without this, a default-bearing field left untouched would fail validation instead of falling
  back to its default. A bare `.nullable()` field (no default) keeps its literal `null` — it's
  treated as a real value, not a stand-in for "missing".

```ts
onSubmit(): void {
  const result = getTypedValue(this.form, this.schema);
  if (result.success) this.api.save(result.data); // fully typed, already validated
}
```

---

## `getFieldWarnings(schema, field, value, allData, options?)` / `getFieldWarningsAsync(...)`

```ts
function getFieldWarnings<S extends Shape>(
  schema: ObjectSchema<S>,
  field: keyof S,
  value: unknown,
  allData: Record<string, unknown>,
  options?: ParseOptions,
): string[] // never null

function getFieldWarningsAsync<S extends Shape>(/* same params */): Promise<string[]>
```

Re-parses `{ ...allData, [field]: value }` against `schema` and returns only `field`'s
non-blocking (`'warning'`/`'info'`-severity) messages — never its blocking errors. Standalone
because Angular's `ValidatorFn`/`.errors` has no non-blocking concept (see
[../../guides/en/warnings.md](../../guides/en/warnings.md)). Returns `[]`, never `null`, when the
field has no warnings, so callers can unconditionally render the result.

```ts
this.form.get('password')!.valueChanges.subscribe((value) => {
  this.passwordWarnings = getFieldWarnings(schema, 'password', value, this.form.getRawValue());
});
```

---

## `getFieldMeta(schema, field)`

```ts
function getFieldMeta<S extends Shape>(
  schema: ObjectSchema<S>,
  field: keyof S,
): Record<string, unknown> | undefined
```

Reads back whatever was passed to `field`'s `.meta({...})` call (e.g.
`.meta({ label: 'Email', widget: 'email' })` → `{ label: 'Email', widget: 'email' }`), so a
template can auto-render a label/placeholder/widget without reaching into `schema.shape`'s
internal `_metaInfo` directly.

```ts
const schema = vv.object({ email: vv.string().email().meta({ label: 'Email' }) });
getFieldMeta(schema, 'email'); // { label: 'Email' }
```

---

## `validateArrayItem(schema, field, value, options?)` / `validateArrayItemAsync(...)`

```ts
function validateArrayItem<S extends Shape>(
  schema: ObjectSchema<S>,
  field: keyof S,
  value: unknown,
  options?: ParseOptions,
): string[] | null

function validateArrayItemAsync<S extends Shape>(/* same params */): Promise<string[] | null>
```

Validates one array element against `field`'s **item** schema in isolation — e.g. live feedback
on an "add tag" input before it's pushed into the `FormArray` — without re-running the whole
array's own checks (`.min()`/`.max()`/`.arrayUnique()`/etc.), which only make sense once the item
is actually in the array. Throws if `field` isn't a `vv.array()` field on `schema`. See
[../../guides/en/array-fields.md](../../guides/en/array-fields.md).

---

## `withDebounce(validator, delayMs?)`

```ts
function withDebounce(validator: AsyncValidatorFn, delayMs = 300): AsyncValidatorFn
```

Wraps an `AsyncValidatorFn` with a debounce delay (default 300ms) before it's invoked — use with
`toAsyncValidator()`/`toAsyncGroupValidator()` whenever the async check makes an HTTP request, so
it doesn't fire on every keystroke.

```ts
asyncValidators: [withDebounce(toAsyncValidator(usernameSchema), 300)]
```

---

## `refreshLocale(locale, form)`

```ts
function refreshLocale(locale: string, form: FormGroup): void
```

Sets the `vali-valid` global locale (via `vali-valid`'s own `setLocale()`) **and** force-reruns
every control's validator in `form` so already-shown error messages update immediately —
Angular's `ValidatorFn` only re-executes when a control's value changes, so calling
`setLocale()` alone would leave stale-language messages on screen until the user types something.

```ts
switchLocale(locale: string): void {
  refreshLocale(locale, this.form);
}
```

---

## `bindFileInput(event, control)`

```ts
function bindFileInput(event: Event, control: FormControl): void
```

Reads the selected file off a native `(change)` event and writes it into `control`, then marks
the control dirty. Angular's `<input type="file">` can't be bound in both directions via
`formControlName`, so every consumer otherwise repeats this exact wiring by hand.

```html
<input type="file" (change)="bindFileInput($event, form.controls['avatar'])" />
```
