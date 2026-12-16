'use strict';

const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..');
const SOURCE_ICON = path.join(ROOT, 'assets', 'icon.png');
const BRAND_DARK_BG = '#1e1e2e';

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

/**
 * Build a minimal valid multi-size ICO file from PNG buffers (PNG-in-ICO, supported since Windows Vista).
 */
function buildIcoBuffer(pngEntries) {
  const count = pngEntries.length;
  const headerSize = 6;
  const dirEntrySize = 16;
  let offset = headerSize + count * dirEntrySize;

  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: 1 = icon
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  for (const { size, buffer } of pngEntries) {
    const entry = Buffer.alloc(dirEntrySize);
    entry.writeUInt8(size >= 256 ? 0 : size, 0); // width
    entry.writeUInt8(size >= 256 ? 0 : size, 1); // height
    entry.writeUInt8(0, 2); // color palette
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(buffer.length, 8); // image size
    entry.writeUInt32LE(offset, 12); // image offset
    dirEntries.push(entry);
    offset += buffer.length;
  }

  return Buffer.concat([header, ...dirEntries, ...pngEntries.map((e) => e.buffer)]);
}

async function makeRoundIcon(size) {
  const resized = await sharp(SOURCE_ICON)
    .resize(size, size, { fit: 'cover' })
    .png()
    .toBuffer();

  const mask = Buffer.from(
    `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">
      <circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#ffffff"/>
    </svg>`
  );

  return sharp(resized)
    .composite([{ input: mask, blend: 'dest-in' }])
    .png()
    .toBuffer();
}

async function makeAdaptiveForeground(canvasSize) {
  // Adaptive icons use a 108dp grid with a 72dp safe zone (~66%).
  const logoSize = Math.round(canvasSize * 0.62);
  const pad = Math.round((canvasSize - logoSize) / 2);
  const logoBuf = await sharp(SOURCE_ICON)
    .resize(logoSize, logoSize, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();

  return sharp({
    create: {
      width: canvasSize,
      height: canvasSize,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: logoBuf, left: pad, top: pad }])
    .png()
    .toBuffer();
}

async function makeSplashScreen(width, height) {
  const minDim = Math.min(width, height);
  const logoSize = Math.round(minDim * 0.28);
  const logoBuf = await sharp(SOURCE_ICON)
    .resize(logoSize, logoSize, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();

  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: BRAND_DARK_BG,
    },
  })
    .composite([{ input: logoBuf, gravity: 'center' }])
    .png()
    .toBuffer();
}

