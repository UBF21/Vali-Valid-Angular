# vali-valid-angular

Adaptador de Angular para [vali-valid](https://www.npmjs.com/package/vali-valid) v4 — conecta un
schema `vv.object({...})` con los Reactive Forms nativos de Angular (`FormGroup`/`FormArray`/
`FormControl`), con validación cross-field, formularios anidados, reglas asíncronas y un snapshot
tipado en el submit.

[![npm version](https://img.shields.io/npm/v/vali-valid-angular.svg)](https://www.npmjs.com/package/vali-valid-angular)
[![license](https://img.shields.io/npm/l/vali-valid-angular.svg)](./LICENSE)

[🇬🇧 English](./README.md) | 🇪🇸 Español

> **v2.0.0 es un rewrite con breaking changes.** v1.x envolvía el builder `rule()` de `vali-valid`
> v3. v2 envuelve en cambio los schemas de `vali-valid` v4 (`vv.string()`, `vv.object()`, ...).
> Ver `CHANGELOG.md`.

---

## Por qué este adaptador es distinto

Los adaptadores de React, Vue y Svelte para `vali-valid` traen cada uno su propia capa de estado
de formulario (un hook/composable estilo `FormController` que maneja valores, flags
touched/dirty y errores). **Este no** — y es una decisión deliberada, no una feature faltante.

Angular ya tiene su propia capa de estado de formularios, madura y de primera clase: Reactive
Forms. `FormGroup`/`FormArray`/`FormControl` ya manejan valores, estado dirty/touched/pristine y
status (`VALID`/`INVALID`/`PENDING`), y el resto del ecosistema Angular (`formControlName`,
`AsyncPipe`, componentes custom con `ControlValueAccessor`, Material/CDK) está construido para
conectarse justo ahí. Agregar un segundo contenedor de estado por encima significaría que cada
consumidor termina peleando contra dos fuentes de verdad, o ignorando Reactive Forms directamente
— un resultado peor que adaptarse a lo que ya existe.

Por eso `vali-valid-angular` es un conjunto de **funciones puente**: toman un schema de
`vali-valid` y devuelven un `ValidatorFn`/`AsyncValidatorFn` nativo, o (vía `toFormGroup()`) un
árbol completo de `FormGroup` con esos validadores ya conectados campo por campo. Angular es dueño
del estado; `vali-valid` es dueño de las reglas. Nada de esto reemplaza a `FormGroup`,
`FormBuilder` ni a `formControlName` — seguís usándolos exactamente como indica la documentación
de Angular.

---

## Instalación

```bash
npm install vali-valid vali-valid-angular
```

| Dependencia de peer | Versión mínima |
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

      <button type="submit" [disabled]="form.invalid">Iniciar sesión</button>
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
      console.log(result.data); // { email: string; password: string }, ya validado
    }
  }
}
```

`toFormGroup()` construye un `FormControl` por campo (con el validador correcto ya conectado), y
`getTypedValue()` re-valida al momento del submit y devuelve un `result.data` tipado y
garantizado válido — nunca el `form.value` sin tipar.

---

## Features

### `FormGroup`/`FormArray` anidados a partir de un solo schema

`toFormGroup()` recorre recursivamente los campos `vv.object()`/`vv.array()` anidados,
construyendo los `FormGroup`/`FormArray` correspondientes — sin anidar manualmente
`fb.group()`/`fb.array()`:

```ts
const schema = vv.object({
  address: vv.object({ zip: vv.string() }),
  contacts: vv.array(vv.object({ name: vv.string() })),
});

const form = toFormGroup(fb, schema, { initial: { contacts: [{ name: 'Ana' }] } });

form.get('address.zip');                   // FormControl
(form.get('contacts') as FormArray).at(0);  // FormGroup
```

### RuleSets para wizards multi-paso

Etiquetá checks con `{ ruleSet: '...' }` y restringí cuáles corren en cada paso vía
`toFormGroup({ ruleSets })` — pasá el **mismo** `ruleSets` a `getTypedValue()` en el submit final,
o un check etiquetado solo para el paso 2 puede resurgir silenciosamente en un submit del paso 1:

```ts
const form = toFormGroup(fb, schema, { ruleSets: ['step1'] });
// ...más adelante, en el submit final:
const result = getTypedValue(form, schema, { ruleSets: ['step1', 'step2'] });
```

Ver [`docs/guides/es/rulesets-wizards.md`](./docs/guides/es/rulesets-wizards.md) para el ejemplo
completo de wizard.

### Warnings standalone para Severity no bloqueante

El `ValidatorFn`/`.errors` de Angular no tiene concepto de "no bloqueante" — un control está
`VALID` o tiene errores. Por eso los checks de severidad `'warning'`/`'info'` nunca se empujan a
`form.errors`. Llamá vos mismo a `getFieldWarnings()`/`getFieldWarningsAsync()`, por ejemplo en
`valueChanges`:

```ts
this.form.get('password')!.valueChanges.subscribe((value) => {
  this.passwordWarnings = getFieldWarnings(schema, 'password', value, this.form.getRawValue());
});
```

### Validador por campo vs. validador de grupo — y por qué importa

`toFormGroup()` le da a la mayoría de los campos su **propio** `ValidatorFn`/`AsyncValidatorFn`, y
solo enruta un campo al validador compartido de grupo cuando genuinamente necesita contexto de
todo el objeto (un campo `.when()`, o cualquiera que tenga un check `.superRefine()`). No es una
optimización arbitraria — el propio `AbstractControl._calculateStatus()` de Angular se niega a
correr el validador **async** de un `FormGroup` mientras cualquier control descendiente esté
`INVALID`. Un único validador de grupo para todos los campos significa que un campo requerido
vacío al cargar la página deja silenciosamente sin ejecutar cualquier check async independiente
(p. ej. "username ya tomado") en todo el formulario. Separar ambos casos elimina ese modo de falla
para todo campo que no necesita realmente contexto de sus hermanos. Detalle completo:
[`docs/guides/es/architecture.md`](./docs/guides/es/architecture.md).

---

## Documentación

- Guías: [`docs/guides/en/`](./docs/guides/en/) · [`docs/guides/es/`](./docs/guides/es/)
  - [Quickstart](./docs/guides/es/quickstart.md)
  - [Arquitectura — por qué funciones puente, no una librería de estado de formulario](./docs/guides/es/architecture.md)
  - [RuleSets y wizards multi-paso](./docs/guides/es/rulesets-wizards.md)
  - [Warnings no bloqueantes](./docs/guides/es/warnings.md)
  - [Formularios y arrays anidados](./docs/guides/es/nested-forms-and-arrays.md)
  - [Validación de items de array](./docs/guides/es/array-fields.md)
- Referencia de API: [`docs/api/en/`](./docs/api/en/) · [`docs/api/es/`](./docs/api/es/)
  - [`toValidator`/`toAsyncValidator`/`toGroupValidator`/`toAsyncGroupValidator`](./docs/api/es/to-validator-functions.md)
  - [`toFormGroup`](./docs/api/es/to-form-group.md)
  - [Helpers — `getTypedValue`, `getFieldWarnings`, `getFieldMeta`, `validateArrayItem`, `withDebounce`, `refreshLocale`, `bindFileInput`](./docs/api/es/helpers.md)
- [CHANGELOG.md](./CHANGELOG.md)

---

## Contribuir

Issues y PRs van al tracker del monorepo principal de `vali-valid`:
[github.com/UBF21/Vali-Valid/issues](https://github.com/UBF21/Vali-Valid/issues). Corré
`npm test` antes de abrir un PR — la suite cubre cada función puente y la separación de
validadores por campo/grupo descrita arriba.

## Licencia

MIT
