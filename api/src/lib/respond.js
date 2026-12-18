// Small helpers for consistent error responses.
import { isTransient } from './db.js';

export function serverError(context, err) {
  context.error(err);
  if (isTransient(err)) {
    return { status: 503, jsonBody: { error: 'The recipe book is waking up. Try again in a moment.' } };
  }
  return { status: 500, jsonBody: { error: 'Something went wrong' } };
}
