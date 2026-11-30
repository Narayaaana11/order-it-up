const DEFAULT_LANDING_URL = "https://orderitup.pages.dev";
const DEFAULT_CLOUD_APP_URL = "https://orderitup-app.pages.dev";
const DEFAULT_CLOUD_API_URL = "https://orderitup-cloud-api.narayaaana11.workers.dev";

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

/**
 * Resolve the public Landing Website base URL.
 */
export function getLandingUrl(path = ""): string {
  const base = normalizeBaseUrl(
    process.env.NEXT_PUBLIC_OIU_LANDING_URL ||
      process.env.NEXT_PUBLIC_OIU_SITE_URL ||
      DEFAULT_LANDING_URL
  );
  if (!path) return base;
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${base}${cleanPath}`;
}

/**
 * Resolve the Order It Up Web App / Cloud Portal base URL and join a route path.
 * Supports NEXT_PUBLIC_OIU_CLOUD_PORTAL_URL (legacy/explicit) and NEXT_PUBLIC_OIU_APP_URL.
 */
export function getCloudPortalUrl(path = "/auth/login/"): string {
  const configured =
    process.env.NEXT_PUBLIC_OIU_CLOUD_PORTAL_URL ||
    process.env.NEXT_PUBLIC_OIU_APP_URL ||
    DEFAULT_CLOUD_APP_URL;

  const normalizedInput = normalizeBaseUrl(configured);
  // If NEXT_PUBLIC_OIU_CLOUD_PORTAL_URL already includes /auth/login, strip it when joining a path
  const base = normalizedInput.replace(/\/auth\/login$/i, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${base}${cleanPath}`;
}

export function getAppUrl(path = ""): string {
  return getCloudPortalUrl(path || "/");
}

/**
 * Resolve the Cloud POS redirect target URL from env.
 * Uses NEXT_PUBLIC_OIU_REDIRECT_URL if explicitly set, otherwise falls back to Cloud Portal /auth/login/.
 */
export function getCloudPosRedirectUrl(): string {
  const explicitRedirect = process.env.NEXT_PUBLIC_OIU_REDIRECT_URL;
  if (explicitRedirect && explicitRedirect.trim()) {
    return explicitRedirect.trim();
  }
  return getCloudPortalUrl("/auth/login/");
}

/**
 * Resolve the Cloud API base URL.
 */
export function getCloudApiUrl(): string {
  return normalizeBaseUrl(
    process.env.NEXT_PUBLIC_OIU_CLOUD_API_URL ||
      process.env.NEXT_PUBLIC_CLOUD_API_URL ||
      DEFAULT_CLOUD_API_URL
  );
}

/**
 * Resolve the Pilot Access / Request Access URL.
 */
export function getPilotAccessUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_OIU_PILOT_ACCESS_URL;
  if (explicit && explicit.trim()) {
    return explicit.trim();
  }
  return getLandingUrl("/request-access/");
}
