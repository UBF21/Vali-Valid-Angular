# RuleSets & multi-step wizards

`vali-valid` lets you tag a `.refine()`/`.superRefine()` check with `{ ruleSet: '...' }`. An
untagged check always runs; a tagged one only runs when its tag is included in the `ruleSets`
array passed to `safeParse()`/`safeParseAsync()`. This is how a multi-step wizard can validate
"only what's visible on the current step" without splitting the form into multiple schemas.

`toFormGroup()` and `getTypedValue()` both accept a `ruleSets?: string[]` option, which they
forward straight through to every validator they build/run internally.

## The gotcha this guide exists to prevent

**Pass the exact same `ruleSets` to both `toFormGroup()` and `getTypedValue()` for a given form.**
This was a real gap (fixed in v2.4.1): `getTypedValue()` used to re-validate with *every* check
unconditionally, regardless of what `toFormGroup()` was told to show inline. A step-1-only form
could submit cleanly, then fail at `getTypedValue()` time because a step-2-tagged check silently
resurfaced — a check the user never even saw a UI for yet.

## Full example: a 2-step signup wizard

```ts
import { vv } from 'vali-valid';

const signupSchema = vv.object({
  // Step 1 fields — untagged checks always run, regardless of ruleSets.
  email: vv.string().email(),
  password: vv.string().min(8),

  // Step 2 fields — tagged checks only run when 'step2' is in the active ruleSets.
  companyName: vv.string().refine((v) => v.length > 0, 'Company name is required', { ruleSet: 'step2' }),
  vatNumber: vv
    .string()
    .refine((v) => /^[A-Z]{2}\d{8}$/.test(v), 'Invalid VAT number', { ruleSet: 'step2' }),
});
```

> `{ ruleSet: '...' }` is the third-argument options object on `.refine()`/`.superRefine()` —
> a check with no `ruleSet` tag always runs, regardless of what `ruleSets` is set to.

```ts
@Component({ /* ... */ })
export class SignupWizardComponent implements OnInit {
  form!: FormGroup;
  step = 1;

  constructor(private fb: FormBuilder) {}

  ngOnInit(): void {
    // Step 1: only step-1 (untagged) checks are live on the form.
    this.form = toFormGroup(this.fb, signupSchema, { ruleSets: ['step1'] });
  }

  goToStep2(): void {
    this.step = 2;
    // Re-attach validators so step-2 checks (companyName, vatNumber) go live too.
    this.form = toFormGroup(this.fb, signupSchema, {
      ruleSets: ['step1', 'step2'],
      initial: this.form.getRawValue(), // carry over what the user already typed
    });
  }

  onSubmit(): void {
    // Same ruleSets as the form's current step — never re-validate against checks the
    // user hasn't seen a field for yet.
    const activeRuleSets = this.step === 1 ? ['step1'] : ['step1', 'step2'];
    const result = getTypedValue(this.form, signupSchema, { ruleSets: activeRuleSets });
    if (result.success) {
      this.api.signup(result.data);
    }
  }
}
```

## Key points

- An **untagged** check (no `ruleSet`) always runs, no matter what `ruleSets` is set to — tagging
  is opt-in restriction, not an allowlist that silently excludes everything else.
- `ruleSets` affects every validator `toFormGroup()` builds: plain per-field validators,
  container (object/array) validators, and the shared group-level validator alike (fixed in
  v2.4.1 — previously only the group validator respected it).
- Rebuilding the form via `toFormGroup()` again (as in `goToStep2()` above) when moving steps is
  the simplest way to change which `ruleSets` are live; pass `initial` with the current
  `getRawValue()` so the user doesn't lose what they already typed.
