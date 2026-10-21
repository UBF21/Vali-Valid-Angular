# Changelog

All notable changes to this project are documented here. Format based on
[Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

## [2.0.0] — 2026-10-21

### Breaking

- `vali-valid` v3's `rule()`/`RuleBuilder`/`ValiValid` engine is gone — every function now takes
  a `vali-valid` v4 `Schema` (e.g. `vv.string().email()`) instead of a `rule()` builder.
- `toFormGroup()`'s signature changed completely: it now takes a single `vv.object({...})` schema
  instead of a per-field config map, and derives initial values, nested structure, and validation
  entirely from it.
- `toFormGroup()` no longer attaches a `ValidatorFn`/`AsyncValidatorFn` to each individual
  `FormControl` — it attaches exactly one validator at the `FormGroup` level instead (see
  `toGroupValidator`). This is a deliberate correctness fix, not a regression: `.when()` needs
  sibling context that a per-field validator never had.
- Minimum `vali-valid` peer version is now `>=4.3.0` (was `>=3.0.0`).

### Added

- `toGroupValidator()` / `toAsyncGroupValidator()` — cross-field validation at the `FormGroup`
  level, distributing each field's errors to its own control automatically.
- `toFormGroup()` now builds nested `FormGroup`/`FormArray` recursively for nested
  `vv.object()`/`vv.array()` fields, and seeds `initial` from a field's `.default()` when no
  explicit initial value is given.
- `getTypedValue()` — re-validates the form's current value at submit time and returns a typed,
  validated snapshot instead of the raw `form.value`.
- `bindFileInput()` — small helper for wiring `<input type="file">`, which Angular cannot bind in
  both directions via `formControlName`.
- `toValidator()`/`toGroupValidator()` now throw a clear error at setup time if given a schema
  with async rules, instead of letting the underlying `safeParse()` throw later inside Angular's
  change-detection cycle.

### Unchanged

- `withDebounce()` and `refreshLocale()` — same behavior, same signatures.
