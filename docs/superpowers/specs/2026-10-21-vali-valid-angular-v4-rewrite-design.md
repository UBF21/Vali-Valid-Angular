# vali-valid-angular — rewrite para vali-valid v4 (diseño)

**Fecha:** 2026-10-21
**Estado:** Aprobado por el usuario, listo para `writing-plans`.

## Contexto y objetivo

`vali-valid-angular` es estructuralmente distinto a los otros tres adaptadores
(`vali-valid-react`/`vali-valid-svelte`/`vali-valid-vue`): no es un hook/composable de
form-state — son funciones puente que envuelven reglas de `vali-valid` en `ValidatorFn`/
`AsyncValidatorFn` nativos de Angular Reactive Forms (`FormBuilder`/`FormGroup`/`FormControl`).
Angular ya maneja el form state; este adapter nunca necesitó (ni necesita ahora) un
`FormController`.

Estado actual (v1.0.3, API v3): 5 archivos fuente (`to-validator.ts`, `to-async-validator.ts`,
`to-form-group.ts`, `with-debounce.ts`, `refresh-locale.ts`), todos rotos contra v4 porque
`rule()`/`RuleBuilder` y la clase `ValiValid` fueron **eliminados** del core (confirmado — no
existen en `src/index.ts` de `vali-valid`). `setLocale`/`getLocale`/`Locale` **siguen existiendo
sin cambios**.

El reemplazo natural: cada `Schema` v4 expone `.safeParse(input, options)` /
`.safeParseAsync(input, options)` que nunca tiran excepción cuando el schema es sync — exactamente
lo que un `ValidatorFn`/`AsyncValidatorFn` necesita, aplicado a un schema de un solo campo
(`vv.string().email()`) o a un `vv.object({...})` completo para validación cross-field.

Decisión explícita del usuario: este rewrite no se limita a portar 1:1 la API v3→v4 — agrega
valor real aprovechando lo que v4 da y Reactive Forms puro no da gratis (validación cross-field
declarativa, formularios anidados, re-validación tipada al submit), sin inventar superficie sin
caso de uso (se descartó explícitamente sincronizar enable/disable de controles por `.when()` y
envolver `vv.codec()` como transformación de valor — eso no es responsabilidad de un adapter de
validación).

## Decisiones cerradas

### 1. Superficie pública — funciones y cambios

