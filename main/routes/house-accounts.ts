import { Router, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { getDatabase, now, withTxn } from '../db';
import { requireRole } from '../middleware/security';
import { ROLE_ACCESS } from '../../shared/role-permissions';

const router = Router();

// GET /api/house-accounts
router.get('/', requireRole(...ROLE_ACCESS.ownerManagerCashier), (_req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const accounts = db.prepare('SELECT * FROM house_accounts ORDER BY name ASC').all();
    res.json({ house_accounts: accounts });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

// POST /api/house-accounts
router.post('/', requireRole(...ROLE_ACCESS.ownerManager), (req: Request, res: Response) => {
  try {
    const { name, contact_name, phone, email, credit_limit_cents, branch_id } = req.body || {};
    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'name is required' });
    }
    const limitCents = Math.max(0, Math.round(Number(credit_limit_cents) || 0));
    const db = getDatabase();
    const id = `ha_${randomUUID()}`;
    const ts = now();
    db.prepare(`
      INSERT INTO house_accounts (id, name, contact_name, phone, email, credit_limit_cents, current_balance_cents, status, branch_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, 'active', ?, ?, ?)
    `).run(id, String(name).trim(), contact_name || null, phone || null, email || null, limitCents, branch_id || null, ts, ts);
    res.status(201).json({ house_account: db.prepare('SELECT * FROM house_accounts WHERE id = ?').get(id) });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

// GET /api/house-accounts/:id/transactions
router.get('/:id/transactions', requireRole(...ROLE_ACCESS.ownerManagerCashier), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const account = db.prepare('SELECT * FROM house_accounts WHERE id = ?').get(req.params.id);
    if (!account) return res.status(404).json({ error: 'House account not found' });
    const transactions = db.prepare('SELECT * FROM house_account_transactions WHERE account_id = ? ORDER BY created_at DESC LIMIT 100').all(req.params.id);
    res.json({ house_account: account, transactions });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

// POST /api/house-accounts/:id/payment — record settlement payment against house account balance
router.post('/:id/payment', requireRole(...ROLE_ACCESS.ownerManagerCashier), (req: Request, res: Response) => {
  try {
    const amountCents = Math.round(Number(req.body?.amount_cents) || 0);
    if (!Number.isInteger(amountCents) || amountCents <= 0) {
      return res.status(400).json({ error: 'amount_cents must be a positive integer' });
    }
    const db = getDatabase();
    const userId = (req as any).user?.userId || null;
    const ts = now();

    const updated = withTxn(() => {
      const account = db.prepare('SELECT * FROM house_accounts WHERE id = ?').get(req.params.id) as any;
      if (!account) throw Object.assign(new Error('House account not found'), { statusCode: 404 });
      const newBalance = Number(account.current_balance_cents) - amountCents;
      db.prepare('UPDATE house_accounts SET current_balance_cents = ?, updated_at = ? WHERE id = ?').run(newBalance, ts, account.id);
      db.prepare(`
        INSERT INTO house_account_transactions (id, account_id, type, amount_cents, reference, notes, user_id, created_at)
        VALUES (?, ?, 'payment', ?, ?, ?, ?, ?)
      `).run(`hat_${randomUUID()}`, account.id, amountCents, req.body?.reference || null, req.body?.notes || 'Account payment', userId, ts);
      return db.prepare('SELECT * FROM house_accounts WHERE id = ?').get(account.id);
    });

    res.json({ house_account: updated });
  } catch (error: any) {
    res.status(error.statusCode || 500).json({ error: error.message || 'Internal server error' });
  }
});

export const houseAccountRoutes = router;
