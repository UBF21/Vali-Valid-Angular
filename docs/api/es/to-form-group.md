# `toFormGroup`

El punto de entrada principal de este paquete. Construye un `FormGroup` tipado de Angular
completo (posiblemente anidado) a partir de un solo schema `vv.object({...})`.

```ts
function toFormGroup<S extends Shape, T = ObjectSchema<S>['_output']>(
  fb: FormBuilder,
  schema: ObjectSchema<S>,
  options?: ToFormGroupOptions<T>,
): FormGroup
```

## Qué construye

- Un `FormControl` por cada campo de `schema.shape`.
- Un `FormGroup` anidado por cada campo `vv.object()` anidado (recursivo — a cualquier
  profundidad).
- Un `FormArray` por cada campo `vv.array()` — de `FormGroup`s si el schema de item del array es
  un `vv.object()`, de `FormControl`s simples en caso contrario.
- Valores iniciales sembrados por campo en este orden de prioridad: `options.initial[field]`,
  luego el propio `.default()` del campo (leído vía `fieldSchema.safeParse(undefined)` — no hay
  un getter público para el default de un schema), luego `null`.
- Un `ValidatorFn`/`AsyncValidatorFn` sync o async en cada control que es seguro validar en
  aislamiento (el caso común), **o** ningún validador por control para un campo `.when()`/con
  `superRefine` — esos son propiedad exclusiva de un único validador compartido conectado a nivel
  de `FormGroup` (o `FormGroup`/`FormArray` anidado). Ver
  [../../guides/es/architecture.md](../../guides/es/architecture.md) para por qué existe esta
  separación y exactamente qué campos caen en cada grupo.
- Ese validador de grupo compartido se conecta **solo si** al menos un campo realmente lo
  necesita (`groupOwnedPaths.size > 0`) o el propio schema de objeto lleva su propio check
  (`schema._checks.length > 0`). Un schema compuesto enteramente por campos independientes
  obtiene `form.validator`/`form.asyncValidator === null`.

Se llama a `form.updateValueAndValidity()` una vez al final, así `form.invalid`/
`control.errors` ya reflejan los valores iniciales sembrados — sin tick extra ni interacción del
usuario requerida.

## `ToFormGroupOptions<T>`

```ts
interface ToFormGroupOptions<T = any> {
  initial?: Partial<T>;
  criteriaMode?: ParseOptions['criteriaMode'];
  locale?: ParseOptions['locale'];
  ruleSets?: ParseOptions['ruleSets'];
}
```

| Opción | Tipo | Default | Descripción |
|---|---|---|---|
| `initial` | `Partial<T>` | `{}` | Valores iniciales explícitos, por campo. Tiene prioridad sobre el propio `.default()` del campo. |
| `criteriaMode` | `'first' \| 'all'` | default del engine | Reenviado tal cual a cada llamada `schema.safeParse()`/`safeParseAsync()` que hagan los validadores de esta función. |
| `locale` | `Locale` (`'en'\|'es'\|'pt'\|'fr'\|'de'`) | valor global de `setLocale()` | Locale usado para los mensajes de error de este formulario, independiente del locale global de la app. |
| `ruleSets` | `string[]` | corren todos los checks | Restringe los checks `.refine()`/`.superRefine()` etiquetados con un `{ ruleSet: '...' }` coincidente (los checks sin etiquetar siempre corren). Reenviado a todos los validadores que construye esta función — por campo, de contenedor y el validador de grupo compartido por igual. Ver [../../guides/es/rulesets-wizards.md](../../guides/es/rulesets-wizards.md). |

## Ejemplo

```ts
import { vv } from 'vali-valid';
import { toFormGroup } from 'vali-valid-angular';

const schema = vv.object({
  email: vv.string().email(),
  password: vv.string().min(8),
});

this.form = toFormGroup(this.fb, schema, {
  initial: { email: 'prefilled@example.com' },
  locale: 'es',
});
```

## Ejemplo anidado

```ts
const schema = vv.object({
  address: vv.object({ zip: vv.string() }),
  contacts: vv.array(vv.object({ name: vv.string() })),
});

const form = toFormGroup(fb, schema, { initial: { contacts: [{ name: 'Ana' }] } });

form.get('address.zip');                   // FormControl
(form.get('contacts') as FormArray).at(0); // FormGroup
form.get('contacts.0.name')!.value;        // 'Ana'
```

Ver [../../guides/es/nested-forms-and-arrays.md](../../guides/es/nested-forms-and-arrays.md)
para la guía completa de formularios anidados, incluida la limitación conocida de `.when()`
dentro de un item de array.