| Función | Qué hace | Cambio vs. v1.0.3 |
|---|---|---|
| `toValidator(schema)` | `ValidatorFn` desde un schema de UN campo | Reescrita: `RuleBuilder`/`ValiValid` → `Schema.safeParse()`. **Guard nuevo**: si `schema._hasAsync` es `true`, tira un error claro en tiempo de construcción del validator ("este schema tiene reglas async — usá toAsyncValidator()"), no espera a que el `ValidatorFn` explote dentro del ciclo de change detection de Angular. **Limitación documentada** (no evitable por código — ver "Hallazgo sobre `.when()`" más abajo): si `schema` usa `.when()`, este validator standalone NO tiene acceso a los campos hermanos (`ctx.parent` queda vacío fuera de un parse de objeto completo) y puede dar un resultado incompleto. Documentado en el README con una nota explícita: para schemas con `.when()`, usar `toFormGroup`/`toGroupValidator`, no `toValidator` aislado. |
| `toAsyncValidator(schema)` | `AsyncValidatorFn` desde un schema de UN campo (incl. `.refine(async fn)`, `vv.image().dimensions()`, etc.) | Reescrita: → `Schema.safeParseAsync()`. Misma limitación de `.when()` documentada que `toValidator`. |
| `toGroupValidator(objectSchema)` | **Nuevo.** `ValidatorFn` a nivel `FormGroup`: corre `objectSchema.safeParse(form.value)` (con contexto completo de hermanos — acá sí resuelve `.when()` correctamente, porque cada campo se parsea dentro del objeto, no aislado) y reparte cada error a su `FormControl` vía `setErrors()`, usando las claves de `.flatten()` (`'address.zip'`) como path de Angular (`form.get('address.zip')`) — coincide 1:1, confirmado leyendo `error.ts`. **Guard**: si `objectSchema._hasAsync` es `true`, tira el mismo error de "usá la versión async" que `toValidator`. |
| `toAsyncGroupValidator(objectSchema)` | **Nuevo.** Hermano async de `toGroupValidator` — necesario porque un `vv.object({...})` es async-wide si CUALQUIER campo adentro es async (ej. `vv.image().dimensions()`) o si el objeto tiene su propio `.refine(async fn)`/`.superRefine()` async. Misma lógica de reparto de errores, vía `safeParseAsync`. |
| `toFormGroup(fb, objectSchema, options?)` | Construye el `FormGroup` completo desde UN `vv.object({...})` — ver sección 2 | Reescrita + superficie nueva (ver abajo) |
| `getTypedValue(form, objectSchema)` | **Nuevo.** Re-corre `objectSchema.safeParse(form.getRawValue())` al momento del submit y devuelve `{ success: true, data: T } \| { success: false, error: ValiValidError }` — mismo principio que el snapshot-antes-de-await de `handleSubmit` en React/Vue/Svelte: el dato que se envía es el que realmente se validó, tipado, con cualquier `coerce`/`transform`/`default` del schema ya aplicado — no el raw `form.value`. | Nuevo |
| `withDebounce(validator, delayMs?)` | Debounce de un `AsyncValidatorFn` | **Sin cambios** — no toca `RuleBuilder` |
| `refreshLocale(locale, form)` | Fuerza re-validación de todos los controles tras un cambio de locale | **Sin cambios** — `setLocale`/`getLocale` siguen igual en v4 |
| `bindFileInput(event, control)` | **Nuevo.** Helper mínimo para el gotcha de `<input type="file">` (no es bindable en dos sentidos vía `formControlName` — hay que leerlo del evento `change` y hacer `control.setValue(file)` a mano). Reemplaza el boilerplate de 3 líneas que cada consumidor repetiría. | Nuevo |

Error shape sin cambios: `{ valiValid: string[] }` por control. Errores de `.refine()`/
`.superRefine()` a nivel del objeto completo (sin `path`, `issue.path.length === 0`) **no**
intentan `form.get('')` — se exponen como el error propio del `FormGroup` devuelto por
`toGroupValidator`/`toAsyncGroupValidator` (mismo shape `{ valiValid: string[] }`, pero en
`form.errors`, no en `control.errors`).

### 2. `toFormGroup` — fuente única de verdad

**Hallazgo clave (verificado contra el código real de `vali-valid`, no asumido)**: `.when()` no es
un método de `ObjectSchema` — es `Schema.when()` en la clase base, aplicado SOBRE UN CAMPO
(`vv.string().when('country', {...})`), y lee a sus hermanos vía `ctx.parent`, disponible
únicamente cuando ese campo se parsea DENTRO de su objeto contenedor. Un `ValidatorFn` por-campo
aislado (sin `ctx.parent`) nunca tiene esa referencia — así que validar cada campo por separado Y
el objeto completo en paralelo es, como mínimo, redundante, y en el caso de campos con `.when()`,
**incorrecto** (el per-field no vería a sus hermanos). Además, dos validators separados (per-field
+ group) escribiendo sobre el mismo `control.errors` vía rutas distintas (retorno de `ValidatorFn`
vs. `setErrors()` manual) introduce una carrera real cuando ambos son async y pueden resolver en
cualquier orden.

**Decisión de diseño que esto fuerza**: `toFormGroup` NO adjunta ningún `ValidatorFn`/
`AsyncValidatorFn` por-campo. Construye `FormControl`s "pelados" (sin validators propios) y
adjunta **un solo validator, siempre, a nivel `FormGroup`** (`toGroupValidator` o
`toAsyncGroupValidator`, elegido por `objectSchema._hasAsync` — sin excepción, sin heurística de
"¿tiene checks propios?": cada campo de la composición YA es parte de lo que el group-validator
valida). Ese único validator corre `objectSchema.safeParse()`/`safeParseAsync()` completo (con
contexto correcto para cualquier `.when()`) y reparte cada error a su control vía `setErrors()` —
Angular refleja eso en `control.errors` de cada hijo automáticamente, sin necesitar un segundo
validator por campo. Una sola fuente de verdad, sin carrera posible.

