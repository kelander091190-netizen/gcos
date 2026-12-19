/** Frontend environment management. Only NEXT_PUBLIC_* values are client-safe. */

export const env = {
  apiBaseUrl: process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:3001/api/v1',
  version: process.env.NEXT_PUBLIC_APP_VERSION ?? '0.1.0-m1a1',
};
