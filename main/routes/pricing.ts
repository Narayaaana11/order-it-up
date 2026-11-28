import { Router, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { getDatabase, now } from '../db';
import { requireRole } from '../middleware/security';
import { ROLE_ACCESS } from '../../shared/role-permissions';

const router = Router();

// GET /api/pricing/schedules — list all happy hour / daypart price schedules
router.get('/schedules', (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const schedules = db.prepare('SELECT * FROM price_schedules ORDER BY created_at DESC').all();
    res.json({ schedules });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

// GET /api/pricing/active — return currently active price schedules
router.get('/active', (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const channel = typeof req.query.channel === 'string' ? req.query.channel : 'all';
    const d = new Date();
    const dayBit = 1 << d.getDay();
    const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const rows = db.prepare('SELECT * FROM price_schedules WHERE is_active = 1').all() as any[];
    const active = rows.filter((r) => {
      if ((Number(r.day_of_week_mask) & dayBit) === 0) return false;
      if (r.channel !== 'all' && channel !== 'all' && r.channel !== channel) return false;
      return hhmm >= r.start_time && hhmm <= r.end_time;
    });
    res.json({ schedules: active });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

// POST /api/pricing/schedules
router.post('/schedules', requireRole(...ROLE_ACCESS.ownerManager), (req: Request, res: Response) => {
  try {
    const { name, day_of_week_mask = 127, start_time, end_time, discount_percent = 0, channel = 'all', category_id = null, product_id = null } = req.body || {};
    if (!name || !start_time || !end_time) {
      return res.status(400).json({ error: 'name, start_time, and end_time are required' });
    }
    const id = `ps_${randomUUID()}`;
    const ts = now();
    const db = getDatabase();
    db.prepare(`
      INSERT INTO price_schedules (id, name, day_of_week_mask, start_time, end_time, discount_percent, channel, category_id, product_id, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(id, String(name).trim(), Number(day_of_week_mask), String(start_time), String(end_time), Number(discount_percent), channel, category_id, product_id, ts, ts);
    res.status(201).json({ schedule: db.prepare('SELECT * FROM price_schedules WHERE id = ?').get(id) });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

// DELETE /api/pricing/schedules/:id
router.delete('/schedules/:id', requireRole(...ROLE_ACCESS.ownerManager), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const r = db.prepare('DELETE FROM price_schedules WHERE id = ?').run(req.params.id);
    if (r.changes === 0) return res.status(404).json({ error: 'Schedule not found' });
    res.json({ ok: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

export const pricingRoutes = router;
