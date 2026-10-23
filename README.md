# vali-valid-angular

Angular adapter for [vali-valid](https://www.npmjs.com/package/vali-valid) v4 — builds Angular
Reactive Forms (`FormGroup`/`FormArray`/`FormControl`) straight from a `vv.object({...})` schema,
with cross-field validation, nested forms, async rules, and a typed submit snapshot.

> **v2.0.0 is a breaking rewrite.** v1.x wrapped `vali-valid` v3's `rule()` builder. v2 wraps
> `vali-valid` v4 schemas (`vv.string()`, `vv.object()`, ...) instead. See `CHANGELOG.md`.

---

## Installation

```bash
npm install vali-valid vali-valid-angular
```

> **Note:** `vali-valid` must be version **≥ 4.3.0**.

---

## Quick start — `toFormGroup()`

`toFormGroup()` is the main entry point. Give it a `FormBuilder` and a single `vv.object({...})`
schema and it builds the whole `FormGroup` for you: one control per field, nested
`FormGroup`/`FormArray` for nested schemas, initial values seeded from `.default()`, and exactly
one validator attached at the group level.

```ts
import { Component, OnInit } from '@angular/core';
import { FormBuilder, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { vv } from 'vali-valid';
import { toFormGroup, getTypedValue } from 'vali-valid-angular';

const schema = vv.object({
  email: vv.string().email(),
  password: vv.string().min(8),
});

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ReactiveFormsModule],
  template: `
    <form [formGroup]="form" (ngSubmit)="onSubmit()">
      <input formControlName="email" type="email" />
      <input formControlName="password" type="password" />
      <button type="submit" [disabled]="form.invalid">Log in</button>
    </form>
  `,
})
export class LoginComponent implements OnInit {
  form!: FormGroup;

  constructor(private fb: FormBuilder) {}

  ngOnInit(): void {
    this.form = toFormGroup(this.fb, schema);
  }

  onSubmit(): void {
    const result = getTypedValue(this.form, schema);
    if (result.success) {
      console.log(result.data); // { email: string; password: string }, already validated
    }
  }
}
```

Displaying errors in the template: every field-level failure is stored under the `valiValid` key
as a string array.

```html
<input formControlName="email" type="email" />
<div *ngIf="form.get('email')?.errors?.['valiValid'] as errs">
  <p *ngFor="let msg of errs">{{ msg }}</p>
</div>
```

---

## Non-blocking warnings — `getFieldWarnings()`

A `'warning'`/`'info'`-severity check (`.refine(fn, msg, { severity: 'warning' })`) never fails
`safeParse()` — Angular's own `ValidatorFn`/`AsyncValidatorFn` has no concept of "non-blocking":
a control is either `VALID` or has `.errors`, so there's no clean way to thread a warning through
the reactive-forms validator pipeline itself without it becoming indistinguishable from a real
blocking error. `getFieldWarnings()` is a standalone function you call manually instead — e.g. on
`valueChanges` — mirroring `getFieldMeta()`/`validateArrayItem()`.

```ts
import { vv } from 'vali-valid';
import { getFieldWarnings } from 'vali-valid-angular';

const schema = vv.object({
  password: vv.string().refine((v) => /[A-Z]/.test(v), 'Weak password (no uppercase)', { severity: 'warning' }),
});

this.form.get('password')!.valueChanges.subscribe((value) => {
  this.passwordWarnings = getFieldWarnings(schema, 'password', value, this.form.getRawValue());
});
```

Use `getFieldWarningsAsync()` for an item/field schema with async rules.

---

## Cross-field validation — `.when()` + `toGroupValidator()`

`toFormGroup()` already wires this up for you — see "Which validator does each field get?"
below for exactly which fields go through the group validator vs. their own per-field one. Use
`toGroupValidator()` directly only when you're building the `FormGroup` by hand instead of
through `toFormGroup()`.

```ts
import { FormBuilder } from '@angular/forms';
import { vv } from 'vali-valid';
import { toGroupValidator } from 'vali-valid-angular';

const schema = vv.object({
  country: vv.string(),
  state: vv.string().when('country', { is: 'US', then: vv.string().min(1, 'State is required') }),
});

const form = new FormBuilder().group(
  { country: ['US'], state: [''] },
  { validators: [toGroupValidator(schema)] },
);
// form.get('state').errors -> { valiValid: ['State is required'] }
```

A root-level `.refine()` (no field path) becomes the `FormGroup`'s own error instead of any
control's:

```ts
const schema = vv
  .object({ start: vv.string(), end: vv.string() })
  .refine((v) => v.end > v.start, 'end must be after start');

// form.errors -> { valiValid: ['end must be after start'] }
// form.get('start').errors / form.get('end').errors -> null
```

Use `toAsyncGroupValidator()` instead when the object schema (or any of its fields) has async
rules — see "File & image gotchas" below for why this split exists.

### Which validator does each field get?

`.when()` needs to see sibling values to decide which branch applies. A validator attached to a
single `FormControl` never gets that context — only a whole-object parse does. So `toFormGroup()`
decides, per field, whether it's safe to validate that field in isolation ("provably context-free")
or whether it must be routed to the shared group validator instead ("group-owned"):

- **Group-owned — no per-field validator at all.** A field is group-owned if it uses `.when()` on
  itself, OR if it carries a hand-rolled `.superRefine()` check anywhere in its own chain. The
  `.superRefine()` case is deliberately conservative: unlike `.refine()` (which never receives
  `ctx` and so is provably incapable of reading siblings), `.superRefine()`'s callback *does*
  receive a `ctx` that can read `ctx.parent` — i.e. it's a manual, hand-rolled equivalent of
  `.when()`. Since there's no way to tell from the outside whether a given `.superRefine()` actually
  reads `ctx.parent`, every `.superRefine()` check is treated as if it might, and routed to the
  group validator. These fields are owned entirely by one validator attached at the `FormGroup`
  (or nested `FormGroup`/`FormArray`, for a group-owned field inside a nested object/array) level,
  which re-parses the whole object/sub-object every time anything in it changes.
- **Provably context-free — gets its own container validator.** A nested `vv.object()` or
  `vv.array()` field whose own checks are all `.refine()`-based (never `.superRefine()`) is safe to
  validate in isolation — it gets a dedicated per-field `ValidatorFn`/`AsyncValidatorFn` that parses
  just that sub-tree, including the container's own checks (`.refine()` on the object/array itself,
  or an array's built-in own-length checks like `.min()`/`.max()`/`.length()`/`arrayUnique()`).
  Earlier versions of this adapter only attached the container validator to nested objects — an
  array's own checks (e.g. `vv.array(x).min(2)`) silently never ran as a live `ValidatorFn`/
  `AsyncValidatorFn` (only caught later, at `getTypedValue()` submit time). This is fixed: arrays get
  the same container-validator treatment as nested objects.
- **Every other field** (the common case — plain leaf fields with no `.when()`/`.superRefine()`)
  gets its own real per-field `ValidatorFn`/`AsyncValidatorFn` (`toValidator`/`toAsyncValidator`
  under the hood) — exactly how plain Reactive Forms normally works, with no group validator
  involved at all. A schema made entirely of these fields (no `.when()`, no `.superRefine()`
  anywhere) gets **no group-level validator whatsoever** — `form.validator`/`form.asyncValidator`
  are both `null`, and every field validates and re-validates purely on its own.

**Why this split, and not "one validator for everything" (which this library shipped with
initially):** Angular's own Reactive Forms engine refuses to run a `FormGroup`'s *async* validator
whenever any descendant control already reports `INVALID` status
(`AbstractControl._calculateStatus()` — not something this library can opt out of). The original
one-validator-for-everything design used `setErrors()` to push every field's result onto its own
control from a single group validator. That's correct for `.when()`, but for an ordinary
independent field (e.g. an async "username taken" check) it meant: the moment ANY other field in
the form was invalid — an empty required field on initial load, the normal starting state of most
real forms — Angular stopped calling the group's async validator at all, so the independent async
field's own check never ran again until every sibling became valid first. Splitting validation so
independent fields get their own native per-field validator removes this failure mode for them
entirely, since each field's own status is now recomputed by Angular directly from that field's
own validator on every change to *that field*, independent of any sibling.

**Residual limitation, by design, not fully fixable:** a `.when()` field (or any field/container
carrying a `.superRefine()` check) still goes through the shared group validator, and that group
validator is still subject to the same Angular engine rule above — so its async check (if it has
one) can still be delayed/skipped while a *different*, independent field is mid-invalid. This is
narrower than the original bug (it only affects `.when()`/`.superRefine()` fields specifically, not
every field in the form) and is intrinsic to needing whole-object context in the first place —
there is no way to give such a field its own isolated, self-healing validator without losing the
sibling context it might need to be correct.

```ts
const schema = vv.object({
  email: vv.string().email(),                                    // independent — own validator
  username: vv.string().refine(checkTaken, 'Username taken'),    // independent — own async validator
  country: vv.string(),                                          // independent — own validator
  state: vv.string().when('country', { is: 'US', then: vv.string().min(1) }), // .when() — group-owned
});

const form = toFormGroup(fb, schema);
form.get('email')!.validator;      // function
form.get('username')!.asyncValidator; // function
form.get('country')!.validator;    // function
form.get('state')!.validator;      // null — owned by the group validator instead
```

---

## Nested forms — `vv.object()` / `vv.array()`

`toFormGroup()` recurses: a nested `vv.object()` field becomes a nested `FormGroup`, a
`vv.array()` field becomes a `FormArray` (of `FormGroup`s if the array's item is itself an
object, of plain `FormControl`s otherwise).

```ts
const schema = vv.object({
  address: vv.object({ zip: vv.string() }),
  contacts: vv.array(vv.object({ name: vv.string() })),
});

const form = toFormGroup(fb, schema, { initial: { contacts: [{ name: 'Ana' }] } });

form.get('address.zip');       // FormControl
(form.get('contacts') as FormArray).at(0); // FormGroup
form.get('contacts.0.name')!.value;        // 'Ana'
```

The cross-field validator attached by `toFormGroup()` sees the whole tree, so `.when()`/`.refine()`
inside a nested object still resolves against the right siblings.

---

## Async validation + `withDebounce()`

Any schema with an async rule (`.refine(async ...)`, `.refine(async ...)` inside `.when()`, or
`vv.image()`'s dimension checks) must go through the `Async*` counterpart —
`toAsyncValidator()`/`toAsyncGroupValidator()` — never `toValidator()`/`toGroupValidator()`. The
sync functions throw immediately, at setup time, if the schema is async-wide; see the next section
for why that's deliberate.

```ts
import { toAsyncValidator, withDebounce } from 'vali-valid-angular';

const usernameSchema = vv
  .string()
  .min(1)
  .refine(async (v) => !(await api.isTaken(v)), 'Username is already taken.');

this.form = this.fb.group({
  username: [
    '',
    [],
    [withDebounce(toAsyncValidator(usernameSchema), 300)], // waits 300ms of inactivity before calling the API
  ],
});
```

`withDebounce()` returns an `AsyncValidatorFn`, so it drops straight into a control's
`asyncValidators` array exactly like any other one. The default delay is 300ms.

---

## File & image gotchas

1. **`vv.image()`'s dimension checks are always async.** `.minDimensions()`, `.maxDimensions()`,
   `.dimensions()`, and `.aspectRatio()` all read the file's bytes to determine pixel size, so
   they're async rules by construction — there's no sync variant.
2. **That makes the whole field async, even if you only added a sync check.** `vv.image()` extends
   `vv.file()`, so combining an image dimension check with a sync check like `.maxSize()` still
   makes the *field* async-wide (one async rule anywhere in a schema makes `schema._hasAsync`
   true for the whole schema):

   ```ts
   const avatarSchema = vv.image().maxSize(2 * 1024 * 1024).minDimensions(200, 200);

   toValidator(avatarSchema);      // throws: "use toAsyncValidator() instead"
   toAsyncValidator(avatarSchema); // correct
   ```

   This throw is intentional — it catches the mistake at form-construction time instead of a raw
   `safeParse()` error surfacing later, inside Angular's change-detection cycle.
3. **`bindFileInput()` wires `<input type="file">` into a `FormControl`.** Angular can't bind a
   file input in both directions via `formControlName`, so every consumer otherwise repeats this
   wiring by hand:

   ```html
   <input type="file" (change)="bindFileInput($event, form.controls['avatar'])" />
   ```

   ```ts
   import { bindFileInput } from 'vali-valid-angular';
   // template calls bindFileInput(event, control) directly, or wrap it in a component method
   ```

4. **SSR note.** `vv.image()`'s dimension checks read file bytes via `arrayBuffer()`/`FileReader`,
   which don't exist on the server. Guard any code path that constructs or validates an image
   field so it only runs in the browser:

   ```ts
   import { Component, Inject, PLATFORM_ID } from '@angular/core';
   import { isPlatformBrowser } from '@angular/common';

   export class AvatarFormComponent {
     constructor(@Inject(PLATFORM_ID) private platformId: object) {}

     ngOnInit(): void {
       if (!isPlatformBrowser(this.platformId)) return; // skip image-schema setup during SSR
       this.form = toFormGroup(this.fb, vv.object({ avatar: vv.image().minDimensions(200, 200) }));
     }
   }
   ```

---

## `getTypedValue()` at submit time

Angular's `form.value`/`form.getRawValue()` is always loosely typed and never re-validated.
`getTypedValue()` re-runs `schema.safeParse()` against `form.getRawValue()` (so disabled controls
are included) and returns a typed, validated `SafeParseResult<T>`.

```ts
onSubmit(): void {
  const result = getTypedValue(this.form, schema);
  if (result.success) {
    this.api.save(result.data); // fully typed, guaranteed valid
  }
}
```

**`.nullable()` vs `.default()` — a real nuance worth knowing.** Angular normalizes a control's
raw value to `null` in cases where you might expect `undefined` (an untouched or explicitly
cleared control). `getTypedValue()` tells these two cases apart per field:

- A field with `.default('guest')` and a raw value of `null` gets the default substituted —
  `getTypedValue()` treats that `null` as "nothing was provided" for that field.
- A plain `.nullable()` field (no default) keeps its literal `null` — it's a valid value on its
  own, not a stand-in for "missing".

`toValidator()`/`toGroupValidator()`'s setup-time async guard applies here too: if `schema` has
async rules anywhere, `getTypedValue()` throws and tells you to call `schema.safeParseAsync(form.getRawValue())`
directly instead — `getTypedValue()` itself is sync-only.

---

## `refreshLocale()` — switch language and update errors instantly

Angular's `ValidatorFn` only re-runs when a control's value changes. Calling `vali-valid`'s
`setLocale()` alone won't update already-shown error messages until the user types something.
`refreshLocale()` sets the locale and force-reruns every control's validator in one call:

```ts
import { refreshLocale } from 'vali-valid-angular';

switchLocale(locale: string): void {
  refreshLocale(locale, this.form); // sets the global locale AND refreshes every control's errors
}
```

---

## `toFormGroup()` options reference

```ts
toFormGroup(fb: FormBuilder, schema: ObjectSchema<Shape>, options?: ToFormGroupOptions): FormGroup
```

| Option | Type | Default | Description |
|---|---|---|---|
| `initial` | `Partial<T>` | `{}` | Explicit initial values, keyed by field. Wins over a field's own `.default()`. |
| `criteriaMode` | `'first' \| 'all'` | schema/engine default | Passed straight through to `schema.safeParse()`/`safeParseAsync()` on every validation run. |
| `locale` | `Locale` (`'en' \| 'es' \| 'pt' \| 'fr' \| 'de'`) | global locale | Locale used for this form's error messages, independent of the global `setLocale()` value. |
| `ruleSets` | `string[]` | all checks run | Restricts validation to only `.refine()`/`.superRefine()` checks tagged with a matching `{ ruleSet: '...' }` (untagged checks always run). Threaded into the group-level validator this function attaches — see "Known limitation" note below. |

---

## API reference

| Export | Type | Description |
|---|---|---|
| `toFormGroup(fb, schema, options?)` | `FormGroup` | Builds a full (possibly nested) `FormGroup` from one `vv.object()` schema. |
| `toValidator(schema)` | `ValidatorFn` | Single-field sync validator. Throws at setup time if `schema` is async. |
| `toAsyncValidator(schema)` | `AsyncValidatorFn` | Single-field async validator. |
| `toGroupValidator(schema, options?)` | `ValidatorFn` | Cross-field sync validator for a `FormGroup`. Throws at setup time if `schema` is async. |
| `toAsyncGroupValidator(schema, options?)` | `AsyncValidatorFn` | Cross-field async validator for a `FormGroup`. |
| `getTypedValue(form, schema)` | `SafeParseResult<T>` | Re-validates `form.getRawValue()` at submit time; typed result. |
| `bindFileInput(event, control)` | `void` | Wires an `<input type="file">`'s `(change)` event into a `FormControl`. |
| `withDebounce(validator, delayMs?)` | `AsyncValidatorFn` | Debounces an `AsyncValidatorFn` (default 300ms). |
| `refreshLocale(locale, form)` | `void` | Sets the vali-valid locale and re-runs every control's validator. |
| `getFieldMeta(schema, field)` | `Record<string, unknown> \| undefined` | Reads back a field's `.meta({...})` data (label/placeholder/widget/etc.) for auto-rendering. |
| `validateArrayItem(schema, field, value, options?)` | `string[] \| null` | Validates one array element against its item schema in isolation — e.g. live feedback before pushing it into a `FormArray`. Throws if `field` isn't a `vv.array()` field. |
| `validateArrayItemAsync(schema, field, value, options?)` | `Promise<string[] \| null>` | Async counterpart of `validateArrayItem()`. |
| `getFieldWarnings(schema, field, value, allData, options?)` | `string[]` | Re-parses `{ ...allData, [field]: value }` and returns only `field`'s non-blocking (`'warning'`/`'info'`-severity) messages — never `null`. |
| `getFieldWarningsAsync(schema, field, value, allData, options?)` | `Promise<string[]>` | Async counterpart of `getFieldWarnings()`. |
| `ToFormGroupOptions<T>` | interface | Options object for `toFormGroup()` — see the table above. |

---

## Requirements

| Peer dependency | Minimum version |
|---|---|
| `vali-valid` | `4.7.2` |
| `@angular/forms` | `15.0.0` |
| `@angular/common` | `15.0.0` |
| `@angular/core` | `15.0.0` |

---

## License

MIT
