# Architecture: bridge functions, not a form-state library

## The other adapters own state. This one doesn't.

`vali-valid-react`, `vali-valid-vue`, and `vali-valid-svelte` each ship a `FormController`-style
hook/composable: it owns field values, dirty/touched flags, and the current error map, and your
component just reads from it.

`vali-valid-angular` has no equivalent. There is no `FormController` instance anywhere in this
package. That's not a missing feature — Angular's Reactive Forms module already *is* a mature,
first-class form-state layer. `FormGroup`/`FormArray`/`FormControl` already own values,
dirty/touched/pristine flags, and status (`VALID`/`INVALID`/`PENDING`/`DISABLED`). Introducing a
second, competing state container on top of that would either fight Reactive Forms for ownership
of the same data, or force every consumer to bypass `formControlName`, `AsyncPipe`, and
`ControlValueAccessor`-based custom inputs — the normal way of doing anything in an Angular app.

So instead, every export in this package is a **bridge function**: it takes a `vali-valid`
schema and returns something Angular's `AbstractControl` already knows how to consume natively —
a `ValidatorFn`, an `AsyncValidatorFn`, or (via `toFormGroup()`) a whole `FormGroup`/`FormArray`
tree with those already wired in. You still build your UI with `formControlName`, `[formGroup]`,
`FormBuilder`, and every other normal Reactive Forms API exactly as Angular's own docs describe.

## The real problem `toFormGroup()` solves: per-field vs. group-level validators

`toFormGroup()` could, in principle, attach one validator at the `FormGroup` level that re-parses
the whole object on every change and distributes each field's errors with `setErrors()`. That is
in fact what an early version of this adapter did — and it has a real, user-visible bug.

**Angular's own engine rule:** `AbstractControl._calculateStatus()` — not something an adapter
can opt out of — refuses to invoke a `FormGroup`'s *async* validator at all while any descendant
control already reports `INVALID`. This is by design in Angular, not a bug in Angular.

**Why that breaks a single group-level validator:** imagine a form with an async "is this
username taken?" check on one field, and an ordinary required field on another. On initial page
load, the required field is empty → `INVALID`. If both fields are validated by one shared
`AsyncValidatorFn` at the group level, Angular now refuses to call that validator *at all* — so
the username check never runs, no matter how long the user waits or what they type into the
username field — until every other field in the form happens to become valid first. This is a
common-case regression, not an edge case: "a required field starts empty" describes most real
forms on first render.

## The fix: split fields by whether they actually need sibling context

`toFormGroup()` walks the schema and classifies every field into one of two buckets:

1. **Provably context-free — gets its own validator.** A plain leaf field, a `.refine()`-only
   field, a nested object, or a nested array whose own checks are `.refine()`-based (not
   `.superRefine()`) is safe to validate in total isolation. It gets a real per-field/
   per-container `ValidatorFn`/`AsyncValidatorFn` (`toValidator`/`toAsyncValidator`/the internal
   container-validator helpers), attached directly to that one `AbstractControl`. Angular
   recomputes that control's status fresh on every change to *that control alone* — no sibling
   can starve it. A schema made entirely of such fields gets **no group-level validator at all**:
   `form.validator`/`form.asyncValidator` are both `null`.

2. **Group-owned — no per-field validator; the shared group validator owns it instead.** A field
   is group-owned if it uses `.when()` on itself (which needs `ctx.parent` — only populated during
   a whole-object parse), *or* if it carries a `.superRefine()` check anywhere in its own chain.
   The `.superRefine()` case is deliberately conservative: unlike `.refine()` (which never
   receives a `ctx` argument at all, and so is provably incapable of reading siblings),
   `.superRefine()`'s callback *does* receive a `ctx` that can read `ctx.parent` — it's a
   hand-rolled, `.when()`-equivalent cross-field check. There's no way to tell from the outside
   whether a given `.superRefine()` actually reads `ctx.parent` or not, so every one is treated as
   if it might.

The classification walk (`collectGroupOwnedPaths()` in `src/to-form-group.ts`) recurses into
nested objects (a `.when()` field three levels deep in nested `vv.object()`s is still correctly
detected) but deliberately does **not** recurse into `vv.array()` items — a `.when()` check inside
a dynamically-sized array element can't be given a static Angular dot-path ahead of time. Those
specific fields fall back to the array's own container validator instead; see
[nested-forms-and-arrays.md](./nested-forms-and-arrays.md).

```ts
const schema = vv.object({
  email: vv.string().email(),                                   // independent — own validator
  username: vv.string().refine(checkTaken, 'Username taken'),   // independent — own async validator
  country: vv.string(),                                         // independent — own validator
  state: vv.string().when('country', { is: 'US', then: vv.string().min(1) }), // group-owned
});

const form = toFormGroup(fb, schema);
form.get('email')!.validator;         // function
form.get('username')!.asyncValidator; // function — starvation-proof, independent of 'country'/'state'
form.get('state')!.validator;         // null — owned by the group validator instead
```

## Residual, documented limitation

A `.when()` or `.superRefine()`-carrying field still goes through the shared group validator, and
that group validator is still subject to the same Angular engine rule above — so *that specific
field's* async check can still be delayed while a different, independent field is mid-invalid.
This is strictly narrower than the original bug (only `.when()`/`.superRefine()` fields are
affected, not every field in the form), and it's intrinsic to needing whole-object context in the
first place: there is no way to give such a field an isolated, self-healing validator without
risking a wrong result from missing sibling data — the exact bug class `.when()`'s internal
implementation was already built to avoid.
