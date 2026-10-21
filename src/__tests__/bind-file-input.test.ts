import '@angular/compiler';
import { describe, it, expect } from 'vitest';
import { FormControl } from '@angular/forms';
import { bindFileInput } from '../bind-file-input';

function makeChangeEvent(files: unknown[] | null): Event {
  return { target: { files } } as unknown as Event;
}

describe('bindFileInput', () => {
  it('sets the control value to the first selected file', () => {
    const file = { name: 'a.png' };
    const control = new FormControl(null);
    bindFileInput(makeChangeEvent([file]), control);
    expect(control.value).toBe(file);
  });

  it('sets the control value to null when no file is selected', () => {
    const control = new FormControl('stale');
    bindFileInput(makeChangeEvent([]), control);
    expect(control.value).toBeNull();
  });

  it('sets the control value to null when event.target.files is null', () => {
    const control = new FormControl('stale');
    bindFileInput(makeChangeEvent(null), control);
    expect(control.value).toBeNull();
  });

  it('marks the control as dirty', () => {
    const control = new FormControl(null);
    expect(control.dirty).toBe(false);
    bindFileInput(makeChangeEvent([{ name: 'a.png' }]), control);
    expect(control.dirty).toBe(true);
  });
});
