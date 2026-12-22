import axios from 'axios';

/**
 * Helpers for reading a failed request without widening the error to `any`.
 *
 * Every route on the API answers a failure as `{ message: string }`. Reaching
 * for `err.response.data.message` through an `any` worked until the throw was
 * not an axios error at all, at which point the handler itself threw and the
 * user saw nothing. Narrowing from `unknown` keeps the same reading but makes
 * the non-axios case fall through to the caller's fallback text.
 */
export const serverMessage = (error: unknown): string | null => {
  if (!axios.isAxiosError(error)) return null;

  const message = error.response?.data?.message;
  return typeof message === 'string' ? message : null;
};

/** A missing, expired or insufficient token: the caller should send the user to sign in. */
export const isAuthFailure = (error: unknown): boolean => {
  if (!axios.isAxiosError(error)) return false;

  const status = error.response?.status;
  return status === 401 || status === 403;
};
