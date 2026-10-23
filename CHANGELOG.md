# Changelog

All notable changes to this project are documented here. Format based on
[Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

## [2.4.1] — 2026-10-23

### Fixed

- `ruleSets` silently had NO effect on any plain field- or container-owned check — only checks
  owned by the group validator (a `.when()` field, or anything carrying `superRefine`) actually
  respected it. Root cause: `toFormGroup()`'s internal `buildControl()`/`buildControls()` built
  every per-field `toValidator()`/`toAsyncValidator()` and per-container
  `toContainerValidator()`/`toAsyncContainerValidator()` with ZERO options, regardless of what was
  passed to `toFormGroup()` itself. `options` (now including `ruleSets`) is threaded all the way
  through. Found via adversarial stress testing.
- `getTypedValue(form, schema)` always re-validated with every check unconditionally, with no way
  to pass the same `ruleSets` used by the live form — a step-1-only form's submit could
  unexpectedly resurface a step-2-tagged check it never showed inline. Added an `options?:
  ParseOptions` third parameter; pass the same `options` given to `toFormGroup()` for this form.

## [2.4.0] — 2026-10-23

### Added

- `ToFormGroupOptions.ruleSets?: string[]` — now threaded into the `ParseOptions` object
  `toFormGroup()` builds internally for its group-level validator, so `.refine()`/`.superRefine()`
  checks tagged with `{ ruleSet: '...' }` can be restricted the same way `criteriaMode`/`locale`
  already were. Previously silently dropped — `toFormGroup()`'s options object only ever carried
  `criteriaMode`/`locale`.
- `getFieldWarnings(schema, field, value, allData, options?)` / `getFieldWarningsAsync(...)` —
  standalone equivalent of `vali-valid/form`'s `FormController.validateFieldWithWarnings().warnings`
  for this adapter, which has no `FormController` of its own. Re-parses `{ ...allData, [field]: value }`
  and returns just that field's non-blocking (`'warning'`/`'info'`-severity) messages — `[]` (never
  `null`) when there are none. Angular's `ValidatorFn`/`AsyncValidatorFn` has no concept of a
  non-blocking result, so warnings are NOT threaded into `toFormGroup()`'s validator pipeline —
  call this manually (e.g. on `valueChanges`) instead. See README "Non-blocking warnings".

Minimum `vali-valid` peer version is now `>=4.7.2` (was `>=4.4.0`).

## [2.3.0] — 2026-10-22

### Added

- `getFieldMeta(schema, field)` — reads back whatever was passed to that field's `.meta({...})`
  call (e.g. `label`/`placeholder`/`widget`), so a template can auto-render a field's label/widget
  without reaching into `schema.shape`'s internal `_metaInfo` directly. Mirrors `vali-valid/form`'s
  `FormController.fieldMeta()` for this adapter, which has no `FormController` of its own.
- `validateArrayItem(schema, field, value, options?)` / `validateArrayItemAsync(...)` — validates
  one array element against `field`'s item schema in isolation (e.g. live feedback on an "add tag"
  input before it's pushed into the `FormArray`), without re-running the whole array's own
  `.min()`/`.max()`/`.arrayUnique()` checks. Throws if `field` isn't a `vv.array()` field. Mirrors
  `FormController.validateArrayItem()`.

Minimum `vali-valid` peer version is now `>=4.4.0` (was `>=4.3.2`).

## [2.2.0] — 2026-10-22

### Changed

- `toFormGroup()`'s internal `.when()` detection now reads `vali-valid` 4.3.2's new public
  `schema._isWhen` getter instead of hand-rolled duck-typing against `WhenSchema`'s internal
  shape (`.fields`/`.config.is`/`.config.then`) — the duck-typing was fragile (any future rename
  on that internal shape would've silently broken detection) and is no longer necessary now that
  the core exposes this directly. No behavior change. Minimum `vali-valid` peer version is now
  `>=4.3.2` (was `>=4.3.0`).

## [2.1.0] — 2026-10-22

### Fixed

- `vv.array(x).min()`/`.max()`/`.length()`/`arrayUnique()`/`arrayContains()` (or a bare `.refine()`
  chained directly onto the array), and the equivalent own-checks on a nested `vv.object()`, were
  never validated live — `toFormGroup()` only ever attached a container validator to nested
  objects, never to `FormArray`s, so `form.validator`/`arr.errors` stayed `null` regardless of the
  array's own rules. Only `getTypedValue()` at submit time caught it. Found by direct reproduction,
  not review. Both nested objects and arrays now share the same `attachContainerValidatorIfOwned()`
  path, sync or async.

### Changed

- Generalized which fields are "provably context-free" (safe to validate in isolation) beyond just
  `.when()`: a field or container carrying a hand-rolled `.superRefine()` check is now treated the
  same as `.when()` — routed to the group validator instead of given its own per-field/container
  one — because `.superRefine()`'s callback receives a `ctx` that can read `ctx.parent`, making it
  a manual, hand-rolled equivalent of `.when()` that this library cannot distinguish from an
  honestly context-free one. `.refine()` is unaffected (its callback never receives `ctx`, so it's
  provably incapable of reading siblings) and continues to get its own container validator when
  chained directly onto a nested object/array. See the README's "Which validator does each field
  get?" section for the updated decision table.

## [2.0.0] — 2026-10-21

### Breaking

- `vali-valid` v3's `rule()`/`RuleBuilder`/`ValiValid` engine is gone — every function now takes
  a `vali-valid` v4 `Schema` (e.g. `vv.string().email()`) instead of a `rule()` builder.
- `toFormGroup()`'s signature changed completely: it now takes a single `vv.object({...})` schema
  instead of a per-field config map, and derives initial values, nested structure, and validation
  entirely from it.
- `toFormGroup()` now splits validation per field instead of attaching one group validator to
  everything: a field that uses `.when()` on itself (or a nested object with its own `.refine()`)
  has no per-field validator and is owned exclusively by a group-level validator, same as before;
  every OTHER field gets its own real per-field `ValidatorFn`/`AsyncValidatorFn` — and if no field
  in the schema needs the group validator at all, none is attached. See the README's "Which
  validator does each field get?" section for why: a single shared group validator for every
  field (this package's original v2.0.0 design) hit a real Angular engine limitation — Angular
  refuses to run a `FormGroup`'s async validator while any sibling control is invalid, which could
  permanently starve an independent async field's validation whenever any other required field was
  empty. Found and fixed by running this adapter against a real Angular app, not in review.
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