Además deriva:

- **Formularios anidados reales**: si un campo es `vv.object({...})` anidado → `FormGroup`
  anidado (recursivo, vía el accessor público `ObjectSchema.shape`); si es
  `vv.array(elementSchema)` → `FormArray` (vía el accessor público `ArraySchema.item`) de
  `FormGroup`s si `item` es a su vez un `vv.object()`, o de `FormControl`s si es primitivo — uno
  por elemento del `initial` para ese campo, o vacío si no hay `initial`. Gap más grande vs. lo que
  React/Vue/Svelte ya dan gratis (su `form`/`errors` ya maneja estructuras anidadas vía
  `reactive`/proxies).
- **`initial` automático desde `.default()`**: no hay getter directo del valor default fuera de un
  parse (`DefaultSchema` no se exporta desde `vali-valid`, confirmado — sin `instanceof` posible
  desde este adapter). La vía soportada y correcta es `fieldSchema.safeParse(undefined)`: si el
  campo tiene un default válido, devuelve `{success:true, data: <default>}`; si no, falla y se usa
  `''`/`null` como hoy. `toFormGroup` usa esto para sembrar `initial` solo cuando el caller no pasa
  un valor explícito para ese campo en `options.initial`.
- `options?: { initial?: Partial<T>; criteriaMode?: 'all' | 'firstError'; locale?: string }` —
  pass-through a `objectSchema.safeParse()`/`safeParseAsync()` (soportado por el core desde v4.3.0,
  no expuesto hoy en el adapter v1.0.3).

Firma: `toFormGroup<S extends Shape, T = ObjectSchema<S>['_output']>(fb: FormBuilder, schema: ObjectSchema<S>, options?: ToFormGroupOptions): FormGroup` — tipado inferido directamente del
`ObjectSchema`, sin que el caller tenga que repetir el tipo `T` a mano (mismo patrón
`GhostForm`-derivado ya usado en los specs de React/Svelte/Vue).

`toValidator`/`toAsyncValidator` siguen existiendo como exports standalone — para quien construye
un `FormControl` suelto SIN pasar por `toFormGroup` (ej. un campo de búsqueda independiente, no
parte de un objeto validado). En ese uso, la limitación de `.when()` sin contexto de hermanos
queda documentada en el README, no evitada por código (no hay forma confiable de detectar
`.when()` desde afuera: `WhenSchema` tampoco se exporta).

### 3. Gotchas de `vv.file()`/`vv.image()` específicos de Angular (documentados + código)

- **`vv.image()` es siempre async** (`.minDimensions()/.maxDimensions()/.dimensions()/
  .aspectRatio()` leen bytes del archivo vía `getImageDimensions()` para sacar ancho/alto).
  `vv.file()` (`.maxSize()/.minSize()/.mimeType()`) es sync. Combinar ambos en un solo schema
  (`vv.image().maxSize(...).dimensions(...)`) propaga `_hasAsync = true` al schema completo — debe
  ir por `toAsyncValidator`, nunca `toValidator`. Esto es exactamente lo que el guard de la sección
  1 previene en tiempo de construcción, no en tiempo de ejecución.
- **SSR (Angular Universal)**: `getImageDimensions()` depende de APIs de browser (`Image`/
  `FileReader`/`createImageBitmap`) — limitación heredada del core, no algo que el adapter pueda
  resolver. Se documenta en el README con un ejemplo de guard `isPlatformBrowser` alrededor de
  cualquier `FormControl` que use `vv.image()` en un componente renderizado en servidor.
- **`<input type="file">` no es bindable en dos sentidos**: resuelto con `bindFileInput()` (sección
  1) — reemplaza el boilerplate manual, documentado con ejemplo completo en el README.

### 4. Testing

- Suite de estrés "ghost project" análoga a React/Svelte/Vue: mismo schema de 13 campos tipo
  "Employee Onboarding" adaptado a Angular — pero además ejercitando específicamente lo que es
  único de este adapter: un campo anidado (`vv.object()`) y uno tipo lista (`vv.array()`) para
  probar la construcción recursiva de `FormGroup`/`FormArray`, un campo `vv.file()`/`vv.image()`
  combinado (sync+async) para probar el guard de `toValidator`, y un campo con `.when()` sobre un
  hermano para probar `toGroupValidator`/`toAsyncGroupValidator` y el reparto de errores por control.
