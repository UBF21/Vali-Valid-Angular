# Arquitectura: funciones puente, no una librería de estado de formulario

## Los otros adaptadores manejan el estado. Este no.

`vali-valid-react`, `vali-valid-vue` y `vali-valid-svelte` traen cada uno un hook/composable
estilo `FormController`: maneja los valores de los campos, los flags dirty/touched y el mapa de
errores actual, y el componente simplemente lee de ahí.

`vali-valid-angular` no tiene equivalente. No hay ninguna instancia de `FormController` en este
paquete. No es una feature faltante — el módulo Reactive Forms de Angular ya *es* una capa de
estado de formulario madura y de primera clase. `FormGroup`/`FormArray`/`FormControl` ya manejan
valores, flags dirty/touched/pristine y status (`VALID`/`INVALID`/`PENDING`/`DISABLED`).
Introducir un segundo contenedor de estado por encima competiría con Reactive Forms por la
propiedad de los mismos datos, o forzaría a cada consumidor a evitar `formControlName`,
`AsyncPipe` y componentes custom basados en `ControlValueAccessor` — la forma normal de hacer
cualquier cosa en una app Angular.

Por eso, cada export de este paquete es una **función puente**: toma un schema de `vali-valid` y
devuelve algo que el `AbstractControl` de Angular ya sabe consumir de forma nativa — un
`ValidatorFn`, un `AsyncValidatorFn`, o (vía `toFormGroup()`) un árbol entero de `FormGroup`/
`FormArray` con esos ya conectados. Seguís construyendo tu UI con `formControlName`,
`[formGroup]`, `FormBuilder`, y cualquier otra API normal de Reactive Forms exactamente como
describe la propia documentación de Angular.

## El problema real que resuelve `toFormGroup()`: validador por campo vs. validador de grupo

`toFormGroup()` podría, en principio, conectar un único validador a nivel de `FormGroup` que
re-parsea todo el objeto en cada cambio y distribuye los errores de cada campo con
`setErrors()`. De hecho, eso es lo que hacía una versión temprana de este adaptador — y tiene un
bug real, visible para el usuario.

**La regla del propio motor de Angular:** `AbstractControl._calculateStatus()` — algo que un
adaptador no puede desactivar — se niega a invocar el validador **async** de un `FormGroup`
mientras cualquier control descendiente ya reporte `INVALID`. Esto es un diseño deliberado de
Angular, no un bug de Angular.

**Por qué esto rompe un único validador de grupo:** imaginá un formulario con un check async de
"¿este username ya está tomado?" en un campo, y un campo requerido común en otro. Al cargar la
página, el campo requerido está vacío → `INVALID`. Si ambos campos son validados por un único
`AsyncValidatorFn` compartido a nivel de grupo, Angular ahora se niega a llamar a ese validador
**en absoluto** — así que el check de username nunca corre, sin importar cuánto espere el
usuario ni qué escriba en el campo de username — hasta que todos los demás campos del formulario
pasen a ser válidos primero. Esta es una regresión del caso común, no un edge case: "un campo
requerido empieza vacío" describe a la mayoría de los formularios reales en su primer render.

## La solución: separar los campos según si realmente necesitan contexto de sus hermanos

`toFormGroup()` recorre el schema y clasifica cada campo en uno de dos grupos:

1. **Comprobadamente libre de contexto — recibe su propio validador.** Un campo plano, un campo
   solo con `.refine()`, un objeto anidado, o un array anidado cuyos propios checks sean
   `.refine()`-based (no `.superRefine()`) es seguro de validar en total aislamiento. Recibe un
   `ValidatorFn`/`AsyncValidatorFn` real por campo/contenedor (`toValidator`/`toAsyncValidator`/
   los helpers internos de validador de contenedor), conectado directamente a ese único
   `AbstractControl`. Angular recalcula el status de ese control en cada cambio sobre *ese control
   únicamente* — ningún hermano puede dejarlo sin ejecutar. Un schema compuesto enteramente por
   este tipo de campos no recibe **ningún** validador a nivel de grupo: `form.validator`/
   `form.asyncValidator` son ambos `null`.

2. **Propiedad del grupo — sin validador por campo; lo maneja el validador de grupo
   compartido.** Un campo es de propiedad del grupo si usa `.when()` sobre sí mismo (que necesita
   `ctx.parent` — solo poblado durante un parse de todo el objeto), *o* si lleva un check
   `.superRefine()` en cualquier parte de su propia cadena. El caso de `.superRefine()` es
   deliberadamente conservador: a diferencia de `.refine()` (que nunca recibe un argumento `ctx`,
   y por lo tanto es comprobadamente incapaz de leer hermanos), el callback de `.superRefine()`
   *sí* recibe un `ctx` que puede leer `ctx.parent` — es un check cross-field hecho a mano,
   equivalente a `.when()`. No hay forma de saber desde afuera si un `.superRefine()` dado
   realmente lee `ctx.parent` o no, así que todos se tratan como si pudieran hacerlo.

El recorrido de clasificación (`collectGroupOwnedPaths()` en `src/to-form-group.ts`) recurre en
objetos anidados (un campo `.when()` tres niveles abajo en `vv.object()`s anidados se detecta
correctamente) pero deliberadamente **no** recurre en items de `vv.array()` — un check `.when()`
dentro de un elemento de array de tamaño dinámico no puede recibir un dot-path estático de
Angular de antemano. Esos campos específicos recurren en cambio al validador de contenedor propio
del array; ver [nested-forms-and-arrays.md](./nested-forms-and-arrays.md).

```ts
const schema = vv.object({
  email: vv.string().email(),                                   // independiente — validador propio
  username: vv.string().refine(checkTaken, 'Username taken'),   // independiente — validador async propio
  country: vv.string(),                                         // independiente — validador propio
  state: vv.string().when('country', { is: 'US', then: vv.string().min(1) }), // propiedad del grupo
});

const form = toFormGroup(fb, schema);
form.get('email')!.validator;         // función
form.get('username')!.asyncValidator; // función — a salvo de starvation, independiente de 'country'/'state'
form.get('state')!.validator;         // null — lo maneja el validador de grupo
```

## Limitación residual y documentada

Un campo con `.when()` o con un check `.superRefine()` sigue pasando por el validador de grupo
compartido, y ese validador de grupo sigue sujeto a la misma regla del motor de Angular de
arriba — así que el check async de *ese campo específico* puede seguir retrasándose mientras otro
campo independiente está inválido. Esto es estrictamente más acotado que el bug original (solo
afecta a campos `.when()`/`.superRefine()`, no a todos los campos del formulario), y es
intrínseco a necesitar contexto de todo el objeto en primer lugar: no hay forma de darle a ese
campo un validador aislado y auto-reparable sin arriesgarse a un resultado incorrecto por falta
de datos de sus hermanos — exactamente la clase de bug que la propia implementación de `.when()`
ya estaba construida para evitar.
