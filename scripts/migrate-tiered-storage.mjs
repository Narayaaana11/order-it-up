#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const args = new Set(process.argv.slice(2));
const getArg = (prefix, fallback) => {
  const hit = process.argv.slice(2).find((a) => a.startsWith(`${prefix}=`));
  return hit ? hit.slice(prefix.length + 1) : fallback;
};

const EXECUTE = args.has('--execute');
const USE_R2 = args.has('--r2');
const TARGET = getArg('--target', 'local'); // 'local' | 'remote'
const ORG_ID = getArg('--org', 'org-ngkb-001');
const HOT_DAYS = Number(getArg('--hot-days', '90'));
const S3_BUCKET = getArg('--s3-bucket', process.env.ARCHIVE_S3_BUCKET || 'orderitup');
const S3_REGION = getArg('--s3-region', process.env.ARCHIVE_S3_REGION || 'ap-southeast-2');
const DB_PATH = path.resolve(process.cwd(), getArg('--db', 'order-it-up.db'));
const CLOUD_API_DIR = path.resolve(process.cwd(), 'apps', 'cloud-api');
const TMP_DIR = path.join(CLOUD_API_DIR, '.wrangler', 'tmp', 'tiering-backfill');

function sqlStr(val) {
  if (val === null || val === undefined) return 'NULL';
  return `'${String(val).replace(/'/g, "''")}'`;
}

function runWrangler(wranglerArgs) {
  const fullArgs = ['--prefix', CLOUD_API_DIR, 'wrangler', ...wranglerArgs];
  return execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', fullArgs, {
    stdio: 'pipe',
    encoding: 'utf8',
  });
}

