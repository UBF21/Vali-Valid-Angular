# Warnings no bloqueantes

`vali-valid` soporta Severity: un check `.refine()`/`.superRefine()` puede etiquetarse con
`{ severity: 'warning' }` o `{ severity: 'info' }` para que fallarlo nunca haga fallar a
`safeParse()`/`safeParseAsync()` — es informativo, no bloqueante.

```ts
const schema = vv.object({
  password: vv.string().refine(
    (v) => /[A-Z]/.test(v),
    'Weak password (no uppercase letter)',
    { severity: 'warning' },
  ),
});
```

## Por qué esto NO está conectado a los validadores de `toFormGroup()`

El contrato `ValidatorFn`/`AsyncValidatorFn` de Angular no tiene concepto de "no bloqueante". Un
control está `VALID` (sin `.errors`) o tiene `.errors` — no hay un tercer estado para "tiene un
mensaje, pero sigue siendo válido". Empujar un warning a `control.errors` lo haría
indistinguible de un error real bloqueante para cualquier consumidor de `form.invalid`/
`control.invalid` (lógica de botón de submit deshabilitado, clases CSS atadas a
`.ng-invalid`, etc.) — exactamente el bug que un warning se supone que evita.

Por eso `toFormGroup()` deja Severity deliberadamente fuera del pipeline de validadores que
construye. Los warnings son una **función standalone que llamás vos mismo**, con la misma forma
que `getFieldMeta()`/`validateArrayItem()` en el resto de este paquete.

## `getFieldWarnings()` / `getFieldWarningsAsync()`

```ts
import { getFieldWarnings } from 'vali-valid-angular';

this.form.get('password')!.valueChanges.subscribe((value) => {
  this.passwordWarnings = getFieldWarnings(
    schema,
    'password',
    value,
    this.form.getRawValue(), // datos de los hermanos — necesario porque un check de warning
                              // dependiente de .when() también necesita el resto del objeto
                              // para evaluarse correctamente
  );
});
```

```html
<input formControlName="password" type="password" />
<p *ngFor="let w of passwordWarnings" class="warning">{{ w }}</p>
```

Firma:

```ts
getFieldWarnings(
  schema: ObjectSchema<Shape>,
  field: keyof Shape,
  value: unknown,
  allData: Record<string, unknown>,
  options?: ParseOptions,
): string[] // nunca null — [] cuando no hay warnings para ese campo
```

Internamente re-parsea `{ ...allData, [field]: value }` contra todo el schema (necesario para
campos dependientes de `.when()`) y filtra los `warnings` del resultado solo a los mensajes de
ese campo. Un warning se recolecta tanto de un parse exitoso (`result.warnings`) como de uno
fallido (`result.error.warnings`) — Severity es independiente del éxito/fallo general.

Usá `getFieldWarningsAsync()` — misma firma, devuelve un `Promise<string[]>` — cuando el schema
del campo (o un hermano del que depende) tenga reglas async.
