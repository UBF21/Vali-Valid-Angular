import '@angular/compiler';
import { describe, it, expect, vi } from 'vitest';
import { FormBuilder } from '@angular/forms';
import { setLocale } from 'vali-valid';
import { refreshLocale } from '../refresh-locale';

// vi.mock (not vi.spyOn on the live namespace object) — the real published package's exports are
// non-configurable, so `vi.spyOn(valiValid, 'setLocale')` throws "Cannot redefine property"
// against the real npm tarball (only worked against the old `file:../Vali-Valid` dev symlink).
vi.mock('vali-valid', async (importOriginal) => {
  const mod = await importOriginal<typeof import('vali-valid')>();
  return { ...mod, setLocale: vi.fn() };
});

describe('refreshLocale', () => {
  it('calls setLocale with the given locale', () => {
    const form = new FormBuilder().group({ email: [''] });
    refreshLocale('es', form);
    expect(setLocale).toHaveBeenCalledWith('es');
  });

  it('forces re-validation on every control in the form', () => {
    const form = new FormBuilder().group({ email: [''], age: [0] });
    const emailSpy = vi.spyOn(form.get('email')!, 'updateValueAndValidity');
    const ageSpy = vi.spyOn(form.get('age')!, 'updateValueAndValidity');
    refreshLocale('en', form);
    expect(emailSpy).toHaveBeenCalledWith({ emitEvent: true, onlySelf: false });
    expect(ageSpy).toHaveBeenCalledWith({ emitEvent: true, onlySelf: false });
  });
});
