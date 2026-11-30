"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { useEffect, useState } from "react";
import { getCloudApiBase, getStoredUser, setStoredUser, type AuthUser } from "./auth";

export type CloudResponse<T = any> = { data: T };

type RequestOptions = {
  headers?: Record<string, string>;
};

async function requestJson<T>(baseUrl: string, path: string, method: string, body?: unknown, options?: RequestOptions): Promise<CloudResponse<T>> {
  const user = getStoredUser();
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(options?.headers || {}),
  };
  if (user?.token && !headers.Authorization) {
    headers.Authorization = `Bearer ${user.token}`;
  }
  if (body !== undefined && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const response = await fetch(`${baseUrl}${normalizedPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error((data as { error?: string; message?: string })?.error || (data as { message?: string })?.message || `HTTP ${response.status}`) as Error & { response?: { status: number; data: unknown } };
    err.response = { status: response.status, data };
    throw err;
  }
  return { data: data as T };
}

function makeClient(resolveBase: () => string) {
  return {
    get: <T = any>(path: string, options?: RequestOptions) => requestJson<T>(resolveBase(), path, "GET", undefined, options),
    post: <T = any>(path: string, body?: unknown, options?: RequestOptions) => requestJson<T>(resolveBase(), path, "POST", body, options),
    patch: <T = any>(path: string, body?: unknown, options?: RequestOptions) => requestJson<T>(resolveBase(), path, "PATCH", body, options),
    put: <T = any>(path: string, body?: unknown, options?: RequestOptions) => requestJson<T>(resolveBase(), path, "PUT", body, options),
    delete: <T = any>(path: string, options?: RequestOptions) => requestJson<T>(resolveBase(), path, "DELETE", undefined, options),
  };
}

export const cloudApi = makeClient(() => getCloudApiBase());

// Local POS API client: rejects immediately in browser/cloud mode so CloudHqPortal
// falls through to cloudApi without waiting on 127.0.0.1:3001 timeouts.
const rejectLocal = <T = any>(): Promise<CloudResponse<T>> => Promise.reject(new Error("Local POS unavailable in web mode"));
export const api = {
  get: <T = any>(_path: string, _options?: RequestOptions) => { void _path; void _options; return rejectLocal<T>(); },
  post: <T = any>(_path: string, _body?: unknown, _options?: RequestOptions) => { void _path; void _body; void _options; return rejectLocal<T>(); },
  patch: <T = any>(_path: string, _body?: unknown, _options?: RequestOptions) => { void _path; void _body; void _options; return rejectLocal<T>(); },
  put: <T = any>(_path: string, _body?: unknown, _options?: RequestOptions) => { void _path; void _body; void _options; return rejectLocal<T>(); },
  delete: <T = any>(_path: string, _options?: RequestOptions) => { void _path; void _options; return rejectLocal<T>(); },
};

export function isElectronEnvironment(): boolean {
  return false;
}

function getSnapshot() {
  const user = getStoredUser();
  return {
    user,
    authMode: "cloud" as const,
    token: user?.token || null,
    currentTenant: user?.organizationId
      ? {
          id: user.organizationId,
          name: user.organizationName || "Restaurant Organization",
          business_name: user.organizationName || "Restaurant Organization",
          currency: "INR",
          country: "IN",
          timezone: "Asia/Kolkata",
        }
      : null,
    logout: () => setStoredUser(null),
  };
}

export function useAuthStore() {
  const [user, setUser] = useState<AuthUser | null>(() => getStoredUser());

  useEffect(() => {
    const sync = () => setUser(getStoredUser());
    window.addEventListener("orderitup_auth_change", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("orderitup_auth_change", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  return {
    ...getSnapshot(),
    user,
  };
}

useAuthStore.getState = getSnapshot;
