# Helpers

## `getTypedValue(form, schema, options?)`

```ts
function getTypedValue<S extends Shape, T = ObjectSchema<S>['_output']>(
  form: FormGroup,
  schema: ObjectSchema<S>,
  options?: ParseOptions,
): SafeParseResult<T>
```

Re-valida el valor actual del formulario contra `schema` al momento del submit y devuelve el
resultado tipado y validado — nunca el `form.value` sin tipar. Usa `form.getRawValue()`, así que
**los controles disabled se incluyen**. Cualquier `.default()`/coerción que aplique el schema se
refleja en `.data` si tiene éxito.

- **Pasá el mismo `options` (especialmente `ruleSets`) que le diste a `toFormGroup()` para este
  formulario** — de otro modo esto re-valida con todos los checks sin condición, lo que puede
  resurgir un check que un wizard multi-paso deliberadamente excluyó de su validación inline. Ver
  [../../guides/es/rulesets-wizards.md](../../guides/es/rulesets-wizards.md).
- Lanza una excepción si `schema._hasAsync` — esta función es sync-only por diseño; llamá a
  `schema.safeParseAsync(form.getRawValue())` directamente en su lugar para un schema async.
- Normaliza un `null` crudo a nivel raíz de un campo de vuelta a `undefined` antes de parsear,
  pero **solo** cuando el propio schema de ese campo acepta `undefined` (es decir, tiene un
  `.default()` o es `.optional()`). Esto existe porque `FormControl` de Angular normaliza un
  valor inicial no tocado/`undefined` a `null`, mientras que el `.default()` de `vali-valid`
  solo sustituye ante un `undefined` real — sin esto, un campo con default que quedó sin tocar
  fallaría la validación en lugar de caer a su default. Un campo `.nullable()` puro (sin default)
  conserva su `null` literal — se trata como un valor real, no como un indicador de "falta".

```ts
onSubmit(): void {
  const result = getTypedValue(this.form, this.schema);
  if (result.success) this.api.save(result.data); // tipado y ya validado
}
```

---

## `getFieldWarnings(schema, field, value, allData, options?)` / `getFieldWarningsAsync(...)`

```ts
function getFieldWarnings<S extends Shape>(
  schema: ObjectSchema<S>,
  field: keyof S,
  value: unknown,
  allData: Record<string, unknown>,
  options?: ParseOptions,
): string[] // nunca null

function getFieldWarningsAsync<S extends Shape>(/* mismos params */): Promise<string[]>
```

Re-parsea `{ ...allData, [field]: value }` contra `schema` y devuelve solo los mensajes no
bloqueantes (`'warning'`/`'info'`) de `field` — nunca sus errores bloqueantes. Es standalone
porque el `ValidatorFn`/`.errors` de Angular no tiene concepto de "no bloqueante" (ver
[../../guides/es/warnings.md](../../guides/es/warnings.md)). Devuelve `[]`, nunca `null`, cuando
el campo no tiene warnings, así los llamadores pueden renderizar el resultado sin condiciones.

```ts
this.form.get('password')!.valueChanges.subscribe((value) => {
  this.passwordWarnings = getFieldWarnings(schema, 'password', value, this.form.getRawValue());
});
```

---

## `getFieldMeta(schema, field)`

```ts
function getFieldMeta<S extends Shape>(
  schema: ObjectSchema<S>,
  field: keyof S,
): Record<string, unknown> | undefined
```

Lee de vuelta lo que se haya pasado a la llamada `.meta({...})` de `field` (p. ej.
`.meta({ label: 'Email', widget: 'email' })` → `{ label: 'Email', widget: 'email' }`), así un
template puede auto-renderizar una etiqueta/placeholder/widget sin acceder directamente a la
`_metaInfo` interna de `schema.shape`.

```ts
const schema = vv.object({ email: vv.string().email().meta({ label: 'Email' }) });
getFieldMeta(schema, 'email'); // { label: 'Email' }
```

---

## `validateArrayItem(schema, field, value, options?)` / `validateArrayItemAsync(...)`

```ts
function validateArrayItem<S extends Shape>(
  schema: ObjectSchema<S>,
  field: keyof S,
  value: unknown,
  options?: ParseOptions,
): string[] | null

function validateArrayItemAsync<S extends Shape>(/* mismos params */): Promise<string[] | null>
```

Valida un elemento de array contra el schema de **item** de `field` en aislamiento — p. ej.
feedback en vivo en un input de "agregar tag" antes de agregarlo al `FormArray` — sin volver a
correr los propios checks del array (`.min()`/`.max()`/`.arrayUnique()`/etc.), que solo tienen
sentido una vez que el item ya está en el array. Lanza una excepción si `field` no es un campo
`vv.array()` en `schema`. Ver [../../guides/es/array-fields.md](../../guides/es/array-fields.md).

---

## `withDebounce(validator, delayMs?)`

```ts
function withDebounce(validator: AsyncValidatorFn, delayMs = 300): AsyncValidatorFn
```

Envuelve un `AsyncValidatorFn` con un delay de debounce (default 300ms) antes de invocarlo —
usalo con `toAsyncValidator()`/`toAsyncGroupValidator()` siempre que el check async haga una
petición HTTP, así no se dispara en cada tecla presionada.

```ts
asyncValidators: [withDebounce(toAsyncValidator(usernameSchema), 300)]
```

---

## `refreshLocale(locale, form)`

```ts
function refreshLocale(locale: string, form: FormGroup): void
```

Setea el locale global de `vali-valid` (vía el propio `setLocale()` de `vali-valid`) **y**
fuerza a que se vuelva a correr el validador de cada control en `form` para que los mensajes de
error ya mostrados se actualicen de inmediato — el `ValidatorFn` de Angular solo se re-ejecuta
cuando cambia el valor de un control, así que llamar a `setLocale()` solo dejaría mensajes en el
idioma viejo en pantalla hasta que el usuario escriba algo.

```ts
switchLocale(locale: string): void {
  refreshLocale(locale, this.form);
}
```

---

## `bindFileInput(event, control)`

```ts
function bindFileInput(event: Event, control: FormControl): void
```

Lee el archivo seleccionado de un evento `(change)` nativo y lo escribe en `control`, y luego
marca el control como dirty. El `<input type="file">` de Angular no se puede bindear en ambas
direcciones vía `formControlName`, así que cada consumidor repetiría esta misma conexión a mano.

```html
<input type="file" (change)="bindFileInput($event, form.controls['avatar'])" />
```
