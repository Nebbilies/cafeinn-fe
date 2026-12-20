export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code = 'HTTP_ERROR', details?: unknown) {
    super('API request failed.');
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
