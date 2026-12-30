import * as z from 'zod/v4';

/** The request is valid but clashes with existing data. */
export class ConflictError extends Error {}

export function validationError(field: string, message: string) {
  return new z.ZodError([{ code: 'custom', path: [field], message }]);
}
