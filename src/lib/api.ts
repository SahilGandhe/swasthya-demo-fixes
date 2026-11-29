import { useAuthStore } from '../store/useAuthStore';

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit & { isFormData?: boolean } = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  // The session lives in an httpOnly cookie that the browser attaches itself.
  // This marker header is required by the server for state-changing requests (CSRF defence).
  headers.set('X-Requested-With', 'swasthya-web');
  if (!options.isFormData && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'same-origin',
  });

  if (res.status === 401) {
    useAuthStore.getState().logout();
    throw new Error('Your clinical session expired. Please sign in again.');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}
