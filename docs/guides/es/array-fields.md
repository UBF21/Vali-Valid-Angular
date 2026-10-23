# Campos de array: validación de item en vivo antes de agregarlo

Cuando un usuario está escribiendo un item nuevo para agregar a un `FormArray` (un input de
"agregar tag", una fila nueva en una lista dinámica), normalmente querés validarlo *antes* de
agregarlo al array — no después, y no contra los propios checks del array (`.min()`/`.max()`/
`.arrayUnique()`), que solo tienen sentido una vez que el item realmente pertenece al array.

`validateArrayItem()` / `validateArrayItemAsync()` validan un valor contra el schema de **item**
de un campo array, en aislamiento.

```ts
import { vv } from 'vali-valid';
import { validateArrayItem } from 'vali-valid-angular';

const schema = vv.object({
  tags: vv.array(vv.string().min(2)).arrayUnique().min(1),
});

validateArrayItem(schema, 'tags', 'a');   // ['String must be at least 2 characters'] — nivel de item
validateArrayItem(schema, 'tags', 'ok');  // null — item válido
```

Nota lo que deliberadamente **no** se chequea acá: `arrayUnique()` y el propio `.min(1)` del
array no son evaluados por `validateArrayItem()` — esos solo tienen sentido contra el array ya
confirmado, y ya están cubiertos en vivo por el validador de contenedor propio del array (ver
[nested-forms-and-arrays.md](./nested-forms-and-arrays.md)) una vez que el item se agrega
efectivamente.

## Ejemplo: un input de "agregar tag"

```ts
@Component({ /* ... */ })
export class TagsFieldComponent {
  schema = vv.object({ tags: vv.array(vv.string().min(2)).arrayUnique() });
  form = toFormGroup(this.fb, this.schema);
  draftTag = '';
  draftError: string | null = null;

  constructor(private fb: FormBuilder) {}

  get tagsArray(): FormArray {
    return this.form.get('tags') as FormArray;
  }

  onDraftChange(value: string): void {
    this.draftTag = value;
    const errors = validateArrayItem(this.schema, 'tags', value);
    this.draftError = errors?.[0] ?? null;
  }

  addTag(): void {
    if (this.draftError || !this.draftTag) return;
    this.tagsArray.push(this.fb.control(this.draftTag));
    this.draftTag = '';
  }
}
```

## Schemas de item async

```ts
const schema = vv.object({
  invitees: vv.array(vv.string().email().refine(isNotAlreadyInvited, 'Already invited')),
});

const errors = await validateArrayItemAsync(schema, 'invitees', 'new@example.com');
```

## Firmas

```ts
validateArrayItem(schema, field, value, options?): string[] | null
validateArrayItemAsync(schema, field, value, options?): Promise<string[] | null>
```

Ambas lanzan una excepción si `field` no es efectivamente un campo `vv.array()` en `schema` —
esto es un error de programación (nombre de campo equivocado, o el schema cambió de forma), no un
fallo de validación, por eso se lanza en vez de devolverse como resultado.
