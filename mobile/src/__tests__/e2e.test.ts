import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { calculateCartTotals, useCartStore } from "../store/cartStore.ts";

const require = createRequire(import.meta.url);
const CLOUD_API = "https://orderitup-cloud-api.narayaaana11.workers.dev";

test("cartStore adds items, calculates CGST/SGST totals, respects gstEnabled=false, and clears", () => {
  const store = useCartStore.getState();
  store.clearCart();

  store.addItem({ id: "p1", name: "Paneer Tikka", price: 280, dietary_type: "veg" });
  store.addItem({ id: "p1", name: "Paneer Tikka", price: 280, dietary_type: "veg" });
  store.addItem(
    { id: "p2", name: "Butter Chicken", price: 360, dietary_type: "non_veg" },
    [{ id: "m1", name: "Extra Butter", price: 40, quantity: 1 }]
  );

  const { items, discountAmount } = useCartStore.getState();
  const totals = calculateCartTotals(items, discountAmount);

  assert.equal(totals.itemCount, 3);
  assert.equal(totals.subtotal, 960);
  assert.equal(totals.cgst, 24);
  assert.equal(totals.sgst, 24);
  assert.equal(totals.grandTotal, 1008);

  const noGstTotals = calculateCartTotals(items, 60, { gstEnabled: false });
  assert.equal(noGstTotals.cgst, 0);
  assert.equal(noGstTotals.sgst, 0);
  assert.equal(noGstTotals.grandTotal, 900);

  useCartStore.getState().clearCart();
  assert.equal(useCartStore.getState().items.length, 0);
});

test("offline UPI QR SVG generation works without network access", async () => {
  const QRCode = require("qrcode") as {
    toString: (text: string, opts: { type: "svg"; margin?: number; width?: number }) => Promise<string>;
  };
  const svg = await QRCode.toString("upi://pay?pa=test@upi&pn=Test&am=100.00&cu=INR", {
    type: "svg",
    margin: 0,
    width: 120,
  });
  assert.ok(svg.startsWith("<svg"));
  assert.ok(!svg.includes("qrserver.com"));
});

test("Cloudflare Worker /api/health returns operational status", async () => {
  const res = await fetch(`${CLOUD_API}/api/health`);
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.service, "orderitup-cloud-api");
  assert.equal(json.status, "operational");
  assert.equal(json.bindings?.d1, true);
  assert.equal(json.bindings?.realtime, true);
});

test("Cloudflare Worker /api/auth/me rejects unauthenticated requests with 401", async () => {
  const res = await fetch(`${CLOUD_API}/api/auth/me`);
  assert.equal(res.status, 401);
});

