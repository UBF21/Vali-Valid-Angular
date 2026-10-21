import type { Schema } from 'vali-valid';

/** `vali-valid`'s own `Shape` type (`src/schemas/object.ts`) isn't re-exported from the package
 * root — this is the local equivalent every file in this adapter imports instead. */
export type Shape = Record<string, Schema<unknown, any>>;
