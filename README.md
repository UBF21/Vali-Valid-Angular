# vali-valid-angular

Angular adapter for [vali-valid](https://www.npmjs.com/package/vali-valid) v4 — bridges a
`vv.object({...})` schema onto native Angular Reactive Forms (`FormGroup`/`FormArray`/
`FormControl`), with cross-field validation, nested forms, async rules, and a typed submit
snapshot.

[![npm version](https://img.shields.io/npm/v/vali-valid-angular.svg)](https://www.npmjs.com/package/vali-valid-angular)
[![license](https://img.shields.io/npm/l/vali-valid-angular.svg)](./LICENSE)

🇬🇧 English | [🇪🇸 Español](./README.es.md)

> **v2.0.0 is a breaking rewrite.** v1.x wrapped `vali-valid` v3's `rule()` builder. v2 wraps
> `vali-valid` v4 schemas (`vv.string()`, `vv.object()`, ...) instead. See `CHANGELOG.md`.

---

## Why this adapter

The React, Vue, and Svelte adapters for `vali-valid` each ship their own form-state layer (a
`FormController`-style hook/composable that owns values, touched/dirty flags, and errors). **This
one doesn't** — and that's deliberate, not a missing feature.

Angular already has a mature, first-class form-state layer: Reactive Forms. `FormGroup`/
`FormArray`/`FormControl` already own values, dirty/touched/pristine state, and status
(`VALID`/`INVALID`/`PENDING`), and the rest of the Angular ecosystem (`formControlName`,
`AsyncPipe`, `ControlValueAccessor`-based custom inputs, Material/CDK) is built to plug into
exactly that. Shipping a second, competing state container on top would mean every consumer either
fights two sources of truth or ignores Reactive Forms entirely — a worse outcome than adapting to
what's already there.

So `vali-valid-angular` is a set of **bridge functions**: they take a `vali-valid` schema and
return a native `ValidatorFn`/`AsyncValidatorFn`, or (via `toFormGroup()`) a whole `FormGroup`
tree with those validators already wired in field-by-field. Angular owns the state; `vali-valid`
owns the rules. Nothing here replaces `FormGroup`, `FormBuilder`, or `formControlName` — you keep
using all of them exactly as the Angular docs describe.

---

## Installation

```bash
npm install vali-valid vali-valid-angular
```

| Peer dependency | Minimum version |
|---|---|
| `vali-valid` | `>=4.7.2` |
| `@angular/forms` | `>=15.0.0` |
| `@angular/common` | `>=15.0.0` |
| `@angular/core` | `>=15.0.0` |

---

## Quick start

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
      <div *ngIf="form.get('email')?.errors?.['valiValid'] as errs">
        <p *ngFor="let msg of errs">{{ msg }}</p>
      </div>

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

`toFormGroup()` builds one `FormControl` per field (with the right validator already attached),
and `getTypedValue()` re-validates at submit time and hands back a typed, guaranteed-valid
`result.data` — never the loosely-typed `form.value`.

---

## Features

### Nested `FormGroup`/`FormArray` from one schema

`toFormGroup()` recurses into nested `vv.object()`/`vv.array()` fields, building matching nested
`FormGroup`/`FormArray` controls — no manual `fb.group()`/`fb.array()` nesting required:

```ts
const schema = vv.object({
  address: vv.object({ zip: vv.string() }),
  contacts: vv.array(vv.object({ name: vv.string() })),
});

const form = toFormGroup(fb, schema, { initial: { contacts: [{ name: 'Ana' }] } });

form.get('address.zip');                   // FormControl
(form.get('contacts') as FormArray).at(0);  // FormGroup
```

### RuleSets for multi-step wizards

Tag checks with `{ ruleSet: '...' }` and restrict which ones run per step via
`toFormGroup({ ruleSets })` — pass the **same** `ruleSets` to `getTypedValue()` at submit time, or
a step-2-only check can silently resurface on a step-1 submit:

```ts
const form = toFormGroup(fb, schema, { ruleSets: ['step1'] });
// ...later, at final submit:
const result = getTypedValue(form, schema, { ruleSets: ['step1', 'step2'] });
```

See [`docs/guides/en/rulesets-wizards.md`](./docs/guides/en/rulesets-wizards.md) for the full
wizard example.

### Standalone warnings for non-blocking Severity

Angular's `ValidatorFn`/`.errors` has no concept of "non-blocking" — a control is either `VALID`
or has errors. So `'warning'`/`'info'`-severity checks are never pushed into `form.errors`.
Call `getFieldWarnings()`/`getFieldWarningsAsync()` yourself instead, e.g. on `valueChanges`:

```ts
this.form.get('password')!.valueChanges.subscribe((value) => {
  this.passwordWarnings = getFieldWarnings(schema, 'password', value, this.form.getRawValue());
});
```

### Per-field vs. group-level validators — and why it matters

`toFormGroup()` gives most fields their **own** `ValidatorFn`/`AsyncValidatorFn`, and only routes
a field to the shared group-level validator when it genuinely needs whole-object context
(a `.when()` field, or anything carrying a `.superRefine()` check). This isn't an arbitrary
optimization — Angular's own `AbstractControl._calculateStatus()` refuses to run a `FormGroup`'s
**async** validator while *any* descendant control is `INVALID`. A single group validator for
every field means one empty required field on initial load silently starves every independent
async check (e.g. "username taken") in the whole form. Splitting the two removes that failure mode
for every field that doesn't actually need sibling context. Full writeup:
[`docs/guides/en/architecture.md`](./docs/guides/en/architecture.md).

---

## Documentation

📖 **Live docs site:** [vali-valid-docs.netlify.app/docs/adapters/angular/guides/quickstart](https://vali-valid-docs.netlify.app/docs/adapters/angular/guides/quickstart)

- Guides: [live](https://vali-valid-docs.netlify.app/docs/adapters/angular/guides/quickstart) · [`docs/guides/en/`](./docs/guides/en/) · [`docs/guides/es/`](./docs/guides/es/)
  - [Quickstart](./docs/guides/en/quickstart.md)
  - [Architecture — why bridge functions, not a form-state library](./docs/guides/en/architecture.md)
  - [RuleSets & multi-step wizards](./docs/guides/en/rulesets-wizards.md)
  - [Non-blocking warnings](./docs/guides/en/warnings.md)
  - [Nested forms and arrays](./docs/guides/en/nested-forms-and-arrays.md)
  - [Array item validation](./docs/guides/en/array-fields.md)
- API reference: [`docs/api/en/`](./docs/api/en/) · [`docs/api/es/`](./docs/api/es/)
  - [`toValidator`/`toAsyncValidator`/`toGroupValidator`/`toAsyncGroupValidator`](./docs/api/en/to-validator-functions.md)
  - [`toFormGroup`](./docs/api/en/to-form-group.md)
  - [Helpers — `getTypedValue`, `getFieldWarnings`, `getFieldMeta`, `validateArrayItem`, `withDebounce`, `refreshLocale`, `bindFileInput`](./docs/api/en/helpers.md)
- [CHANGELOG.md](./CHANGELOG.md)

---

## Contributing

Issues and PRs go to the main `vali-valid` monorepo tracker:
[github.com/UBF21/Vali-Valid/issues](https://github.com/UBF21/Vali-Valid/issues). Run `npm test`
before opening a PR — the test suite covers every bridge function and the per-field/group-level
validator split described above.

## License

MIT
