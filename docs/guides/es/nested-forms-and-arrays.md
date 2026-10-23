# Formularios y arrays anidados

`toFormGroup()` recorre recursivamente cada campo `vv.object()`/`vv.array()` del schema que le
pasás, construyendo el control nativo de Angular correspondiente:

- un campo `vv.object()` anidado → un `FormGroup` anidado
- un campo `vv.array()` anidado → un `FormArray` (de `FormGroup`s si el schema de item del array
  es a su vez un `vv.object()`, de `FormControl`s simples en caso contrario)

```ts
import { vv } from 'vali-valid';
import { toFormGroup } from 'vali-valid-angular';

const schema = vv.object({
  address: vv.object({
    street: vv.string(),
    zip: vv.string(),
  }),
  contacts: vv.array(
    vv.object({
      name: vv.string(),
      email: vv.string().email(),
    }),
  ),
});

const form = toFormGroup(fb, schema, {
  initial: { contacts: [{ name: 'Ana', email: 'ana@example.com' }] },
});

form.get('address.zip');                    // FormControl
(form.get('contacts') as FormArray).at(0);   // FormGroup
form.get('contacts.0.name')!.value;          // 'Ana'
```

## Template

```html
<form [formGroup]="form">
  <div formGroupName="address">
    <input formControlName="street" />
    <input formControlName="zip" />
  </div>

  <div formArrayName="contacts">
    <div *ngFor="let contact of contactsArray.controls; let i = index" [formGroupName]="i">
      <input formControlName="name" />
      <input formControlName="email" />
    </div>
  </div>
</form>
```

```ts
get contactsArray(): FormArray {
  return this.form.get('contacts') as FormArray;
}
```

## Agregar/quitar items del array

`toFormGroup()` solo corre una vez, al construir el formulario — no se suscribe a cambios de
longitud del array. Para agregar un item nuevo, construí su control de la misma manera en que lo
haría el schema de item de `vv.array()`, y agregalo vos mismo al `FormArray` activo:

```ts
addContact(): void {
  const itemGroup = this.fb.group({ name: [''], email: ['', toValidator(vv.string().email())] });
  this.contactsArray.push(itemGroup);
}

removeContact(index: number): void {
  this.contactsArray.removeAt(index);
}
```

Para validación en vivo de un item *antes* de agregarlo al array (p. ej. un input de "agregar
tag"), ver [array-fields.md](./array-fields.md) y `validateArrayItem()` en vez de empujar un
valor a medio escribir directamente al `FormArray`.

## Checks propios del contenedor: `.min()`, `.max()`, `.refine()` sobre el contenedor mismo

Un objeto o array anidado también puede llevar sus propios checks — no sobre sus campos/items,
sino sobre el contenedor como un todo:

```ts
const schema = vv.object({
  tags: vv.array(vv.string()).min(2, 'Add at least 2 tags'),
  range: vv.object({ start: vv.number(), end: vv.number() }).refine(
    (v) => v.end > v.start,
    'end must be after start',
  ),
});
```

`toFormGroup()` conecta un validador de contenedor dedicado para estos — el propio `.min()` de
`tags` y el propio `.refine()` de `range` aparecen ambos en vivo, como
`form.get('tags')!.errors`/`form.get('range')!.errors`, sin volver a correr en cada tecla
presionada en un campo no relacionado. Esto solo es posible porque estos checks son
comprobadamente libres de contexto (sin `.when()`/`.superRefine()` en ningún lado del
contenedor) — ver [architecture.md](./architecture.md) para la separación completa entre
validador por campo y validador de grupo.

## Los checks cross-field siguen viendo todo el árbol

Un `.when()` o un `.refine()` a nivel raíz en cualquier parte del schema — incluso anidado
varios niveles abajo — se detecta y se enruta al validador de grupo (posiblemente anidado), que
re-parsea ese sub-árbol completo con contexto completo de sus hermanos en cada cambio:

```ts
const schema = vv.object({
  shipping: vv.object({
    country: vv.string(),
    state: vv.string().when('country', { is: 'US', then: vv.string().min(1) }),
  }),
});
```

## Limitación conocida: `.when()` dentro de un item de array

El recorrido de clasificación de `toFormGroup()` **no** recurre en items de `vv.array()` — un
check `.when()` dentro de un elemento de array de tamaño dinámico no puede recibir un dot-path
fijo y estático de Angular de antemano (la longitud del array, y por lo tanto el índice de cada
item, puede cambiar en runtime). Esos campos específicos recurren al validador de contenedor
propio del array en vez de obtener la separación precisa entre validador por campo/de grupo
descrita en [architecture.md](./architecture.md). Es una limitación conocida y documentada — no
un bug.
