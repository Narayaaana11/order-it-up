import { Router, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { getDatabase, now } from '../db';
import { requireRole } from '../middleware/security';
import { ROLE_ACCESS } from '../../shared/role-permissions';

const router = Router();

// GET /api/combos — list combos with component items
router.get('/', (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const combos = db.prepare(`
      SELECT c.*, p.name as product_name, p.price as product_price, p.is_active as product_active
      FROM combos c
      LEFT JOIN products p ON c.product_id = p.id
      ORDER BY c.created_at DESC
    `).all() as any[];

    const comboIds = combos.map((c) => c.id);
    const itemsByCombo: Record<string, any[]> = {};
    if (comboIds.length > 0) {
      const ph = comboIds.map(() => '?').join(',');
      const rows = db.prepare(`
        SELECT ci.*, p.name as product_name, p.price as unit_price
        FROM combo_items ci
        JOIN products p ON ci.product_id = p.id
        WHERE ci.combo_id IN (${ph})
      `).all(...comboIds) as any[];
      for (const row of rows) {
        if (!itemsByCombo[row.combo_id]) itemsByCombo[row.combo_id] = [];
        itemsByCombo[row.combo_id].push(row);
      }
    }

    res.json({ combos: combos.map((c) => ({ ...c, items: itemsByCombo[c.id] || [] })) });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

// POST /api/combos — create a combo / meal deal
router.post('/', requireRole(...ROLE_ACCESS.ownerManager), (req: Request, res: Response) => {
  try {
    const { product_id, name, price, items } = req.body || {};
    if (!product_id || !name || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'product_id, name, and items[] are required' });
    }
    const db = getDatabase();
    const comboId = `cmb_${randomUUID()}`;
    const ts = now();

    db.transaction(() => {
      db.prepare(`
        INSERT INTO combos (id, product_id, name, price, is_active, created_at, updated_at)
        VALUES (?, ?, ?, ?, 1, ?, ?)
      `).run(comboId, product_id, String(name).trim(), Number(price) || 0, ts, ts);

      const ins = db.prepare('INSERT INTO combo_items (id, combo_id, product_id, quantity) VALUES (?, ?, ?, ?)');
      for (const item of items) {
        if (!item?.product_id) continue;
        ins.run(`cbi_${randomUUID()}`, comboId, item.product_id, Math.max(1, Number(item.quantity) || 1));
      }
    })();

    const created = db.prepare('SELECT * FROM combos WHERE id = ?').get(comboId);
    const comboItems = db.prepare('SELECT * FROM combo_items WHERE combo_id = ?').all(comboId);
    res.status(201).json({ combo: { ...(created as any), items: comboItems } });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

// DELETE /api/combos/:id
router.delete('/:id', requireRole(...ROLE_ACCESS.ownerManager), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const result = db.prepare('DELETE FROM combos WHERE id = ?').run(req.params.id);
    if (result.changes === 0) return res.status(404).json({ error: 'Combo not found' });
    res.json({ ok: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

export const comboRoutes = router;
