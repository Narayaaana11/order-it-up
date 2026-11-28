/** Staff management API (alias for /api/users). */
import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { getDatabase, getSettingValue, now } from '../db';
import { requireRole, validatePassword, authRateLimit, invalidateUserAuthCache } from '../middleware/security';
import { isValidEmail } from './auth';
import { ROLE_ACCESS, ROLE_KEYS, OPERATIONAL_ROLES, hasRole } from '../../shared/role-permissions';
import { recordAudit } from '../services/audit';

const router = Router();

const VALID_ROLES: readonly string[] = ROLE_KEYS;
const STAFF_SELECT_FIELDS = 'id, name, email, role, (pin_hash IS NOT NULL) AS has_pin, is_active, created_at, updated_at';

function canModifyTargetStaff(requesterRole: string, targetRole: string): boolean {
  if (requesterRole === 'owner') return true;
  if (requesterRole === 'manager') return !hasRole(targetRole, ROLE_ACCESS.ownerManager);
  return false;
}

function isOperationalRole(role: string): boolean {
  return hasRole(role, OPERATIONAL_ROLES);
}

function hasNonEmptyPin(pin: unknown): boolean {
  return pin !== undefined && pin !== null && String(pin).length > 0;
}

function isValidPin(pin: unknown): boolean {
  return /^\d{4,6}$/.test(String(pin));
}

function normalizeStaffEmail(email: unknown): string {
  return String(email || '').trim().toLowerCase();
}

// ── List ──────────────────────────────────────────────────────────────────────

