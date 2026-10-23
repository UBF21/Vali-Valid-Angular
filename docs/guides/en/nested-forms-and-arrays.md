# Nested forms and arrays

`toFormGroup()` recurses into every `vv.object()`/`vv.array()` field of the schema you give it,
building the matching nested Angular control:

- a nested `vv.object()` field → a nested `FormGroup`
- a nested `vv.array()` field → a `FormArray` (of `FormGroup`s if the array's item schema is
  itself a `vv.object()`, of plain `FormControl`s otherwise)

```ts
import { vv } from 'vali-valid';
import { toFormGroup } from 'vali-valid-angular';

const schema = vv.object({
  address: vv.object({
    street: vv.string(),
    zip: vv.string(),
  }),
  contacts: vv.array(
    vv.object({
      name: vv.string(),
      email: vv.string().email(),
    }),
  ),
});

const form = toFormGroup(fb, schema, {
  initial: { contacts: [{ name: 'Ana', email: 'ana@example.com' }] },
});

form.get('address.zip');                    // FormControl
(form.get('contacts') as FormArray).at(0);   // FormGroup
form.get('contacts.0.name')!.value;          // 'Ana'
```

## Template

```html
<form [formGroup]="form">
  <div formGroupName="address">
    <input formControlName="street" />
    <input formControlName="zip" />
  </div>

  <div formArrayName="contacts">
    <div *ngFor="let contact of contactsArray.controls; let i = index" [formGroupName]="i">
      <input formControlName="name" />
      <input formControlName="email" />
    </div>
  </div>
</form>
```

```ts
get contactsArray(): FormArray {
  return this.form.get('contacts') as FormArray;
}
```

## Adding/removing array items

`toFormGroup()` only runs once, at construction — it doesn't subscribe to array length changes.
To push a new item, build its control the same way `vv.array()`'s item schema would be built and
push it onto the live `FormArray` yourself:

```ts
addContact(): void {
  const itemGroup = this.fb.group({ name: [''], email: ['', toValidator(vv.string().email())] });
  this.contactsArray.push(itemGroup);
}

removeContact(index: number): void {
  this.contactsArray.removeAt(index);
}
```

For live per-item validation *before* committing a new item to the array (e.g. an "add tag"
input), see [array-fields.md](./array-fields.md)'s `validateArrayItem()` instead of pushing a
half-typed value straight into the `FormArray`.

## Own container checks: `.min()`, `.max()`, `.refine()` on the container itself

A nested object or array can also carry its own checks — not on its fields/items, but on the
container as a whole:

```ts
const schema = vv.object({
  tags: vv.array(vv.string()).min(2, 'Add at least 2 tags'),
  range: vv.object({ start: vv.number(), end: vv.number() }).refine(
    (v) => v.end > v.start,
    'end must be after start',
  ),
});
```

`toFormGroup()` attaches a dedicated container validator for these — `tags`'s own `.min()` check
and `range`'s own `.refine()` check both show up live, as `form.get('tags')!.errors`/
`form.get('range')!.errors`, without re-running on every keystroke in an unrelated field. This is
only possible because these checks are provably context-free (no `.when()`/`.superRefine()`
anywhere on the container) — see [architecture.md](./architecture.md) for the full per-field vs.
group-level split.

## Cross-field checks still see the whole tree

A `.when()` or root-level `.refine()` anywhere in the schema — even nested several levels deep —
is detected and routed to the (possibly nested) group-level validator, which re-parses that whole
sub-tree with full sibling context on every change:

```ts
const schema = vv.object({
  shipping: vv.object({
    country: vv.string(),
    state: vv.string().when('country', { is: 'US', then: vv.string().min(1) }),
  }),
});
```

## Known limitation: `.when()` inside an array item

`toFormGroup()`'s classification walk does **not** recurse into `vv.array()` items — a `.when()`
check inside a dynamically-sized array element can't be given a fixed, static Angular dot-path
ahead of time (the array's length, and therefore each item's index, can change at runtime). Those
specific fields fall back to the array's own container validator instead of getting the
precise per-field/group-level split described in [architecture.md](./architecture.md). This is a
known, documented limitation — not a bug.
