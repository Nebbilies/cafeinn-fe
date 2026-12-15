import { ApiError } from './api-error.ts';

const imageErrors = new Map([
  ['IMAGE_TOO_LARGE', 'images.tooLarge'],
  ['IMAGE_INVALID', 'images.invalid'],
  ['IMAGE_TYPE_UNSUPPORTED', 'images.invalid'],
  ['IMAGE_STORAGE_UNAVAILABLE', 'images.unconfigured'],
  ['IMAGE_STORAGE_FAILED', 'images.failed'],
  ['IMAGE_CHANGED', 'images.changed'],
]);

export function imageErrorKey(error: unknown) {
  return error instanceof ApiError && error.code ? imageErrors.get(error.code) : undefined;
}