- Tests directos de cada función nueva (`toGroupValidator`, `toAsyncGroupValidator`,
  `getTypedValue`, `bindFileInput`) sin necesidad de montar ningún componente Angular real — todas
  operan sobre `AbstractControl`/`FormGroup`/`FormBuilder` directamente, sin DOM.
- Gate de cobertura: mismo que React/Vue/Svelte — ≥95% líneas/funciones/statements, ≥90% branches.
- Revisión final con `typescript-reviewer` + `silent-failure-hunter` antes de mergear a `main`,
  mismo criterio que los 3 repos anteriores — pedir explícitamente que verifiquen: (a) el guard de
  `_hasAsync` en `toValidator`/`toGroupValidator` realmente previene el throw-dentro-del-ValidatorFn
  en vez de solo documentarlo; (b) el reparto de errores anidados (`'address.zip'` →
  `form.get('address.zip')`) funciona para profundidad ≥2; (c) los errores root-level (sin path) de
  un `.refine()` de objeto completo terminan en `form.errors`, no se pierden ni intentan
  `form.get('')`; (d) `toFormGroup` NO adjunta ningún validator por-campo además del group-validator
  — confirmar que no quedó ninguna ruta donde ambos corren a la vez (la redundancia/carrera que esta
  decisión de diseño existe específicamente para evitar); (e) un campo con `.when()` validado vía
  `toFormGroup`/`toGroupValidator` resuelve correctamente contra sus hermanos.

### 5. Versionado y branching

- `1.0.3` → `2.0.0` (major, breaking).
- Rama `release/2.0.0`, creada desde `main`. Todo el trabajo ahí.
- Merge local (`--ff-only`) a `main` al terminar. **Nada se pushea a `origin`** (mismo criterio que
  los 3 repos anteriores — confirmado explícitamente que esto aplica también a Angular tras la
  pregunta sobre un PR en Vue, que se canceló).
- `release/2.0.0` se conserva (no se borra) — reservada para el futuro PR de publicación a npm.
- `CHANGELOG.md` nuevo (no existe hoy), misma estructura Keep-a-Changelog.
- `peerDependencies.vali-valid`: `>=4.3.0` (era `>=3.0.0`). `@angular/common`/`@angular/core`/
  `@angular/forms` sin cambios (`>=15.0.0`).
- `devDependencies.vali-valid`: `file:../Vali-Valid` durante desarrollo local; `docs/
  RELEASE_CHECKLIST.md` análogo a los de React/Svelte/Vue documenta el swap antes de publicar.

## Reglas de incorporación

- Ningún helper nuevo reimplementa su propia lógica de parseo/error-mapping — todo pasa por
  `Schema.safeParse()`/`safeParseAsync()` y `ValiValidError.flatten()` del core.
- `toFormGroup` es la única función que construye estructura (`FormGroup`/`FormArray` anidados) Y
  la única que decide qué validator(s) adjuntar — siempre y únicamente el group-validator a nivel
  `FormGroup`, nunca validators por-campo en paralelo (ver sección 2, "Hallazgo clave"/"Decisión de
  diseño"). `toValidator`/`toAsyncValidator`/`toGroupValidator`/`toAsyncGroupValidator` siguen
  siendo utilidades standalone exportadas para quien arma su `FormGroup`/`FormControl` a mano sin
  pasar por `toFormGroup` — con la limitación de `.when()` documentada, no evitada por código.
- Fuera de alcance, descartado explícitamente: sincronizar enable/disable de controles según
  `.when()` (Angular ya lo resuelve bien en el template con `*ngIf`/`[disabled]`), y envolver
  `vv.codec()` para transformar el valor del control (eso es transformación, no validación — fuera
  del rol de este adapter).
- Nada de esto requiere cambios en `vali-valid` (core) — todo lo que se necesita
  (`_hasAsync`, `.safeParse()`/`.safeParseAsync()`, `.flatten()`, `.default()`, `ParseOptions`) ya
  existe desde v4.0.0–v4.3.0.
