'use client';

import { useMemo, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ArrowRight, Building2, Loader2, Search, Zap } from 'lucide-react';

export interface QuickLoginUser {
  id: string;
  name: string;
  email: string;
  role: string;
  branch_id: string | null;
  branch_name: string | null;
  category_ids: string[];
}

interface QuickLoginPanelProps {
  users: QuickLoginUser[];
  loadingUserId: string | null;
  disabled: boolean;
  onQuickLogin: (userId: string) => void;
}

const ROLE_ORDER = ['owner', 'manager', 'cashier', 'server', 'chef'] as const;

const ROLE_LABELS: Record<string, string> = {
  owner: 'Owner',
  manager: 'Manager',
  cashier: 'Cashier',
  server: 'Server',
  chef: 'Chef',
};

const ROLE_BADGE_CLASSES: Record<string, string> = {
  owner: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  manager: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30',
  cashier: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  server: 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30',
  chef: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30',
};

function formatRoleLabel(role: string): string {
  return ROLE_LABELS[role] ?? (role ? role.charAt(0).toUpperCase() + role.slice(1) : 'Staff');
}

export default function QuickLoginPanel({
  users,
  loadingUserId,
  disabled,
  onQuickLogin,
}: QuickLoginPanelProps) {
  const [search, setSearch] = useState('');
  const [selectedRole, setSelectedRole] = useState<string>('all');
  const [selectedBranch, setSelectedBranch] = useState<string>('all');

  const branches = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of users) {
      const key = u.branch_id || '__general__';
      const label = u.branch_name || 'General';
      if (!map.has(key)) map.set(key, label);
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [users]);

  const roleCounts = useMemo(() => {
    const counts: Record<string, number> = { all: users.length };
    for (const u of users) {
      counts[u.role] = (counts[u.role] || 0) + 1;
    }
    return counts;
  }, [users]);

  const availableRoles = useMemo(() => {
    const extras = Array.from(new Set(users.map((u) => u.role))).filter(
      (r) => !(ROLE_ORDER as readonly string[]).includes(r),
    );
    return [...ROLE_ORDER.filter((r) => (roleCounts[r] || 0) > 0), ...extras];
  }, [users, roleCounts]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (selectedRole !== 'all' && u.role !== selectedRole) return false;
      const branchKey = u.branch_id || '__general__';
      if (selectedBranch !== 'all' && branchKey !== selectedBranch) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q) ||
        (u.branch_name || '').toLowerCase().includes(q)
      );
    });
  }, [users, search, selectedRole, selectedBranch]);

  const groupedByBranch = useMemo(() => {
    const groups = new Map<string, { id: string; name: string; users: QuickLoginUser[] }>();
    for (const u of filteredUsers) {
      const key = u.branch_id || '__general__';
      const name = u.branch_name || 'General';
      const existing = groups.get(key);
      if (existing) {
        existing.users.push(u);
      } else {
        groups.set(key, { id: key, name, users: [u] });
      }
    }
    return Array.from(groups.values());
  }, [filteredUsers]);

  return (
    <Card className="shadow-sm border-border/80 flex flex-col">
      <CardContent className="pt-5 pb-5 flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex size-7 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Zap className="size-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-foreground leading-tight">Instant Login</h2>
              <p className="text-xs text-muted-foreground">One-click sign-in for local dev accounts</p>
            </div>
          </div>
          <Badge variant="secondary" className="text-[11px] font-medium">
            {filteredUsers.length} / {users.length}
          </Badge>
        </div>

        <div className="relative">
          <Search className="size-3.5 text-muted-foreground absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search user, email, role, or branch..."
            className="ps-8 h-8 text-xs"
          />
        </div>

        {branches.length > 1 && (
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter by branch">
            <button
              type="button"
              onClick={() => setSelectedBranch('all')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors border ${
                selectedBranch === 'all'
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-muted/40 text-muted-foreground border-border hover:bg-accent hover:text-foreground'
              }`}
            >
              All Branches
            </button>
            {branches.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => setSelectedBranch(b.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors border ${
                  selectedBranch === b.id
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-muted/40 text-muted-foreground border-border hover:bg-accent hover:text-foreground'
                }`}
              >
                {b.name}
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter by role">
          <button
            type="button"
            onClick={() => setSelectedRole('all')}
            className={`px-2 py-0.5 rounded-full text-[11px] font-medium transition-colors border ${
              selectedRole === 'all'
                ? 'bg-foreground text-background border-foreground'
                : 'bg-background text-muted-foreground border-border hover:bg-accent hover:text-foreground'
            }`}
          >
            All ({roleCounts.all || 0})
          </button>
          {availableRoles.map((role) => (
            <button
              key={role}
              type="button"
              onClick={() => setSelectedRole(role)}
              className={`px-2 py-0.5 rounded-full text-[11px] font-medium transition-colors border ${
                selectedRole === role
                  ? 'bg-foreground text-background border-foreground'
                  : 'bg-background text-muted-foreground border-border hover:bg-accent hover:text-foreground'
              }`}
            >
              {formatRoleLabel(role)} ({roleCounts[role] || 0})
            </button>
          ))}
        </div>

        <div className="max-h-[360px] overflow-y-auto pe-1 space-y-3">
          {groupedByBranch.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-6">
              No matching users found.
            </p>
          ) : (
            groupedByBranch.map((group) => (
              <div key={group.id} className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground px-1">
                  <Building2 className="size-3 shrink-0" />
                  <span className="truncate">{group.name}</span>
                  <span className="text-muted-foreground/70">({group.users.length})</span>
                </div>
                <div className="grid grid-cols-1 gap-1.5">
                  {group.users.map((u) => {
                    const isSigningIn = loadingUserId === u.id;
                    const badgeClass =
                      ROLE_BADGE_CLASSES[u.role] ||
                      'bg-secondary text-secondary-foreground border-border';
                    return (
                      <button
                        key={u.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => onQuickLogin(u.id)}
                        className="w-full text-start px-3 py-2 rounded-lg border border-border/80 bg-card hover:border-primary/60 hover:bg-accent/50 transition-colors flex items-center justify-between gap-2 group disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-foreground truncate">
                              {u.name}
                            </span>
                            <span
                              className={`inline-flex items-center px-1.5 py-0.2 rounded border text-[10px] font-semibold shrink-0 ${badgeClass}`}
                            >
                              {formatRoleLabel(u.role)}
                            </span>
                          </div>
                          <div className="text-[11px] text-muted-foreground truncate mt-0.5" dir="ltr">
                            {u.email}
                          </div>
                        </div>
                        <span className="text-muted-foreground group-hover:text-primary shrink-0">
                          {isSigningIn ? (
                            <Loader2 className="size-4 animate-spin text-primary" />
                          ) : (
                            <ArrowRight className="size-4" />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </CardContent>
    </Card>
  );
}
