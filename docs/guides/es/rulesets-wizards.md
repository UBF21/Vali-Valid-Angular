# RuleSets y wizards multi-paso

`vali-valid` permite etiquetar un check `.refine()`/`.superRefine()` con `{ ruleSet: '...' }`. Un
check sin etiquetar siempre corre; uno etiquetado solo corre cuando su tag está incluido en el
array `ruleSets` pasado a `safeParse()`/`safeParseAsync()`. Así es como un wizard multi-paso
puede validar "solo lo visible en el paso actual" sin dividir el formulario en varios schemas.

`toFormGroup()` y `getTypedValue()` aceptan ambos una opción `ruleSets?: string[]`, que
reenvían directamente a cada validador que construyen/ejecutan internamente.

## El gotcha que esta guía busca prevenir

**Pasá el mismo `ruleSets` exacto tanto a `toFormGroup()` como a `getTypedValue()` para un mismo
formulario.** Este fue un gap real (corregido en la v2.4.1): `getTypedValue()` solía re-validar
con *todos* los checks sin condición, sin importar lo que se le indicó a `toFormGroup()` que
mostrara inline. Un formulario de un solo paso podía enviarse sin problemas y luego fallar en
`getTypedValue()` porque un check etiquetado para el paso 2 resurgía silenciosamente — un check
que el usuario ni siquiera había visto todavía en la UI.

## Ejemplo completo: un wizard de registro en 2 pasos

```ts
import { vv } from 'vali-valid';

const signupSchema = vv.object({
  // Campos del paso 1 — los checks sin etiquetar siempre corren, sin importar ruleSets.
  email: vv.string().email(),
  password: vv.string().min(8),

  // Campos del paso 2 — solo se validan cuando 'step2' está en el ruleSets activo.
  companyName: vv.string().refine((v) => v.length > 0, 'Company name is required', { ruleSet: 'step2' }),
  vatNumber: vv
    .string()
    .refine((v) => /^[A-Z]{2}\d{8}$/.test(v), 'Invalid VAT number', { ruleSet: 'step2' }),
});
```

> `{ ruleSet: '...' }` es el objeto de opciones del tercer argumento de `.refine()`/
> `.superRefine()` — un check sin tag `ruleSet` siempre corre, sin importar el valor de
> `ruleSets`.

```ts
@Component({ /* ... */ })
export class SignupWizardComponent implements OnInit {
  form!: FormGroup;
  step = 1;

  constructor(private fb: FormBuilder) {}

  ngOnInit(): void {
    // Paso 1: solo los checks del paso 1 (sin etiquetar) están activos en el formulario.
    this.form = toFormGroup(this.fb, signupSchema, { ruleSets: ['step1'] });
  }

  goToStep2(): void {
    this.step = 2;
    // Reconstruir para que los checks del paso 2 (companyName, vatNumber) también se activen.
    this.form = toFormGroup(this.fb, signupSchema, {
      ruleSets: ['step1', 'step2'],
      initial: this.form.getRawValue(), // conservar lo que el usuario ya escribió
    });
  }

  onSubmit(): void {
    // Mismo ruleSets que el paso actual del formulario — nunca re-validar contra checks que
    // el usuario todavía no vio un campo para.
    const activeRuleSets = this.step === 1 ? ['step1'] : ['step1', 'step2'];
    const result = getTypedValue(this.form, signupSchema, { ruleSets: activeRuleSets });
    if (result.success) {
      this.api.signup(result.data);
    }
  }
}
```

## Puntos clave

- Un check **sin etiquetar** (sin `ruleSet`) siempre corre, sin importar el valor de `ruleSets`
  — etiquetar es una restricción opt-in, no una allowlist que excluye silenciosamente todo lo
  demás.
- `ruleSets` afecta a todos los validadores que construye `toFormGroup()`: validadores por campo,
  validadores de contenedor (objeto/array), y el validador de grupo compartido por igual
  (corregido en la v2.4.1 — antes solo el validador de grupo lo respetaba).
- Reconstruir el formulario con `toFormGroup()` otra vez (como en `goToStep2()` arriba) al
  cambiar de paso es la forma más simple de cambiar qué `ruleSets` están activos; pasá `initial`
  con el `getRawValue()` actual para que el usuario no pierda lo que ya escribió.
