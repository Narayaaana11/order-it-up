import type { Env } from './pairing';

const ALLOWED_KINDS = new Set(['menu-images', 'invoices', 'backups']);
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

function sanitizeFilename(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120) || 'file.bin';
}

function unconfiguredStorageResponse(): Response {
  return Response.json(
    {
      error: 'Cloud R2 object storage is not enabled or bound yet.',
      hint: 'Enable R2 in the Cloudflare Dashboard, create the orderitup-media bucket, and bind MEDIA_BUCKET in wrangler.toml.',
    },
    { status: 503 },
  );
}

export async function handleStorageRequest(
  request: Request,
  env: Env,
  path: string,
  method: string,
  orgId: string,
): Promise<Response | null> {
  if (!path.startsWith('/api/storage/')) return null;

  if (!env.MEDIA_BUCKET) {
    return unconfiguredStorageResponse();
  }

  const url = new URL(request.url);

  if (path === '/api/storage/list' && method === 'GET') {
    const kind = url.searchParams.get('kind') || '';
    if (kind && !ALLOWED_KINDS.has(kind)) {
      return Response.json({ error: 'Invalid storage kind' }, { status: 400 });
    }
    const prefix = kind ? `${orgId}/${kind}/` : `${orgId}/`;
    const listing = await env.MEDIA_BUCKET.list({ prefix, limit: 100 });
    return Response.json({
      ok: true,
      objects: listing.objects.map((obj: { key: string; size: number; etag: string; uploaded: Date; httpMetadata?: { contentType?: string } }) => ({
        key: obj.key,
        size: obj.size,
        etag: obj.etag,
        uploaded: obj.uploaded.toISOString(),
        contentType: obj.httpMetadata?.contentType || null,
      })),
    });
  }

  if (path === '/api/storage/upload' && method === 'POST') {
    const contentTypeHeader = request.headers.get('content-type') || '';
    let kind = url.searchParams.get('kind') || request.headers.get('x-storage-kind') || 'menu-images';
    let filename = request.headers.get('x-file-name') || 'upload.bin';
    let payload: ArrayBuffer;
    let fileContentType = 'application/octet-stream';

    if (contentTypeHeader.includes('multipart/form-data')) {
      const formData = await request.formData();
      const fileEntry = formData.get('file') as unknown as { name?: string; type?: string; arrayBuffer?: () => Promise<ArrayBuffer> } | string | null;
      const kindEntry = formData.get('kind');
      if (typeof kindEntry === 'string' && kindEntry.trim()) kind = kindEntry.trim();
      if (!fileEntry || typeof fileEntry === 'string' || typeof fileEntry.arrayBuffer !== 'function') {
        return Response.json({ error: 'A file field is required in multipart/form-data' }, { status: 400 });
      }
      filename = fileEntry.name || filename;
      fileContentType = fileEntry.type || fileContentType;
      payload = await fileEntry.arrayBuffer();
    } else {
      fileContentType = contentTypeHeader || fileContentType;
      payload = await request.arrayBuffer();
    }

    if (!ALLOWED_KINDS.has(kind)) {
      return Response.json({ error: 'Invalid storage kind; expected menu-images, invoices, or backups' }, { status: 400 });
    }
    if (payload.byteLength === 0 || payload.byteLength > MAX_UPLOAD_BYTES) {
      return Response.json({ error: 'File size must be between 1 byte and 10 MB' }, { status: 413 });
    }

    const safeName = sanitizeFilename(filename);
    const key = `${orgId}/${kind}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${safeName}`;
    await env.MEDIA_BUCKET.put(key, payload, {
      httpMetadata: { contentType: fileContentType },
    });

    return Response.json(
      {
        ok: true,
        key,
        size: payload.byteLength,
        contentType: fileContentType,
        url: `/api/storage/file/${encodeURIComponent(key)}`,
      },
      { status: 201 },
    );
  }

  const filePrefix = '/api/storage/file/';
  if (path.startsWith(filePrefix)) {
    const rawKey = decodeURIComponent(path.slice(filePrefix.length));
    if (!rawKey || !rawKey.startsWith(`${orgId}/`)) {
      return Response.json({ error: 'Forbidden: object key does not belong to this organization' }, { status: 403 });
    }

    if (method === 'GET') {
      const obj = await env.MEDIA_BUCKET.get(rawKey);
      if (!obj) return Response.json({ error: 'Object not found' }, { status: 404 });
      const headers = new Headers();
      obj.writeHttpMetadata(headers);
      headers.set('ETag', obj.httpEtag);
      headers.set('Cache-Control', 'private, max-age=3600');
      return new Response(obj.body, { status: 200, headers });
    }

    if (method === 'DELETE') {
      await env.MEDIA_BUCKET.delete(rawKey);
      return Response.json({ ok: true, deleted: rawKey });
    }
  }

  return null;
}
