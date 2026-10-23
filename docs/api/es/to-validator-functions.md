# `toValidator` / `toAsyncValidator` / `toGroupValidator` / `toAsyncGroupValidator`

Funciones puente de bajo nivel. `toFormGroup()` usa internamente estas cuatro — recurrí a ellas
directamente solo cuando estás construyendo un `FormGroup`/`FormControl` a mano en vez de a
través de `toFormGroup()`.

---

## `toValidator(schema, options?)`

```ts
function toValidator(schema: Schema<unknown, any>, options?: ParseOptions): ValidatorFn
```

Convierte un schema de `vali-valid` de un solo campo en un `ValidatorFn` sync de Angular.

- **Lanza una excepción inmediatamente** (al momento de la configuración, no dentro de la
  función devuelta) si `schema._hasAsync` es `true` — usá `toAsyncValidator()` en su lugar. Esto
  hace que el error se note al construir el formulario, no enterrado dentro del ciclo de change
  detection de Angular.
- Al fallar, devuelve `{ valiValid: string[] }` — los propios mensajes aplanados del campo
  (`result.error.flatten()['']`), o todos los mensajes del resultado aplanado si no hay una key
  a nivel raíz.
- `options` (p. ej. `{ ruleSets: [...] }`) se reenvía tal cual a `schema.safeParse()`.

```ts
this.form = this.fb.group({
  email: ['', toValidator(vv.string().required().email())],
});
```

---

## `toAsyncValidator(schema, options?)`

```ts
function toAsyncValidator(schema: Schema<unknown, any>, options?: ParseOptions): AsyncValidatorFn
```

Contraparte async de `toValidator()` — usala para cualquier schema con reglas async
(`.refine(async fn)`, los checks de dimensión de `vv.image()`, etc.). No lanza excepción
independientemente de si el schema es realmente async en su totalidad; mismo formato de error
`{ valiValid: string[] }` al fallar.

```ts
this.form = this.fb.group({
  username: [
    '',
    [],
    [withDebounce(toAsyncValidator(vv.string().min(3).refine(checkAvailable, 'Username taken')))],
  ],
});
```

---

## `toGroupValidator(schema, options?, onlyPaths?)`

```ts
function toGroupValidator<S extends Shape>(
  schema: ObjectSchema<S>,
  options?: ParseOptions,
  onlyPaths?: ReadonlySet<string>,
): ValidatorFn
```

Convierte un `vv.object({...})` en un `ValidatorFn` sync a nivel de grupo para un `FormGroup`.
Ejecuta todo el objeto a través de `schema.safeParse(form.getRawValue(), options)` — con
contexto completo de sus hermanos, así `.when()` resuelve correctamente — y distribuye los
errores de cada campo sobre su propio control vía `control.setErrors()`. Un error de
`.refine()` a nivel raíz (sin path de campo) se convierte en el propio error
`{ valiValid: [...] }` del `FormGroup` en lugar del de algún control individual.

- Lanza una excepción inmediatamente si `schema._hasAsync` — usá `toAsyncGroupValidator()` en su
  lugar.
- `onlyPaths`, cuando se provee, restringe a qué dot-paths de Angular puede escribir este
  validador vía `setErrors()` — cualquier control cuyo path no esté en el set se deja intacto.
  Así es como `toFormGroup()` evita que su validador de grupo sobrescriba un campo que ya tiene
  su propio validador independiente por campo (ver
  [../../guides/es/architecture.md](../../guides/es/architecture.md)). Omitilo para el
  comportamiento original de distribución completa (cualquier uso directo standalone de esta
  función).

```ts
const schema = vv.object({
  country: vv.string(),
  state: vv.string().when('country', { is: 'US', then: vv.string().min(1, 'State is required') }),
});

const form = new FormBuilder().group(
  { country: ['US'], state: [''] },
  { validators: [toGroupValidator(schema)] },
);
// form.get('state')!.errors -> { valiValid: ['State is required'] }
```

---

## `toAsyncGroupValidator(schema, options?, onlyPaths?)`

```ts
function toAsyncGroupValidator<S extends Shape>(
  schema: ObjectSchema<S>,
  options?: ParseOptions,
  onlyPaths?: ReadonlySet<string>,
): AsyncValidatorFn
```

Contraparte async de `toGroupValidator()` — misma lógica de distribución, vía
`schema.safeParseAsync(form.getRawValue(), options)`. Usala siempre que el schema del objeto (o
algún campo dentro de él) tenga reglas async en cualquier parte.
