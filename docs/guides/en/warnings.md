# Non-blocking warnings

`vali-valid` supports Severity: a `.refine()`/`.superRefine()` check can be tagged
`{ severity: 'warning' }` or `{ severity: 'info' }` so that failing it never fails
`safeParse()`/`safeParseAsync()` — it's advisory, not blocking.

```ts
const schema = vv.object({
  password: vv.string().refine(
    (v) => /[A-Z]/.test(v),
    'Weak password (no uppercase letter)',
    { severity: 'warning' },
  ),
});
```

## Why this is NOT wired into `toFormGroup()`'s validators

Angular's `ValidatorFn`/`AsyncValidatorFn` contract has no concept of "non-blocking". A control
is either `VALID` (no `.errors`) or it has `.errors` — there's no third state for "has a message,
but is still valid". Pushing a warning into `control.errors` would make it indistinguishable from
a real blocking error to every consumer of `form.invalid`/`control.invalid`
(submit-button-disabled logic, CSS classes keyed off `.ng-invalid`, etc.) — exactly the bug a
warning is supposed to avoid.

So `toFormGroup()` deliberately leaves Severity out of the validator pipeline it builds. Warnings
are a **standalone function you call yourself**, same shape as `getFieldMeta()`/
`validateArrayItem()` elsewhere in this package.

## `getFieldWarnings()` / `getFieldWarningsAsync()`

```ts
import { getFieldWarnings } from 'vali-valid-angular';

this.form.get('password')!.valueChanges.subscribe((value) => {
  this.passwordWarnings = getFieldWarnings(
    schema,
    'password',
    value,
    this.form.getRawValue(), // sibling data — needed because a .when()-dependent warning check
                              // still needs the rest of the object to evaluate correctly
  );
});
```

```html
<input formControlName="password" type="password" />
<p *ngFor="let w of passwordWarnings" class="warning">{{ w }}</p>
```

Signature:

```ts
getFieldWarnings(
  schema: ObjectSchema<Shape>,
  field: keyof Shape,
  value: unknown,
  allData: Record<string, unknown>,
  options?: ParseOptions,
): string[] // never null — [] when there are no warnings for this field
```

Internally it re-parses `{ ...allData, [field]: value }` against the whole schema (needed for
`.when()`-dependent fields) and filters the result's `warnings` down to just this field's
messages. A warning is collected from both a successful parse (`result.warnings`) and a failed
one (`result.error.warnings`) — Severity is independent of overall pass/fail.

Use `getFieldWarningsAsync()` — same signature, returns a `Promise<string[]>` — when the field's
schema (or a sibling it depends on) has async rules.
