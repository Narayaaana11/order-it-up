export interface ArchivePutOptions {
  contentType?: string;
  contentEncoding?: string;
  customMetadata?: Record<string, string>;
}

export interface ArchiveObjectStore {
  getBytes(key: string): Promise<Uint8Array | null>;
  putBytes(key: string, body: Uint8Array, opts?: ArchivePutOptions): Promise<void>;
}

export interface S3ArchiveConfig {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  endpoint?: string;
}

const textEncoder = new TextEncoder();

function toHex(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? textEncoder.encode(data) : data;
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return toHex(digest);
}

async function hmacSha256(key: ArrayBuffer | Uint8Array | string, message: string): Promise<ArrayBuffer> {
  const keyBytes = typeof key === 'string' ? textEncoder.encode(key) : key;
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return crypto.subtle.sign('HMAC', cryptoKey, textEncoder.encode(message));
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function encodeS3Key(key: string): string {
  return key
    .replace(/^\/+/, '')
    .split('/')
    .map((seg) => encodeRfc3986(seg))
    .join('/');
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

async function signS3Request(params: {
  method: 'GET' | 'PUT';
  url: URL;
  headers: Record<string, string>;
  payloadHash: string;
  config: S3ArchiveConfig;
  now?: Date;
}): Promise<Record<string, string>> {
  const { method, url, payloadHash, config } = params;
  const { amzDate, dateStamp } = formatAmzDate(params.now ?? new Date());

  const headers: Record<string, string> = {
    ...params.headers,
    host: url.host,
    'x-amz-date': amzDate,
    'x-amz-content-sha256': payloadHash,
  };
  if (config.sessionToken) {
    headers['x-amz-security-token'] = config.sessionToken;
  }

  const normalized = Object.entries(headers)
    .map(([k, v]) => [k.toLowerCase(), v.trim().replace(/\s+/g, ' ')] as const)
    .sort((a, b) => a[0].localeCompare(b[0]));

  const canonicalHeaders = normalized.map(([k, v]) => `${k}:${v}\n`).join('');
  const signedHeaders = normalized.map(([k]) => k).join(';');

  const canonicalUri = url.pathname || '/';
  const canonicalQuery = '';
  const canonicalRequest = [
    method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = await hmacSha256(`AWS4${config.secretAccessKey}`, dateStamp);
  const kRegion = await hmacSha256(kDate, config.region);
  const kService = await hmacSha256(kRegion, 's3');
  const kSigning = await hmacSha256(kService, 'aws4_request');
  const signature = toHex(await hmacSha256(kSigning, stringToSign));

  return {
    ...headers,
    Authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

function buildObjectUrl(config: S3ArchiveConfig, key: string): URL {
  const encodedKey = encodeS3Key(key);
  if (config.endpoint) {
    const base = config.endpoint.replace(/\/+$/, '');
    return new URL(`${base}/${encodeRfc3986(config.bucket)}/${encodedKey}`);
  }
  return new URL(`https://${config.bucket}.s3.${config.region}.amazonaws.com/${encodedKey}`);
}

export function createS3ArchiveStore(
  config: S3ArchiveConfig,
  fetchFn: typeof fetch = fetch,
): ArchiveObjectStore {
  return {
    async getBytes(key: string): Promise<Uint8Array | null> {
      const url = buildObjectUrl(config, key);
      const payloadHash = await sha256Hex('');
      const signedHeaders = await signS3Request({
        method: 'GET',
        url,
        headers: {},
        payloadHash,
        config,
      });

      const response = await fetchFn(url.toString(), {
        method: 'GET',
        headers: signedHeaders,
      });

      if (response.status === 404) return null;
      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        throw new Error(`S3 GET ${key} failed (${response.status}): ${errText.slice(0, 300)}`);
      }
      return new Uint8Array(await response.arrayBuffer());
    },

    async putBytes(key: string, body: Uint8Array, opts?: ArchivePutOptions): Promise<void> {
      const url = buildObjectUrl(config, key);
      const payloadHash = await sha256Hex(body);
      const headers: Record<string, string> = {};
      if (opts?.contentType) headers['content-type'] = opts.contentType;
      if (opts?.contentEncoding) headers['content-encoding'] = opts.contentEncoding;
      if (opts?.customMetadata) {
        for (const [k, v] of Object.entries(opts.customMetadata)) {
          headers[`x-amz-meta-${k.toLowerCase()}`] = v;
        }
      }

      const signedHeaders = await signS3Request({
        method: 'PUT',
        url,
        headers,
        payloadHash,
        config,
      });

      const response = await fetchFn(url.toString(), {
        method: 'PUT',
        headers: signedHeaders,
        body: body as BodyInit,
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        throw new Error(`S3 PUT ${key} failed (${response.status}): ${errText.slice(0, 300)}`);
      }
    },
  };
}

export function createR2ArchiveStore(bucket: R2Bucket): ArchiveObjectStore {
  return {
    async getBytes(key: string): Promise<Uint8Array | null> {
      const obj = await bucket.get(key);
      if (!obj?.body) return null;
      return new Uint8Array(await new Response(obj.body).arrayBuffer());
    },
    async putBytes(key: string, body: Uint8Array, opts?: ArchivePutOptions): Promise<void> {
      await bucket.put(key, body, {
        httpMetadata: {
          contentType: opts?.contentType,
          contentEncoding: opts?.contentEncoding,
        },
        customMetadata: opts?.customMetadata,
      });
    },
  };
}
