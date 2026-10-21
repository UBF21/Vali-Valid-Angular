import type { FormControl } from '@angular/forms';

/**
 * Reads the selected file off a native `(change)` event and writes it into `control` — Angular's
 * `<input type="file">` is not bindable in both directions via `formControlName`, so every
 * consumer otherwise repeats this exact wiring by hand.
 *
 * @example
 * <input type="file" (change)="bindFileInput($event, form.controls.avatar)">
 */
export function bindFileInput(event: Event, control: FormControl): void {
  const files = (event.target as HTMLInputElement | { files: unknown[] | null }).files as ArrayLike<unknown> | null;
  control.setValue(files && files.length > 0 ? files[0] : null);
  control.markAsDirty();
}
