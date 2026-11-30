import { Platform } from 'react-native';

export function apiBaseUrl() {
  if (process.env.EXPO_PUBLIC_API_URL) return process.env.EXPO_PUBLIC_API_URL.replace(/\/$/, '');
  if (Platform.OS === 'android') return 'http://10.0.2.2:5001';
  return 'http://127.0.0.1:5001';
}

export type FetchResult<T> =
  | { kind: 'ok'; data: T }
  /** The server answered with an error status (payload may still explain why). */
  | { kind: 'http'; status: number }
  /** No answer: offline, timed out, or not JSON. */
  | { kind: 'network' };

/** GET a JSON endpoint on the FIN/AI Flask server with a timeout. Never throws. */
export async function fetchJson<T>(path: string, timeoutMs = 10_000): Promise<FetchResult<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${apiBaseUrl()}${path}`, { signal: controller.signal });
    let data: T;
    try {
      data = (await response.json()) as T;
    } catch {
      return response.ok ? { kind: 'network' } : { kind: 'http', status: response.status };
    }
    return response.ok ? { kind: 'ok', data } : { kind: 'http', status: response.status };
  } catch {
    return { kind: 'network' };
  } finally {
    clearTimeout(timer);
  }
}
