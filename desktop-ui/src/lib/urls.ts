const DEFAULT_LANDING_URL = 'https://orderitup.pages.dev';
const DEFAULT_APP_URL = 'https://orderitup-app.pages.dev';
const DEFAULT_CLOUD_API_URL = 'https://orderitup-cloud-api.narayaaana11.workers.dev';
const DEFAULT_WS_URL = 'wss://orderitup-cloud-api.narayaaana11.workers.dev';

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function getLandingUrl(path = ''): string {
  const base = normalizeBaseUrl(
    process.env.NEXT_PUBLIC_OIU_LANDING_URL || DEFAULT_LANDING_URL
  );
  if (!path) return base;
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${cleanPath}`;
}

export function getAppUrl(path = ''): string {
  const base = normalizeBaseUrl(
    process.env.NEXT_PUBLIC_OIU_APP_URL ||
      process.env.NEXT_PUBLIC_OIU_CLOUD_PORTAL_URL ||
      DEFAULT_APP_URL
  );
  if (!path) return base;
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${cleanPath}`;
}

export function getCloudPortalUrl(path = '/auth/login/'): string {
  const configured =
    process.env.NEXT_PUBLIC_OIU_CLOUD_PORTAL_URL ||
    process.env.NEXT_PUBLIC_OIU_APP_URL ||
    DEFAULT_APP_URL;
  const base = normalizeBaseUrl(configured).replace(/\/auth\/login$/i, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${cleanPath}`;
}

export function getPilotAccessUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_OIU_PILOT_ACCESS_URL;
  if (explicit && explicit.trim()) return explicit.trim();
  return getLandingUrl('/request-access/');
}

export function getRedirectUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_OIU_REDIRECT_URL;
  if (explicit && explicit.trim()) return explicit.trim();
  return getCloudPortalUrl('/auth/login/');
}

export function getCloudApiUrl(): string {
  return normalizeBaseUrl(
    process.env.NEXT_PUBLIC_OIU_CLOUD_API_URL || DEFAULT_CLOUD_API_URL
  );
}

export function getWsUrl(): string {
  return normalizeBaseUrl(
    process.env.NEXT_PUBLIC_OIU_WS_URL || DEFAULT_WS_URL
  );
}
