# `toFormGroup`

The main entry point of this package. Builds a whole (possibly nested) typed Angular `FormGroup`
from a single `vv.object({...})` schema.

```ts
function toFormGroup<S extends Shape, T = ObjectSchema<S>['_output']>(
  fb: FormBuilder,
  schema: ObjectSchema<S>,
  options?: ToFormGroupOptions<T>,
): FormGroup
```

## What it builds

- One `FormControl` per field of `schema.shape`.
- A nested `FormGroup` for every nested `vv.object()` field (recursive — arbitrarily deep).
- A `FormArray` for every `vv.array()` field — of `FormGroup`s if the array's item schema is a
  `vv.object()`, of plain `FormControl`s otherwise.
- Initial values seeded per field from (in priority order): `options.initial[field]`, then the
  field's own `.default()` (read via `fieldSchema.safeParse(undefined)` — there's no public
  getter for a schema's default), then `null`.
- A sync or async `ValidatorFn`/`AsyncValidatorFn` on each control that's safe to validate in
  isolation (the common case), **or** no per-control validator at all for a `.when()`/
  `superRefine`-carrying field — those are owned exclusively by one shared validator attached at
  the `FormGroup` (or nested `FormGroup`/`FormArray`) level instead. See
  [../../guides/en/architecture.md](../../guides/en/architecture.md) for why this split exists
  and exactly which fields land in which bucket.
- That shared group-level validator is attached **only if** at least one field actually needs it
  (`groupOwnedPaths.size > 0`) or the object schema itself carries its own check
  (`schema._checks.length > 0`). A schema made entirely of independent fields gets
  `form.validator`/`form.asyncValidator === null`.

`form.updateValueAndValidity()` is called once at the end, so `form.invalid`/`control.errors`
already reflect the seeded initial values — no extra tick or user interaction required.

## `ToFormGroupOptions<T>`

```ts
interface ToFormGroupOptions<T = any> {
  initial?: Partial<T>;
  criteriaMode?: ParseOptions['criteriaMode'];
  locale?: ParseOptions['locale'];
  ruleSets?: ParseOptions['ruleSets'];
}
```

| Option | Type | Default | Description |
|---|---|---|---|
| `initial` | `Partial<T>` | `{}` | Explicit initial values, keyed by field. Wins over a field's own `.default()`. |
| `criteriaMode` | `'first' \| 'all'` | engine default | Forwarded as-is to every `schema.safeParse()`/`safeParseAsync()` call this function's validators make. |
| `locale` | `Locale` (`'en'\|'es'\|'pt'\|'fr'\|'de'`) | global `setLocale()` value | Locale used for this form's error messages, independent of the app-wide global locale. |
| `ruleSets` | `string[]` | all checks run | Restricts `.refine()`/`.superRefine()` checks tagged with a matching `{ ruleSet: '...' }` (untagged checks always run). Forwarded to every validator this function builds — plain per-field, container, and the shared group validator alike. See [../../guides/en/rulesets-wizards.md](../../guides/en/rulesets-wizards.md). |

## Example

```ts
import { vv } from 'vali-valid';
import { toFormGroup } from 'vali-valid-angular';

const schema = vv.object({
  email: vv.string().email(),
  password: vv.string().min(8),
});

this.form = toFormGroup(this.fb, schema, {
  initial: { email: 'prefilled@example.com' },
  locale: 'es',
});
```

## Nested example

```ts
const schema = vv.object({
  address: vv.object({ zip: vv.string() }),
  contacts: vv.array(vv.object({ name: vv.string() })),
});

const form = toFormGroup(fb, schema, { initial: { contacts: [{ name: 'Ana' }] } });

form.get('address.zip');                   // FormControl
(form.get('contacts') as FormArray).at(0); // FormGroup
form.get('contacts.0.name')!.value;        // 'Ana'
```

See [../../guides/en/nested-forms-and-arrays.md](../../guides/en/nested-forms-and-arrays.md) for
the full nested-forms guide, including the known `.when()`-inside-array-item limitation.
