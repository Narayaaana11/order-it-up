import { Router, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { getDatabase, now, withTxn } from '../db';
import { requireRole } from '../middleware/security';
import { ROLE_ACCESS } from '../../shared/role-permissions';
import { recordAudit } from '../services/audit';

const router = Router();

// GET /api/gift-cards — list gift cards
router.get('/', requireRole(...ROLE_ACCESS.ownerManagerCashier), (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const cards = db.prepare(`
      SELECT gc.*, c.name as customer_name, c.phone as customer_phone
      FROM gift_cards gc
      LEFT JOIN customers c ON gc.customer_id = c.id
      ORDER BY gc.created_at DESC
      LIMIT 200
    `).all();
    res.json({ gift_cards: cards });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

// GET /api/gift-cards/lookup?code=XXX
router.get('/lookup', requireRole(...ROLE_ACCESS.ownerManagerCashier), (req: Request, res: Response) => {
  try {
    const code = String(req.query.code || '').trim().toUpperCase();
    if (!code) return res.status(400).json({ error: 'code is required' });
    const db = getDatabase();
    const card = db.prepare('SELECT * FROM gift_cards WHERE UPPER(code) = ?').get(code) as any;
    if (!card) return res.status(404).json({ error: 'Gift card not found' });
    const transactions = db.prepare('SELECT * FROM gift_card_transactions WHERE gift_card_id = ? ORDER BY created_at DESC LIMIT 50').all(card.id);
    res.json({ gift_card: card, transactions });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

// POST /api/gift-cards — issue new gift card
router.post('/', requireRole(...ROLE_ACCESS.ownerManagerCashier), (req: Request, res: Response) => {
  try {
    const { code, initial_balance_cents, customer_id, expires_at } = req.body || {};
    const balanceCents = Math.round(Number(initial_balance_cents) || 0);
    if (!Number.isInteger(balanceCents) || balanceCents <= 0) {
      return res.status(400).json({ error: 'initial_balance_cents must be a positive integer' });
    }
    const normalizedCode = (code ? String(code).trim().toUpperCase() : `GC-${randomUUID().slice(0, 8).toUpperCase()}`);
    const db = getDatabase();
    const existing = db.prepare('SELECT id FROM gift_cards WHERE UPPER(code) = ?').get(normalizedCode);
    if (existing) return res.status(409).json({ error: 'Gift card code already exists' });

    const id = `gc_${randomUUID()}`;
    const ts = now();
    const userId = (req as any).user?.userId || null;

    withTxn(() => {
      db.prepare(`
        INSERT INTO gift_cards (id, code, initial_balance_cents, current_balance_cents, status, customer_id, expires_at, created_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)
      `).run(id, normalizedCode, balanceCents, balanceCents, customer_id || null, expires_at || null, userId, ts, ts);

      db.prepare(`
        INSERT INTO gift_card_transactions (id, gift_card_id, type, amount_cents, user_id, notes, created_at)
        VALUES (?, ?, 'issue', ?, ?, 'Initial issuance', ?)
      `).run(`gct_${randomUUID()}`, id, balanceCents, userId, ts);

      recordAudit({
        action: 'gift_card_issue',
        entity_type: 'gift_card',
        entity_id: id,
        after_json: JSON.stringify({ code: normalizedCode, initial_balance_cents: balanceCents }),
        actor_user_id: userId,
        actor_role: (req as any).user?.role || null,
        ip: req.ip || null,
        severity: 'info',
      }, db);
    });

    const card = db.prepare('SELECT * FROM gift_cards WHERE id = ?').get(id);
    res.status(201).json({ gift_card: card });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

// POST /api/gift-cards/:id/reload
router.post('/:id/reload', requireRole(...ROLE_ACCESS.ownerManagerCashier), (req: Request, res: Response) => {
  try {
    const amountCents = Math.round(Number(req.body?.amount_cents) || 0);
    if (!Number.isInteger(amountCents) || amountCents <= 0) {
      return res.status(400).json({ error: 'amount_cents must be a positive integer' });
    }
    const db = getDatabase();
    const userId = (req as any).user?.userId || null;
    const ts = now();

    const updated = withTxn(() => {
      const card = db.prepare('SELECT * FROM gift_cards WHERE id = ?').get(req.params.id) as any;
      if (!card) throw Object.assign(new Error('Gift card not found'), { statusCode: 404 });
      if (card.status === 'disabled') throw Object.assign(new Error('Gift card is disabled'), { statusCode: 409 });

      const newBalance = Number(card.current_balance_cents) + amountCents;
      db.prepare("UPDATE gift_cards SET current_balance_cents = ?, status = 'active', updated_at = ? WHERE id = ?")
        .run(newBalance, ts, card.id);
      db.prepare(`
        INSERT INTO gift_card_transactions (id, gift_card_id, type, amount_cents, user_id, notes, created_at)
        VALUES (?, ?, 'reload', ?, ?, ?, ?)
      `).run(`gct_${randomUUID()}`, card.id, amountCents, userId, req.body?.notes || 'Reload', ts);
      return db.prepare('SELECT * FROM gift_cards WHERE id = ?').get(card.id);
    });

    res.json({ gift_card: updated });
  } catch (error: any) {
    res.status(error.statusCode || 500).json({ error: error.message || 'Internal server error' });
  }
});

// PATCH /api/gift-cards/:id/status
router.patch('/:id/status', requireRole(...ROLE_ACCESS.ownerManager), (req: Request, res: Response) => {
  try {
    const status = req.body?.status;
    if (!['active', 'disabled'].includes(status)) {
      return res.status(400).json({ error: "status must be 'active' or 'disabled'" });
    }
    const db = getDatabase();
    const result = db.prepare('UPDATE gift_cards SET status = ?, updated_at = ? WHERE id = ?').run(status, now(), req.params.id);
    if (result.changes === 0) return res.status(404).json({ error: 'Gift card not found' });
    res.json({ ok: true, status });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

export const giftCardRoutes = router;