async function makeOgImage() {
  const width = 1200;
  const height = 630;
  const logoSize = 220;

  const logoBuf = await sharp(SOURCE_ICON)
    .resize(logoSize, logoSize, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();

  const bgSvg = Buffer.from(
    `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#0F172A"/>
          <stop offset="60%" stop-color="#1E293B"/>
          <stop offset="100%" stop-color="#2A1810"/>
        </linearGradient>
        <radialGradient id="glow" cx="25%" cy="50%" r="45%">
          <stop offset="0%" stop-color="#F07928" stop-opacity="0.28"/>
          <stop offset="100%" stop-color="#F07928" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="${width}" height="${height}" fill="url(#bg)"/>
      <rect width="${width}" height="${height}" fill="url(#glow)"/>
      <rect x="48" y="48" width="${width - 96}" height="${height - 96}" rx="28" fill="none" stroke="#F07928" stroke-opacity="0.25" stroke-width="2"/>
      <text x="410" y="255" font-family="Segoe UI, Arial, sans-serif" font-size="64" font-weight="800" fill="#FFFFFF" letter-spacing="-1">Order It Up</text>
      <text x="410" y="325" font-family="Segoe UI, Arial, sans-serif" font-size="30" font-weight="600" fill="#FB923C">Offline-First Restaurant POS &amp; KDS</text>
      <text x="410" y="385" font-family="Segoe UI, Arial, sans-serif" font-size="22" font-weight="400" fill="#CBD5E1">Desktop Billing • Thermal Printing • QR Ordering • Cloud Sync</text>
      <rect x="410" y="425" width="210" height="44" rx="22" fill="#F07928"/>
      <text x="515" y="454" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="18" font-weight="700" fill="#FFFFFF">v1.0.0 Production</text>
    </svg>`
  );

  return sharp(bgSvg)
    .composite([{ input: logoBuf, left: 135, top: Math.round((height - logoSize) / 2) }])
    .png()
    .toBuffer();
}

async function syncAndroidAssets() {
  const resDir = path.join(ROOT, 'order-it-up-react-apk', 'android', 'app', 'src', 'main', 'res');
  if (!fs.existsSync(resDir)) {
    console.warn('[sync-brand-assets] Skipping Android: res directory not found');
    return;
  }

  const densities = [
    { name: 'mdpi', launcher: 48, foreground: 108, port: [320, 480], land: [480, 320] },
    { name: 'hdpi', launcher: 72, foreground: 162, port: [480, 800], land: [800, 480] },
    { name: 'xhdpi', launcher: 96, foreground: 216, port: [720, 1280], land: [1280, 720] },
    { name: 'xxhdpi', launcher: 144, foreground: 324, port: [960, 1600], land: [1600, 960] },
    { name: 'xxxhdpi', launcher: 192, foreground: 432, port: [1280, 1920], land: [1920, 1280] },
  ];

  for (const d of densities) {
    const mipmapDir = path.join(resDir, `mipmap-${d.name}`);
    ensureDir(mipmapDir);

    const launcherBuf = await sharp(SOURCE_ICON).resize(d.launcher, d.launcher).png().toBuffer();
    fs.writeFileSync(path.join(mipmapDir, 'ic_launcher.png'), launcherBuf);

    const roundBuf = await makeRoundIcon(d.launcher);
    fs.writeFileSync(path.join(mipmapDir, 'ic_launcher_round.png'), roundBuf);

    const fgBuf = await makeAdaptiveForeground(d.foreground);
    fs.writeFileSync(path.join(mipmapDir, 'ic_launcher_foreground.png'), fgBuf);

    const portDir = path.join(resDir, `drawable-port-${d.name}`);
    ensureDir(portDir);
    fs.writeFileSync(path.join(portDir, 'splash.png'), await makeSplashScreen(d.port[0], d.port[1]));

    const landDir = path.join(resDir, `drawable-land-${d.name}`);
    ensureDir(landDir);
    fs.writeFileSync(path.join(landDir, 'splash.png'), await makeSplashScreen(d.land[0], d.land[1]));
  }

  const drawableDir = path.join(resDir, 'drawable');
  ensureDir(drawableDir);
  fs.writeFileSync(path.join(drawableDir, 'splash.png'), await makeSplashScreen(1280, 1280));
  console.log('[sync-brand-assets] Updated Android launcher icons and splash screens.');
}

async function syncWebPublicDir(publicDir, manifestConfig) {
  if (!fs.existsSync(publicDir)) {
    console.warn(`[sync-brand-assets] Skipping ${publicDir}: directory not found`);
    return;
  }

  const sizes = [
    { file: 'favicon-16x16.png', size: 16 },
    { file: 'favicon-32x32.png', size: 32 },
    { file: 'apple-touch-icon.png', size: 180 },
    { file: 'icon-192.png', size: 192 },
    { file: 'icon-512.png', size: 512 },
    { file: 'logo.png', size: 512 },
  ];

  for (const { file, size } of sizes) {
    const buf = await sharp(SOURCE_ICON).resize(size, size).png().toBuffer();
    fs.writeFileSync(path.join(publicDir, file), buf);
  }

  const icoEntries = [];
  for (const size of [16, 32, 48]) {
    const buffer = await sharp(SOURCE_ICON).resize(size, size).png().toBuffer();
    icoEntries.push({ size, buffer });
  }
  fs.writeFileSync(path.join(publicDir, 'favicon.ico'), buildIcoBuffer(icoEntries));

  const ogBuf = await makeOgImage();
  fs.writeFileSync(path.join(publicDir, 'og-image.png'), ogBuf);

  if (manifestConfig) {
    fs.writeFileSync(
      path.join(publicDir, 'manifest.json'),
      JSON.stringify(manifestConfig, null, 2) + '\n',
      'utf8'
    );
  }

  console.log(`[sync-brand-assets] Synced web icons and OG image to ${path.relative(ROOT, publicDir)}`);
}

async function main() {
  if (!fs.existsSync(SOURCE_ICON)) {
    throw new Error(`Source logo missing: ${SOURCE_ICON}`);
  }

  await syncAndroidAssets();

  await syncWebPublicDir(path.join(ROOT, 'landing', 'public'), {
    name: 'Order It Up',
    short_name: 'Order It Up',
    description: 'Offline-first restaurant POS, KDS, thermal printing, and cloud operations.',
    start_url: '/',
    display: 'standalone',
    background_color: '#F8FAFC',
    theme_color: '#F07928',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
    ],
  });

  await syncWebPublicDir(path.join(ROOT, 'orderitup-team', 'public'), {
    name: 'Order It Up Control Plane',
    short_name: 'OIU Team',
    description: 'Founder Control Plane & CRM for Order It Up.',
    start_url: '/',
    display: 'standalone',
    background_color: '#F8F7F6',
    theme_color: '#F07928',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
    ],
  });

  // Ensure desktop-ui also has og-image.png without overwriting its custom manifest.json
  await syncWebPublicDir(path.join(ROOT, 'desktop-ui', 'public'), null);

  console.log('[sync-brand-assets] All brand assets synced successfully.');
}

main().catch((err) => {
  console.error('[sync-brand-assets] Failed:', err);
  process.exit(1);
});
