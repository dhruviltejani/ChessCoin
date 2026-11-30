import { getAuthToken } from "./auth";

const configuredApiUrl = (import.meta.env.VITE_API_URL || "")
  .trim()
  .replace(/\/+$/, "");

const LOCAL_URL_PATTERN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::(\d+))?$/i;

function isLoopbackHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

/**
 * Resolve the backend base URL for REST and WebSockets.
 * In development on a secondary LAN device (e.g., phone accessing http://192.168.x.x:5173),
 * localhost VITE_API_URL values are routed via the current origin (Vite proxy) or LAN host
 * so multi-device connections work out of the box.
 */
export function resolveBackendBaseUrl(forWebSocket = false): string {
  if (typeof window !== "undefined") {
    const pageHost = window.location.hostname;
    const match = configuredApiUrl.match(LOCAL_URL_PATTERN);

    if (match && !isLoopbackHost(pageHost)) {
      if (import.meta.env.DEV) {
        return forWebSocket ? window.location.origin : "";
      }
      const port = match[2] ? `:${match[2]}` : "";
      return `${window.location.protocol}//${pageHost}${port}`;
    }

    if (!configuredApiUrl && forWebSocket) {
      if (import.meta.env.DEV && isLoopbackHost(pageHost)) {
        return "http://localhost:5000";
      }
      return window.location.origin;
    }
  }

  if (configuredApiUrl) return configuredApiUrl;
  if (forWebSocket && import.meta.env.DEV) return "http://localhost:5000";
  return "";
}

/**
 * Resolve a backend API path against VITE_API_URL when configured.
 */
export function getApiUrl(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const baseUrl = resolveBackendBaseUrl(false);
  return baseUrl ? `${baseUrl}${normalizedPath}` : normalizedPath;
}

/**
 * Fetch wrapper that uses VITE_API_URL in production and falls back to
 * localhost:5000 only during local development on loopback when no VITE_API_URL is set.
 * Automatically attaches Bearer JWT when an auth session exists.
 */
export async function apiFetch(
  path: string,
  init?: RequestInit
): Promise<Response> {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const primaryUrl = getApiUrl(normalizedPath);

  const headers = new Headers(init?.headers);
  const token = getAuthToken();
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const requestInit: RequestInit = { ...init, headers };

  try {
    return await fetch(primaryUrl, requestInit);
  } catch (err) {
    const onLoopback =
      typeof window === "undefined" || isLoopbackHost(window.location.hostname);
    if (
      import.meta.env.DEV &&
      !configuredApiUrl &&
      onLoopback &&
      (err as Error)?.name !== "AbortError"
    ) {
      return fetch(`http://localhost:5000${normalizedPath}`, requestInit);
    }
    throw err;
  }
}