async function main() {
  fs.mkdirSync(TMP_DIR, { recursive: true });

  const cutoffDate = new Date(Date.now() - HOT_DAYS * 86_400_000);
  const cutoffIso = cutoffDate.toISOString();
  const cutoffMonth = cutoffIso.slice(0, 7);

  console.log(`[Tiering Backfill] DB: ${DB_PATH}`);
  console.log(`[Tiering Backfill] Org: ${ORG_ID}, Target: ${TARGET}, Execute: ${EXECUTE}`);
  console.log(`[Tiering Backfill] Hot retention: ${HOT_DAYS}d (cutoff month < ${cutoffMonth})`);

  const db = new DatabaseSync(DB_PATH, { readOnly: true });

  // Build payment method lookup from payments table if available
  const paymentByOrder = new Map();
  try {
    const payRows = db.prepare('SELECT order_id, method FROM payments WHERE amount > 0').all();
    for (const row of payRows) {
      if (!paymentByOrder.has(row.order_id)) {
        paymentByOrder.set(row.order_id, String(row.method || 'cash').toLowerCase());
      }
    }
  } catch {
    // payments table optional
  }

  const orders = db
    .prepare(
      `SELECT id, branch_id, order_number, type, status, subtotal, tax_amount, discount_amount, total, created_at, updated_at
       FROM orders
       ORDER BY created_at ASC`
    )
    .all();

  const itemsByOrder = new Map();
  const itemRows = db
    .prepare(
      `SELECT id, order_id, product_id, product_name, quantity, unit_price, subtotal, tax_amount
       FROM order_items`
    )
    .all();
  for (const item of itemRows) {
    const list = itemsByOrder.get(item.order_id) || [];
    list.push(item);
    itemsByOrder.set(item.order_id, list);
  }
  db.close();

  console.log(`[Tiering Backfill] Loaded ${orders.length} orders and ${itemRows.length} items from SQLite.`);

  const branchDayMap = new Map();
  const itemDayMap = new Map();
  const coldArchives = new Map(); // key: `${branchId}::${YYYY-MM}` -> ArchivedOrderRecord[]
  const nowIso = new Date().toISOString();

  for (const o of orders) {
    const branchId = o.branch_id || 'br-ngkb-ts-01';
    const orderedAt = o.created_at || nowIso;
    const businessDate = orderedAt.slice(0, 10);
    const month = orderedAt.slice(0, 7);
    const paymentMethod = paymentByOrder.get(o.id) || 'upi';
    const orderItems = itemsByOrder.get(o.id) || [];

    if (o.status !== 'cancelled') {
      const bdKey = `${branchId}::${businessDate}`;
      const bd = branchDayMap.get(bdKey) || {
        organization_id: ORG_ID,
        branch_id: branchId,
        business_date: businessDate,
        order_count: 0,
        total_sales: 0,
        subtotal_total: 0,
        tax_total: 0,
        discount_total: 0,
        cash_sales: 0,
        card_sales: 0,
        upi_sales: 0,
        other_sales: 0,
      };
      const total = Number(o.total || 0);
      bd.order_count += 1;
      bd.total_sales += total;
      bd.subtotal_total += Number(o.subtotal || 0);
      bd.tax_total += Number(o.tax_amount || 0);
      bd.discount_total += Number(o.discount_amount || 0);
      if (paymentMethod === 'cash') bd.cash_sales += total;
      else if (paymentMethod === 'card') bd.card_sales += total;
      else if (paymentMethod === 'upi') bd.upi_sales += total;
      else bd.other_sales += total;
      branchDayMap.set(bdKey, bd);

      for (const it of orderItems) {
        const itKey = `${branchId}::${businessDate}::${it.product_name}`;
        const cur = itemDayMap.get(itKey) || {
          organization_id: ORG_ID,
          branch_id: branchId,
          business_date: businessDate,
          product_id: it.product_id || null,
          product_name: it.product_name,
          quantity_sold: 0,
          total_revenue: 0,
          order_count: 0,
        };
        cur.quantity_sold += Number(it.quantity || 0);
        cur.total_revenue += Number(it.subtotal || 0);
        cur.order_count += 1;
        itemDayMap.set(itKey, cur);
      }
    }

    if (month < cutoffMonth) {
      const archKey = `${branchId}::${month}`;
      const list = coldArchives.get(archKey) || [];
      list.push({
        id: o.id,
        organization_id: ORG_ID,
        branch_id: branchId,
        terminal_id: null,
        order_number: o.order_number,
        order_type: o.type || 'dine_in',
        status: o.status || 'completed',
        subtotal: Number(o.subtotal || 0),
        tax_total: Number(o.tax_amount || 0),
        discount_total: Number(o.discount_amount || 0),
        grand_total: Number(o.total || 0),
        payment_method: paymentMethod,
        ordered_at: orderedAt,
        synced_at: o.updated_at || orderedAt,
        items: orderItems.map((it) => ({
          id: it.id,
          product_id: it.product_id || null,
          product_name: it.product_name,
          quantity: Number(it.quantity || 0),
          unit_price: Number(it.unit_price || 0),
          subtotal: Number(it.subtotal || 0),
          tax_amount: Number(it.tax_amount || 0),
          discount_amount: 0,
        })),
      });
      coldArchives.set(archKey, list);
    }
  }

  console.log(`[Tiering Backfill] Computed ${branchDayMap.size} daily_branch_sales rows, ${itemDayMap.size} daily_item_sales rows, and ${coldArchives.size} monthly cold archive files.`);

  // Write .ndjson.gz files
  const archiveDir = path.join(TMP_DIR, 'archives');
  fs.mkdirSync(archiveDir, { recursive: true });
  const manifestRows = [];
  let totalGzBytes = 0;

  for (const [archKey, recs] of coldArchives.entries()) {
    const [branchId, month] = archKey.split('::');
    const r2Key = `${ORG_ID}/archive/orders/${month}/${branchId}.ndjson.gz`;
    const ndjson = recs.map((r) => JSON.stringify(r)).join('\n') + '\n';
    const gz = zlib.gzipSync(Buffer.from(ndjson, 'utf8'));
    totalGzBytes += gz.byteLength;

    const localGzPath = path.join(archiveDir, `${branchId}_${month}.ndjson.gz`);
    fs.writeFileSync(localGzPath, gz);

    let itemCount = 0;
    for (const r of recs) itemCount += r.items.length;

    manifestRows.push({ branchId, month, r2Key, localGzPath, orderCount: recs.length, itemCount, byteSize: gz.byteLength });
  }

  console.log(`[Tiering Backfill] Generated ${manifestRows.length} .ndjson.gz files (${(totalGzBytes / 1024).toFixed(1)} KB total compressed).`);

  // Generate batched SQL for daily_branch_sales, daily_item_sales, and archive_manifests
  const summarySqlStmts = [];
  for (const bd of branchDayMap.values()) {
    summarySqlStmts.push(
      `INSERT INTO daily_branch_sales (organization_id, branch_id, business_date, order_count, total_sales, subtotal_total, tax_total, discount_total, cash_sales, card_sales, upi_sales, other_sales, updated_at) VALUES (${sqlStr(bd.organization_id)}, ${sqlStr(bd.branch_id)}, ${sqlStr(bd.business_date)}, ${bd.order_count}, ${bd.total_sales.toFixed(2)}, ${bd.subtotal_total.toFixed(2)}, ${bd.tax_total.toFixed(2)}, ${bd.discount_total.toFixed(2)}, ${bd.cash_sales.toFixed(2)}, ${bd.card_sales.toFixed(2)}, ${bd.upi_sales.toFixed(2)}, ${bd.other_sales.toFixed(2)}, ${sqlStr(nowIso)}) ON CONFLICT(organization_id, branch_id, business_date) DO UPDATE SET order_count=excluded.order_count, total_sales=excluded.total_sales, subtotal_total=excluded.subtotal_total, tax_total=excluded.tax_total, discount_total=excluded.discount_total, cash_sales=excluded.cash_sales, card_sales=excluded.card_sales, upi_sales=excluded.upi_sales, other_sales=excluded.other_sales, updated_at=excluded.updated_at;`
    );
  }
  for (const it of itemDayMap.values()) {
    summarySqlStmts.push(
      `INSERT INTO daily_item_sales (organization_id, branch_id, business_date, product_id, product_name, quantity_sold, total_revenue, order_count, updated_at) VALUES (${sqlStr(it.organization_id)}, ${sqlStr(it.branch_id)}, ${sqlStr(it.business_date)}, ${sqlStr(it.product_id)}, ${sqlStr(it.product_name)}, ${it.quantity_sold}, ${it.total_revenue.toFixed(2)}, ${it.order_count}, ${sqlStr(nowIso)}) ON CONFLICT(organization_id, branch_id, business_date, product_name) DO UPDATE SET quantity_sold=excluded.quantity_sold, total_revenue=excluded.total_revenue, order_count=excluded.order_count, updated_at=excluded.updated_at;`
    );
  }
  for (const m of manifestRows) {
    summarySqlStmts.push(
      `INSERT INTO archive_manifests (organization_id, branch_id, archive_month, r2_key, order_count, item_count, byte_size, archived_at) VALUES (${sqlStr(ORG_ID)}, ${sqlStr(m.branchId)}, ${sqlStr(m.month)}, ${sqlStr(m.r2Key)}, ${m.orderCount}, ${m.itemCount}, ${m.byteSize}, ${sqlStr(nowIso)}) ON CONFLICT(organization_id, branch_id, archive_month) DO UPDATE SET r2_key=excluded.r2_key, order_count=excluded.order_count, item_count=excluded.item_count, byte_size=excluded.byte_size, archived_at=excluded.archived_at;`
    );
  }

  const BATCH_SIZE = 200;
  const sqlFiles = [];
  for (let i = 0; i < summarySqlStmts.length; i += BATCH_SIZE) {
    const filePath = path.join(TMP_DIR, `summaries_${String(sqlFiles.length).padStart(3, '0')}.sql`);
    fs.writeFileSync(filePath, summarySqlStmts.slice(i, i + BATCH_SIZE).join('\n'), 'utf8');
    sqlFiles.push(filePath);
  }
  console.log(`[Tiering Backfill] Prepared ${sqlFiles.length} SQL batch files in ${TMP_DIR}`);

  if (!EXECUTE) {
    console.log(`[Tiering Backfill] Dry-run complete. Re-run with --execute --target=local|remote to upload to ${USE_R2 ? 'R2' : `S3 (${S3_BUCKET} in ${S3_REGION})`}, apply D1 summaries, and trim >90d rows.`);
    return;
  }

  const targetFlag = TARGET === 'remote' ? '--remote' : '--local';

  // 1. Upload .ndjson.gz archives to S3 (default) or R2 (--r2)
  if (USE_R2) {
    for (const m of manifestRows) {
      console.log(`  Uploading R2: ${m.r2Key} (${m.byteSize} bytes)...`);
      runWrangler(['r2', 'object', 'put', `orderitup-media/${m.r2Key}`, `--file=${m.localGzPath}`, targetFlag]);
    }
  } else {
    const { S3Client, PutObjectCommand } = await import('@aws-sdk/client-s3');
    const s3 = new S3Client({ region: S3_REGION });
    for (const m of manifestRows) {
      console.log(`  Uploading S3 (${S3_BUCKET} @ ${S3_REGION}): ${m.r2Key} (${m.byteSize} bytes)...`);
      await s3.send(
        new PutObjectCommand({
          Bucket: S3_BUCKET,
          Key: m.r2Key,
          Body: fs.readFileSync(m.localGzPath),
          ContentType: 'application/x-ndjson',
          ContentEncoding: 'gzip',
          Metadata: {
            organizationid: ORG_ID,
            branchid: m.branchId,
            archivemonth: m.month,
            ordercount: String(m.orderCount),
          },
        }),
      );
    }
  }

  // 2. Apply summary + manifest SQL batches to D1
  for (const sqlFile of sqlFiles) {
    console.log(`  Executing D1 batch: ${path.basename(sqlFile)}...`);
    runWrangler(['d1', 'execute', 'orderitup-d1-prod', targetFlag, `--file=${sqlFile}`]);
  }

  // 3. Safely trim >90-day raw rows from D1 in CPU-safe chunks (LIMIT 20)
  console.log(`[Tiering Backfill] Trimming orders older than ${cutoffMonth}-01 from D1 in CPU-safe batches...`);
  let totalDeleted = 0;
  while (true) {
    const out = runWrangler([
      'd1', 'execute', 'orderitup-d1-prod', targetFlag,
      '--command', `DELETE FROM synced_orders WHERE organization_id='${ORG_ID}' AND substr(ordered_at, 1, 7) < '${cutoffMonth}' LIMIT 20;`,
    ]);
    const match = out.match(/"changes"\s*:\s*(\d+)/);
    const changes = match ? Number(match[1]) : 0;
    totalDeleted += changes;
    if (changes === 0) break;
  }
  console.log(`[Tiering Backfill] Done! Trimmed ${totalDeleted} cold order rows from D1.`);
}

main();
