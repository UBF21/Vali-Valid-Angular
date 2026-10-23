# Array fields: live item validation before committing

When a user is typing a new item to add to a `FormArray` (an "add tag" input, a new row in a
dynamic list), you usually want to validate it *before* it gets pushed into the array — not after,
and not against the array's own `.min()`/`.max()`/`.arrayUnique()` checks, which only make sense
once the item actually belongs to the array.

`validateArrayItem()` / `validateArrayItemAsync()` validate one value against an array field's
*item* schema in isolation.

```ts
import { vv } from 'vali-valid';
import { validateArrayItem } from 'vali-valid-angular';

const schema = vv.object({
  tags: vv.array(vv.string().min(2)).arrayUnique().min(1),
});

validateArrayItem(schema, 'tags', 'a');   // ['String must be at least 2 characters'] — item-level
validateArrayItem(schema, 'tags', 'ok');  // null — valid item
```

Note what's deliberately **not** checked here: `arrayUnique()` and the array's own `.min(1)` are
not evaluated by `validateArrayItem()` — those only make sense against the committed array, and
are already covered live by the array's own container validator (see
[nested-forms-and-arrays.md](./nested-forms-and-arrays.md)) once the item is actually pushed in.

## Example: an "add tag" input

```ts
@Component({ /* ... */ })
export class TagsFieldComponent {
  schema = vv.object({ tags: vv.array(vv.string().min(2)).arrayUnique() });
  form = toFormGroup(this.fb, this.schema);
  draftTag = '';
  draftError: string | null = null;

  constructor(private fb: FormBuilder) {}

  get tagsArray(): FormArray {
    return this.form.get('tags') as FormArray;
  }

  onDraftChange(value: string): void {
    this.draftTag = value;
    const errors = validateArrayItem(this.schema, 'tags', value);
    this.draftError = errors?.[0] ?? null;
  }

  addTag(): void {
    if (this.draftError || !this.draftTag) return;
    this.tagsArray.push(this.fb.control(this.draftTag));
    this.draftTag = '';
  }
}
```

## Async item schemas

```ts
const schema = vv.object({
  invitees: vv.array(vv.string().email().refine(isNotAlreadyInvited, 'Already invited')),
});

const errors = await validateArrayItemAsync(schema, 'invitees', 'new@example.com');
```

## Signatures

```ts
validateArrayItem(schema, field, value, options?): string[] | null
validateArrayItemAsync(schema, field, value, options?): Promise<string[] | null>
```

Both throw if `field` isn't actually a `vv.array()` field on `schema` — this is a programmer
error (wrong field name, or the schema changed shape), not a validation failure, so it's thrown
rather than returned as a result.