test("Cloudflare Worker end-to-end POS, Inventory, Held Orders, KDS, Shifts & Reports", async () => {
  const loginRes = await fetch(`${CLOUD_API}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "admin@orderitup.com", password: "admin12345" }),
  });
  assert.equal(loginRes.status, 200);
  const loginJson = await loginRes.json();
  const token = loginJson.access_token || loginJson.token;
  assert.ok(token);

  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  // Branches & core GET endpoints
  const branchRes = await fetch(`${CLOUD_API}/api/branches`, { headers });
  assert.equal(branchRes.status, 200);
  const branchJson = await branchRes.json();
  const branchId = branchJson.branches?.[0]?.id;
  assert.ok(branchId, "Expected at least one branch");

  const [prodRes, catRes, addonRes, custRes, tblRes, kdsRes, shiftRes, closuresRes, reportsRes] =
    await Promise.all([
      fetch(`${CLOUD_API}/api/products`, { headers }),
      fetch(`${CLOUD_API}/api/categories`, { headers }),
      fetch(`${CLOUD_API}/api/addon-groups`, { headers }),
      fetch(`${CLOUD_API}/api/customers`, { headers }),
      fetch(`${CLOUD_API}/api/tables?branch_id=${branchId}`, { headers }),
      fetch(`${CLOUD_API}/api/kitchen/tickets?branch_id=${branchId}`, { headers }),
      fetch(`${CLOUD_API}/api/cash-closures/sessions/current?branch_id=${branchId}`, { headers }),
      fetch(`${CLOUD_API}/api/cash-closures?branch_id=${branchId}`, { headers }),
      fetch(
        `${CLOUD_API}/api/reports?branch_id=${branchId}&start_date=2026-12-01&end_date=2026-12-10`,
        { headers }
      ),
    ]);

  assert.equal(prodRes.status, 200);
  assert.equal(catRes.status, 200);
  assert.equal(addonRes.status, 200);
  assert.equal(custRes.status, 200);
  assert.equal(tblRes.status, 200);
  assert.equal(kdsRes.status, 200);
  assert.equal(shiftRes.status, 200);
  assert.equal(closuresRes.status, 200);
  assert.equal(reportsRes.status, 200);

  // Products CRUD round-trip
  const createdProdRes = await fetch(`${CLOUD_API}/api/products`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      name: "E2E Test Samosa",
      price: 25,
      sku: "E2E-01",
      dietary_type: "veg",
      tags: ["veg"],
      is_available: true,
    }),
  });
  assert.ok(
    createdProdRes.status === 200 || createdProdRes.status === 201,
    `Expected 200/201 creating product, got ${createdProdRes.status}: ${await createdProdRes.clone().text()}`
  );
  const createdProdJson = await createdProdRes.json();
  const prodId = createdProdJson.product?.id || createdProdJson.id;
  assert.ok(prodId, "Expected created product id");

  const toggleProdRes = await fetch(`${CLOUD_API}/api/products/${prodId}`, {
    method: "PUT",
    headers,
    body: JSON.stringify({ is_available: false }),
  });
  assert.equal(toggleProdRes.status, 200);

  const putProdRes = await fetch(`${CLOUD_API}/api/products/${prodId}`, {
    method: "PUT",
    headers,
    body: JSON.stringify({ name: "E2E Test Samosa Updated", price: 30, is_available: true }),
  });
  assert.equal(putProdRes.status, 200);

  const delProdRes = await fetch(`${CLOUD_API}/api/products/${prodId}`, {
    method: "DELETE",
    headers,
  });
  assert.equal(delProdRes.status, 200);

  // Ingredients CRUD round-trip
  const createdIngRes = await fetch(`${CLOUD_API}/api/inventory/ingredients`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      branch_id: branchId,
      name: "E2E Test Flour",
      unit: "kg",
      current_stock: 10,
      par_level: 5,
      minimum_stock: 5,
    }),
  });
  assert.ok(
    createdIngRes.status === 200 || createdIngRes.status === 201,
    `Expected 200/201 creating ingredient, got ${createdIngRes.status}: ${await createdIngRes.clone().text()}`
  );
  const createdIngJson = await createdIngRes.json();
  const ingId = createdIngJson.ingredient?.id || createdIngJson.id;
  assert.ok(ingId, "Expected created ingredient id");

  const putIngRes = await fetch(`${CLOUD_API}/api/inventory/ingredients/${ingId}`, {
    method: "PUT",
    headers,
    body: JSON.stringify({ name: "E2E Test Flour Updated", unit: "kg", current_stock: 12, par_level: 5 }),
  });
  assert.equal(putIngRes.status, 200);

  const delIngRes = await fetch(`${CLOUD_API}/api/inventory/ingredients/${ingId}`, {
    method: "DELETE",
    headers,
  });
  assert.equal(delIngRes.status, 200);

  // Held order create + list + delete
  const heldRes = await fetch(`${CLOUD_API}/api/held-orders`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      branch_id: branchId,
      table_name: "Takeaway",
      guest_count: 1,
      items: [{ product_id: "p1", product_name: "Test Item", quantity: 1, unit_price: 50 }],
    }),
  });
  assert.ok(
    heldRes.status === 200 || heldRes.status === 201,
    `Expected 200/201 creating held order, got ${heldRes.status}`
  );
  const heldJson = await heldRes.json();
  const heldId = heldJson.held_order?.id || heldJson.id;
  assert.ok(heldId, "Expected held order id");

  const delHeldRes = await fetch(`${CLOUD_API}/api/held-orders/${heldId}`, {
    method: "DELETE",
    headers,
  });
  assert.equal(delHeldRes.status, 200);
});
