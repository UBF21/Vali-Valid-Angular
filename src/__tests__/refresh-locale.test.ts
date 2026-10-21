import '@angular/compiler';
import { describe, it, expect, vi } from 'vitest';
import { FormBuilder } from '@angular/forms';
import * as valiValid from 'vali-valid';
import { refreshLocale } from '../refresh-locale';

describe('refreshLocale', () => {
  it('calls setLocale with the given locale', () => {
    const spy = vi.spyOn(valiValid, 'setLocale');
    const form = new FormBuilder().group({ email: [''] });
    refreshLocale('es', form);
    expect(spy).toHaveBeenCalledWith('es');
    spy.mockRestore();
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
