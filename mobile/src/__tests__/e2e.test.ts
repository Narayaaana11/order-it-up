import assert from "node:assert/strict";
import test from "node:test";
import { calculateCartTotals, useCartStore } from "../store/cartStore.ts";

const CLOUD_API = "https://orderitup-cloud-api.narayaaana11.workers.dev";

test("cartStore adds items, calculates CGST/SGST totals, and clears cleanly", () => {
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

  useCartStore.getState().clearCart();
  assert.equal(useCartStore.getState().items.length, 0);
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

test("Cloudflare Worker /api/auth/login authenticates seeded owner and loads catalog/customers", async () => {
  const loginRes = await fetch(`${CLOUD_API}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "admin@orderitup.com", password: "admin12345" }),
  });
  assert.equal(loginRes.status, 200);
  const loginJson = await loginRes.json();
  const token = loginJson.access_token || loginJson.token;
  assert.ok(token);

  const headers = { Authorization: `Bearer ${token}` };
  const [prodRes, catRes, addonRes, custRes] = await Promise.all([
    fetch(`${CLOUD_API}/api/products`, { headers }),
    fetch(`${CLOUD_API}/api/categories`, { headers }),
    fetch(`${CLOUD_API}/api/addon-groups`, { headers }),
    fetch(`${CLOUD_API}/api/customers`, { headers }),
  ]);

  assert.equal(prodRes.status, 200);
  assert.equal(catRes.status, 200);
  assert.equal(addonRes.status, 200);
  assert.equal(custRes.status, 200);
});