router.get('/', requireRole(...ROLE_ACCESS.ownerManager), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    let query = `SELECT ${STAFF_SELECT_FIELDS} FROM users WHERE 1=1`;
    const params: any[] = [];

    if (req.query.role) {
      if (typeof req.query.role !== 'string' || !VALID_ROLES.includes(req.query.role)) {
        return res.status(400).json({ error: `role must be one of: ${VALID_ROLES.join(', ')}` });
      }
      query += ' AND role = ?';
      params.push(req.query.role);
    }
    if (req.query.active === 'true') {
      query += ' AND is_active = 1';
    }
    if (req.query.active === 'false') {
      query += ' AND is_active = 0';
    }

    query += ' ORDER BY role, name';

    const staff = db.prepare(query).all(...params);
    res.json({ staff });
  } catch (error: any) {
    console.error("[API] Internal error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── Get one ───────────────────────────────────────────────────────────────────

router.get('/:id', requireRole(...ROLE_ACCESS.ownerManager), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const member = db.prepare(
      `SELECT ${STAFF_SELECT_FIELDS} FROM users WHERE id = ?`
    ).get(req.params.id) as any;

    if (!member) {
      return res.status(404).json({ error: 'Staff member not found' });
    }

    const performance = db.prepare(`
      SELECT COUNT(*) as orders_served, COALESCE(SUM(total), 0) as total_sales
      FROM orders
      WHERE user_id = ? AND date(created_at) = date('now')
    `).get(req.params.id);

    res.json({ staff: { ...member, performance } });
  } catch (error: any) {
    console.error("[API] Internal error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── Create ────────────────────────────────────────────────────────────────────

router.post('/', requireRole(...ROLE_ACCESS.ownerManager), authRateLimit(), (req: Request, res: Response) => {
  try {
    const { name, email, password, role, pin } = req.body;
    const normalizedEmail = normalizeStaffEmail(email);

    if (!name || !normalizedEmail || !password || !role) {
      return res.status(400).json({ error: 'name, email, password, and role are required' });
    }
    if (!isValidEmail(normalizedEmail)) {
      return res.status(400).json({ error: 'Enter a valid email address' });
    }
    if (!validatePassword(password)) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long and contain at least one uppercase letter, one lowercase letter, and one number.' });
    }

    if (!VALID_ROLES.includes(role)) {
      return res.status(400).json({ error: `role must be one of: ${VALID_ROLES.join(', ')}` });
    }

    const requesterRole = (req as any).user.role;
    if (requesterRole === 'manager' && !isOperationalRole(role)) {
      return res.status(403).json({ error: `Managers can only create operational staff accounts (${OPERATIONAL_ROLES.join(', ')})` });
    }

    if (isOperationalRole(role) && hasNonEmptyPin(pin) && getSettingValue('staff_pin_login_enabled') !== 'true') {
      return res.status(400).json({ error: 'PINs are only permitted for owner and manager roles' });
    }
    if (hasNonEmptyPin(pin) && !isValidPin(pin)) {
      return res.status(400).json({ error: 'PIN must be between 4 and 6 numeric digits' });
    }

    const db = getDatabase();

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
    if (existing) {
      return res.status(400).json({ error: 'Email already in use' });
    }

    const id = randomUUID();
    const hashedPassword = bcrypt.hashSync(password, 10);

    const hashedPin = hasNonEmptyPin(pin) ? bcrypt.hashSync(String(pin), 10) : null;

    db.prepare(`
      INSERT INTO users (id, name, email, password, role, pin_hash, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(id, name, normalizedEmail, hashedPassword, role, hashedPin, now(), now());

    recordAudit(db, {
      actor_user_id: (req as any).user?.userId || null,
      actor_role: (req as any).user?.role || null,
      action: 'staff_create',
      entity_type: 'staff',
      entity_id: id,
      before_json: null,
      after_json: { id, name, email: normalizedEmail, role },
      ip: req.ip || null,
      severity: 'info',
    });

    const member = db.prepare(
      `SELECT ${STAFF_SELECT_FIELDS} FROM users WHERE id = ?`
    ).get(id);

    res.status(201).json({ staff: member });
  } catch (error: any) {
    console.error("[API] Internal error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── Update ────────────────────────────────────────────────────────────────────

router.put('/:id', requireRole(...ROLE_ACCESS.ownerManager), authRateLimit(), (req: Request, res: Response) => {
  try {
    const { name, email, password, role, pin, is_active } = req.body;
    const emailProvided = email !== undefined;
    const normalizedEmail = emailProvided ? normalizeStaffEmail(email) : undefined;
    const db = getDatabase();

    if (is_active !== undefined) {
      return res.status(400).json({ error: 'Use /deactivate or /reactivate endpoints to change account status' });
    }

    const member = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id) as any;
    if (!member) {
      return res.status(404).json({ error: 'Staff member not found' });
    }

    const requesterRole = (req as any).user.role;
    if (!canModifyTargetStaff(requesterRole, member.role)) {
      return res.status(403).json({ error: 'Managers cannot modify owner or manager accounts' });
    }

    if (role !== undefined) {
      if (!VALID_ROLES.includes(role)) {
        return res.status(400).json({ error: `role must be one of: ${VALID_ROLES.join(', ')}` });
      }
      if (role !== member.role && requesterRole !== 'owner') {
        return res.status(403).json({ error: 'Only owners can change roles' });
      }
    }

    const targetRole = role ?? member.role;
    if (isOperationalRole(targetRole) && hasNonEmptyPin(pin) && getSettingValue('staff_pin_login_enabled') !== 'true') {
      return res.status(400).json({ error: 'PINs are only permitted for owner and manager roles' });
    }
    if (hasNonEmptyPin(pin) && !isValidPin(pin)) {
      return res.status(400).json({ error: 'PIN must be between 4 and 6 numeric digits' });
    }

    if (emailProvided && !normalizedEmail) {
      return res.status(400).json({ error: 'email is required' });
    }
    if (normalizedEmail && !isValidEmail(normalizedEmail)) {
      return res.status(400).json({ error: 'Enter a valid email address' });
    }
    if (normalizedEmail && normalizedEmail !== member.email) {
      const existing = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(normalizedEmail, req.params.id);
      if (existing) {
        return res.status(400).json({ error: 'Email already in use' });
      }
    }

    if (password && !validatePassword(password)) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long and contain at least one uppercase letter, one lowercase letter, and one number.' });
    }

    const passwordChanged = Boolean(password && (!member.password || !bcrypt.compareSync(password, member.password)));
    const hashedPassword = passwordChanged
      ? bcrypt.hashSync(password, 10)
      : member.password;

    const pinChanged = isOperationalRole(targetRole)
      ? Boolean(member.pin_hash)
      : pin !== undefined && (
          hasNonEmptyPin(pin)
            ? (!member.pin_hash || !bcrypt.compareSync(String(pin), member.pin_hash))
            : Boolean(member.pin_hash)
        );

    const hashedPin = isOperationalRole(targetRole)
      ? null
      : pin !== undefined
        ? (hasNonEmptyPin(pin) ? (pinChanged ? bcrypt.hashSync(String(pin), 10) : member.pin_hash) : null)
        : member.pin_hash;

    // Revoke outstanding sessions only when credentials actually change.
    const credentialsChanged = passwordChanged || pinChanged;
    const tokensValidAfter = credentialsChanged ? now() : member.tokens_valid_after;

    const demotesActiveOwner = member.role === 'owner' && member.is_active === 1 && targetRole !== 'owner';
    const result = db.prepare(`
      UPDATE users SET
        name       = COALESCE(?, name),
        email      = COALESCE(?, email),
        password   = ?,
        role       = COALESCE(?, role),
        pin_hash   = ?,
        tokens_valid_after = ?,
        updated_at = ?
      WHERE id = ?
        AND (
          ? = 0
          OR (SELECT COUNT(*) FROM users WHERE role = 'owner' AND is_active = 1) > 1
        )
    `).run(
      name || null, normalizedEmail || null, hashedPassword,
      role || null, hashedPin, tokensValidAfter,
      now(), req.params.id, demotesActiveOwner ? 1 : 0,
    );
    if (result.changes === 0) {
      return res.status(400).json({ error: 'Cannot change the role of the last active owner. Create or promote another active owner first.' });
    }
    invalidateUserAuthCache(req.params.id as string);

    if (role !== undefined && role !== member.role) {
      recordAudit(db, {
        actor_user_id: (req as any).user?.userId || null,
        actor_role: (req as any).user?.role || null,
        action: 'staff_role_change',
        entity_type: 'staff',
        entity_id: String(req.params.id),
        before_json: { role: member.role },
        after_json: { role: targetRole },
        ip: req.ip || null,
        severity: 'warning',
      });
    }

    if (pinChanged) {
      recordAudit(db, {
        actor_user_id: (req as any).user?.userId || null,
        actor_role: (req as any).user?.role || null,
        action: 'staff_pin_reset',
        entity_type: 'staff',
        entity_id: String(req.params.id),
        before_json: null,
        after_json: { pin_reset: true },
        ip: req.ip || null,
        severity: 'warning',
      });
    }

    const updated = db.prepare(
      `SELECT ${STAFF_SELECT_FIELDS} FROM users WHERE id = ?`
    ).get(req.params.id);

    res.json({ staff: updated });
  } catch (error: any) {
    console.error("[API] Internal error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// Staff are deactivated rather than hard-deleted to preserve order and print log references.
router.post('/:id/deactivate', requireRole(...ROLE_ACCESS.ownerManager), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const member = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id) as any;
    if (!member) return res.status(404).json({ error: 'Staff member not found' });
    if (member.is_active === 0) return res.status(400).json({ error: 'Already deactivated' });

    if (!canModifyTargetStaff((req as any).user.role, member.role)) {
      return res.status(403).json({ error: 'Managers cannot deactivate or reactivate owner or manager accounts' });
    }

    const changedAt = now();
    const result = db.prepare(`
      UPDATE users SET is_active = 0, tokens_valid_after = ?, updated_at = ?
      WHERE id = ? AND is_active = 1
        AND (role != 'owner' OR (SELECT COUNT(*) FROM users WHERE role = 'owner' AND is_active = 1) > 1)
    `).run(changedAt, changedAt, req.params.id);
    if (result.changes === 0) {
      return res.status(400).json({ error: 'Cannot deactivate the last owner account' });
    }
    invalidateUserAuthCache(req.params.id as string);

    recordAudit(db, {
      actor_user_id: (req as any).user?.userId || null,
      actor_role: (req as any).user?.role || null,
      action: 'staff_deactivate',
      entity_type: 'staff',
      entity_id: String(req.params.id),
      before_json: { is_active: 1, role: member.role },
      after_json: { is_active: 0 },
      ip: req.ip || null,
      severity: 'warning',
    });

    const updated = db.prepare(
      `SELECT ${STAFF_SELECT_FIELDS} FROM users WHERE id = ?`
    ).get(req.params.id);
    res.json({ staff: updated });
  } catch (error: any) {
    console.error("[API] Internal error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post('/:id/reactivate', requireRole(...ROLE_ACCESS.ownerManager), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const member = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id) as any;
    if (!member) return res.status(404).json({ error: 'Staff member not found' });
    if (member.is_active === 1) return res.status(400).json({ error: 'Already active' });

    if (!canModifyTargetStaff((req as any).user.role, member.role)) {
      return res.status(403).json({ error: 'Managers cannot deactivate or reactivate owner or manager accounts' });
    }

    db.prepare('UPDATE users SET is_active = 1, updated_at = ? WHERE id = ?').run(now(), req.params.id);
    invalidateUserAuthCache(req.params.id as string);

    recordAudit(db, {
      actor_user_id: (req as any).user?.userId || null,
      actor_role: (req as any).user?.role || null,
      action: 'staff_create',
      entity_type: 'staff',
      entity_id: String(req.params.id),
      before_json: { is_active: 0 },
      after_json: { is_active: 1, role: member.role },
      ip: req.ip || null,
      severity: 'warning',
    });

    const updated = db.prepare(
      `SELECT ${STAFF_SELECT_FIELDS} FROM users WHERE id = ?`
    ).get(req.params.id);
    res.json({ staff: updated });
  } catch (error: any) {
    console.error("[API] Internal error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── Timeclock (Clock-In / Break / Clock-Out) ──────────────────────────────────

router.get('/time-entries', requireRole(...ROLE_ACCESS.allStaff), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const userId = (req as any).user?.userId;
    const role = (req as any).user?.role;
    const isManager = role === 'owner' || role === 'manager';
    const targetUserId = isManager && typeof req.query.user_id === 'string' ? req.query.user_id : (!isManager ? userId : null);

    const rows = targetUserId
      ? db.prepare(`
          SELECT te.*, u.name as staff_name, u.role as staff_role
          FROM staff_time_entries te
          JOIN users u ON te.user_id = u.id
          WHERE te.user_id = ?
          ORDER BY te.clock_in_at DESC LIMIT 100
        `).all(targetUserId)
      : db.prepare(`
          SELECT te.*, u.name as staff_name, u.role as staff_role
          FROM staff_time_entries te
          JOIN users u ON te.user_id = u.id
          ORDER BY te.clock_in_at DESC LIMIT 200
        `).all();
    res.json({ time_entries: rows });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

router.post('/clock-in', requireRole(...ROLE_ACCESS.allStaff), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const userId = (req as any).user?.userId;
    const active = db.prepare("SELECT id FROM staff_time_entries WHERE user_id = ? AND status IN ('clocked_in', 'on_break')").get(userId);
    if (active) return res.status(409).json({ error: 'Already clocked in' });
    const id = `te_${randomUUID()}`;
    const ts = now();
    db.prepare(`
      INSERT INTO staff_time_entries (id, user_id, branch_id, clock_in_at, status, notes, created_at)
      VALUES (?, ?, ?, ?, 'clocked_in', ?, ?)
    `).run(id, userId, req.body?.branch_id || null, ts, req.body?.notes || null, ts);
    res.status(201).json({ time_entry: db.prepare('SELECT * FROM staff_time_entries WHERE id = ?').get(id) });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

router.post('/break-start', requireRole(...ROLE_ACCESS.allStaff), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const userId = (req as any).user?.userId;
    const entry = db.prepare("SELECT * FROM staff_time_entries WHERE user_id = ? AND status = 'clocked_in'").get(userId) as any;
    if (!entry) return res.status(409).json({ error: 'Not currently clocked in' });
    db.prepare("UPDATE staff_time_entries SET status = 'on_break', break_start_at = ? WHERE id = ?").run(now(), entry.id);
    res.json({ time_entry: db.prepare('SELECT * FROM staff_time_entries WHERE id = ?').get(entry.id) });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

router.post('/break-end', requireRole(...ROLE_ACCESS.allStaff), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const userId = (req as any).user?.userId;
    const entry = db.prepare("SELECT * FROM staff_time_entries WHERE user_id = ? AND status = 'on_break'").get(userId) as any;
    if (!entry) return res.status(409).json({ error: 'Not currently on break' });
    const breakMins = entry.break_start_at
      ? Math.max(0, Math.round((Date.now() - new Date(entry.break_start_at).getTime()) / 60000))
      : 0;
    db.prepare("UPDATE staff_time_entries SET status = 'clocked_in', break_start_at = NULL, break_minutes = COALESCE(break_minutes, 0) + ? WHERE id = ?")
      .run(breakMins, entry.id);
    res.json({ time_entry: db.prepare('SELECT * FROM staff_time_entries WHERE id = ?').get(entry.id) });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

router.post('/clock-out', requireRole(...ROLE_ACCESS.allStaff), (req: Request, res: Response) => {
  try {
    const db = getDatabase();
    const userId = (req as any).user?.userId;
    const entry = db.prepare("SELECT * FROM staff_time_entries WHERE user_id = ? AND status IN ('clocked_in', 'on_break')").get(userId) as any;
    if (!entry) return res.status(409).json({ error: 'No active clock-in session found' });
    const ts = now();
    let extraBreak = 0;
    if (entry.status === 'on_break' && entry.break_start_at) {
      extraBreak = Math.max(0, Math.round((Date.now() - new Date(entry.break_start_at).getTime()) / 60000));
    }
    db.prepare("UPDATE staff_time_entries SET status = 'clocked_out', clock_out_at = ?, break_start_at = NULL, break_minutes = COALESCE(break_minutes, 0) + ? WHERE id = ?")
      .run(ts, extraBreak, entry.id);
    res.json({ time_entry: db.prepare('SELECT * FROM staff_time_entries WHERE id = ?').get(entry.id) });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

export const staffRoutes = router;
