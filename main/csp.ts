import { Request } from 'express';

/** Matches a safe Host header to prevent directive smuggling. */
const SAFE_HOST = /^(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\])(?::\d{1,5})?$/;

const DEFAULT_CLOUD_API_URL = 'https://orderitup-cloud-api.narayaaana11.workers.dev';

/** Extracts safe HTTP(S) and WS(S) origins for the configured Cloud API. */
function getCloudConnectOrigins(): string {
  const raw = process.env.OIU_CLOUD_API_URL || process.env.NEXT_PUBLIC_OIU_CLOUD_API_URL || DEFAULT_CLOUD_API_URL;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    const wsProtocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${url.origin} ${wsProtocol}//${url.host}`;
  } catch {
    return `${DEFAULT_CLOUD_API_URL} wss://orderitup-cloud-api.narayaaana11.workers.dev`;
  }
}

/** Builds CSP header, allowing LAN devices and the Cloud API to connect via connect-src. */
export function buildCspHeader(req: Request): string {
  const host = req.get('Host');
  const cloudOrigins = getCloudConnectOrigins();
  const baseSrc = host && SAFE_HOST.test(host)
    ? `'self' http://${host} ws://${host} wss://${host}`
    : "'self'";
  const connectSrc = cloudOrigins ? `${baseSrc} ${cloudOrigins}` : baseSrc;
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    `connect-src ${connectSrc}`,
    "frame-ancestors 'none'",
  ].join('; ');
}
