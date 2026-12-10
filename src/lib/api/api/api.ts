// castoline/src/lib/api.ts
import { renderSystemSessionHeaders } from "@/lib/services/partial/helper/systemSessionHeaders";

// Unified Frontend API Wrapper
// -------------------------------------------------------------------------------------------------
// IMPORTANT (OPTION A — Secure Architecture):
 
// - Frontend DOES NOT generate signatures
// - Frontend DOES NOT call backend directly
// - Frontend ONLY calls Next.js API routes
// - Next.js server routes handle signing + backend selection
 
// -------------------------------------------------------------------------------------------------

const ACTIVE_BACKEND = process.env.SKEW_LINE_ACTIVE_BACKEND || "dotnet";


// Resolve backend base URL (.NET backend).
// Used by Next.js API routes (server-side), NOT directly by frontend.
export function getBackendBaseUrl(): string {
  const url = process.env.SKEW_LINE_DOTNET_BASE_URL || "http://108.61.9.189:8008";
  return url;
}

// -------------------------------------------------------------------------------------------------

// Unified frontend fetcher
// 🚫 Frontend NEVER talks to backend directly
// ✔ Always calls: /api/{backend}/{path}
 
// Non-OK responses throw this so callers can inspect structured payloads
// (e.g. login verification challenges) instead of only the message string.
export interface ApiError extends Error {
  status?: number;
  data?: unknown;
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const isInternalApi = path.startsWith("/api");

  // ❌ Block any direct backend access
  if (path.startsWith("http://") || path.startsWith("https://")) {
    throw new Error("Direct backend calls are NOT allowed. Use /api/* internal routes.");
  }

  // -------------------------------------------------------------------------------------------------

  // Final internal API route:
  // /api/{fastapi|laravel|dotnet}/{...path}
  const backendPrefix = `/api/${ACTIVE_BACKEND}`;
  const finalPath = isInternalApi ? path : `${backendPrefix}${path}`;

  // 🔥 DETECT FORMDATA
  const isFormData = options.body instanceof FormData;

  // Build headers as a real Headers object (TypeScript-safe)
  const headers = new Headers({
    ...renderSystemSessionHeaders(),
    ...(options.headers || {}),
  });

  // 🔥 CRITICAL CONTENT-TYPE RULE
  if (isFormData) {
    // ❌ NEVER set Content-Type for FormData
    headers.delete("Content-Type");
  } else if (!headers.has("Content-Type")) {
    // Default to JSON only when not multipart
    headers.set("Content-Type", "application/json");
  }

 const res = await fetch(finalPath, {
    ...options,
    headers,
    body: options.body, // ← DO NOT TOUCH / DO NOT STRINGIFY
  });

  if (!res.ok) {
    let errorMessage = `API Error: ${res.status}`;
    let data: unknown;

    try {
      data = await res.json();
      const payload = data as {
        error?: string;
        message?: string;
        errors?: Record<string, string[] | string>;
        detail?: unknown;
        title?: string;
      };

      if (payload?.error) {
        errorMessage = payload.error;
      } else if (payload?.message) {
        errorMessage = payload.message;
      } else if (payload?.errors && typeof payload.errors === "object") {
        errorMessage = Object.entries(payload.errors)
          .flatMap(([field, msgs]) =>
            Array.isArray(msgs) ? msgs.map((m) => `${field}: ${m}`) : [`${field}: ${msgs}`]
          )
          .join(" | ");
      } else if (payload?.detail) {
        errorMessage = typeof payload.detail === "string" ? payload.detail : JSON.stringify(payload.detail);
      } else if (payload?.title) {
        errorMessage = payload.title;
      }

      console.error(`[API ERROR] ${res.status}:`, data);
    } catch {
      const txt = await res.text().catch(() => "");
      console.error(`[API ERROR] ${res.status}: ${txt}`);
    }

    const error = new Error(errorMessage) as ApiError;
    error.status = res.status;
    error.data = data;
    throw error;
  }

  try {
    return (await res.json()) as T;
  } catch {
    throw new Error(`Failed to parse JSON from: ${finalPath}`);
  }
}

// -------------------------------------------------------------------------------------------------
