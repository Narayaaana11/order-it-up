import { Router, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { getDatabase, now } from '../db';
import { requireRole } from '../middleware/security';
import { ROLE_ACCESS } from '../../shared/role-permissions';
import { notifyOrderUpdated } from '../services/kds';

const router = Router();

// GET /api/delivery/drivers
router.get('/drivers', requireRole(...ROLE_ACCESS.ownerManagerCashier), (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const drivers = db.prepare('SELECT * FROM delivery_drivers WHERE is_active = 1 ORDER BY name ASC').all();
    res.json({ drivers });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

// POST /api/delivery/drivers
router.post('/drivers', requireRole(...ROLE_ACCESS.ownerManager), (req: Request, res: Response) => {
  try {
    const { name, phone, vehicle_number, branch_id } = req.body || {};
    if (!name || !phone) return res.status(400).json({ error: 'name and phone are required' });
    const db = getDatabase();
    const id = `drv_${randomUUID()}`;
    const ts = now();
    db.prepare(`
      INSERT INTO delivery_drivers (id, name, phone, vehicle_number, status, branch_id, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'available', ?, 1, ?, ?)
    `).run(id, String(name).trim(), String(phone).trim(), vehicle_number || null, branch_id || null, ts, ts);
    res.status(201).json({ driver: db.prepare('SELECT * FROM delivery_drivers WHERE id = ?').get(id) });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

// GET /api/delivery/orders — active delivery orders
router.get('/orders', requireRole(...ROLE_ACCESS.ownerManagerCashier), (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const orders = db.prepare(`
      SELECT o.*, d.name as assigned_driver_name, d.phone as assigned_driver_phone
      FROM orders o
      LEFT JOIN delivery_drivers d ON o.driver_id = d.id
      WHERE o.type = 'delivery' AND o.status != 'cancelled'
      ORDER BY o.created_at DESC
      LIMIT 100
    `).all();
    res.json({ orders });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

// POST /api/delivery/assign
router.post('/assign', requireRole(...ROLE_ACCESS.ownerManagerCashier), (req: Request, res: Response) => {
  try {
    const { order_id, driver_id } = req.body || {};
    if (!order_id || !driver_id) return res.status(400).json({ error: 'order_id and driver_id are required' });
    const db = getDatabase();
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(order_id) as any;
    if (!order) return res.status(404).json({ error: 'Order not found' });
    const driver = db.prepare('SELECT * FROM delivery_drivers WHERE id = ? AND is_active = 1').get(driver_id) as any;
    if (!driver) return res.status(404).json({ error: 'Driver not found' });

    const ts = now();
    db.transaction(() => {
      db.prepare(`
        UPDATE orders
        SET driver_id = ?, rider_name = ?, rider_phone = ?, rider_status = 'assigned', driver_assigned_at = ?, updated_at = ?
        WHERE id = ?
      `).run(driver.id, driver.name, driver.phone, ts, ts, order.id);
      db.prepare("UPDATE delivery_drivers SET status = 'on_delivery', updated_at = ? WHERE id = ?").run(ts, driver.id);
    })();

    notifyOrderUpdated();
    res.json({ ok: true, order: db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id) });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

// PATCH /api/delivery/:orderId/status
router.patch('/:orderId/status', requireRole(...ROLE_ACCESS.ownerManagerCashier), (req: Request, res: Response) => {
  try {
    const status = String(req.body?.rider_status || '');
    if (!['assigned', 'picked_up', 'delivered', 'failed'].includes(status)) {
      return res.status(400).json({ error: "rider_status must be 'assigned', 'picked_up', 'delivered', or 'failed'" });
    }
    const db = getDatabase();
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.orderId) as any;
    if (!order) return res.status(404).json({ error: 'Order not found' });
    const ts = now();
    db.transaction(() => {
      db.prepare('UPDATE orders SET rider_status = ?, updated_at = ? WHERE id = ?').run(status, ts, order.id);
      if ((status === 'delivered' || status === 'failed') && order.driver_id) {
        db.prepare("UPDATE delivery_drivers SET status = 'available', updated_at = ? WHERE id = ?").run(ts, order.driver_id);
      }
    })();
    notifyOrderUpdated();
    res.json({ ok: true, rider_status: status });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

// POST /api/delivery/:orderId/settle-cod
router.post('/:orderId/settle-cod', requireRole(...ROLE_ACCESS.ownerManagerCashier), (req: Request, res: Response) => {
  try {
    const codAmount = Number(req.body?.cod_amount);
    if (!Number.isFinite(codAmount) || codAmount < 0) {
      return res.status(400).json({ error: 'cod_amount must be a non-negative number' });
    }
    const db = getDatabase();
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.orderId) as any;
    if (!order) return res.status(404).json({ error: 'Order not found' });
    const ts = now();
    db.prepare('UPDATE orders SET delivery_cod_collected = ?, delivery_settled_at = ?, updated_at = ? WHERE id = ?')
      .run(codAmount, ts, ts, order.id);
    res.json({ ok: true, delivery_cod_collected: codAmount, delivery_settled_at: ts });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

export const deliveryRoutes = router;
