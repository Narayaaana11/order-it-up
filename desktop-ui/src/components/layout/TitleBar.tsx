'use client';

import { Store, UserCircle } from 'lucide-react';
import { useEffect, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';
import { useAuthStore } from '@/store/auth';
import { useBranchStore } from '@/store/branch';
import { isCloudApiActive } from '@/lib/api';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Ltr } from './Ltr';
import SyncIndicator from './SyncIndicator';
import UpdateBadge from './UpdateBadge';

const subscribeToElectronCapability = () => () => {};
const getElectronCapability = () => typeof window !== 'undefined' && Boolean(window.electronAPI?.getStatus);
const getServerElectronCapability = () => false;

export default function TitleBar() {
  const { currentTenant, user, authMode } = useAuthStore();
  const { branches, selectedBranchId, resolved: branchResolved, canSelectAll, loadBranches, setSelectedBranchId } = useBranchStore();
  const tCommon = useTranslations('common');
  const tNav = useTranslations('nav');
  const tStaff = useTranslations('staff');
  const isElectron = useSyncExternalStore(
    subscribeToElectronCapability,
    getElectronCapability,
    getServerElectronCapability,
  );

  useEffect(() => {
    if (!isCloudApiActive() && authMode !== 'cloud') return;
    if (!currentTenant?.id || user?.role === 'platform_admin') return;
    void loadBranches(
      String(currentTenant.id),
      currentTenant.role || user?.role,
      (user as { assigned_branch_id?: string | null } | null)?.assigned_branch_id,
    );
  }, [authMode, currentTenant?.id, currentTenant?.role, user, loadBranches]);

  useEffect(() => {
    document.documentElement.dataset.oiuDesktopTitlebar = 'true';
    document.documentElement.dataset.floDesktopTitlebar = 'true';
    if (isElectron && window.electronAPI?.platform) {
      document.documentElement.dataset.oiuPlatform = window.electronAPI.platform;
      document.documentElement.dataset.floPlatform = window.electronAPI.platform;
    } else {
      delete document.documentElement.dataset.oiuPlatform;
      delete document.documentElement.dataset.floPlatform;
    }
    return () => {
      delete document.documentElement.dataset.oiuDesktopTitlebar;
      delete document.documentElement.dataset.floDesktopTitlebar;
      delete document.documentElement.dataset.oiuPlatform;
      delete document.documentElement.dataset.floPlatform;
    };
  }, [isElectron]);

  useEffect(() => {
    const handleFocus = () => {
      document.documentElement.dataset.oiuWindowFocused = 'true';
      document.documentElement.dataset.floWindowFocused = 'true';
    };
    const handleBlur = () => {
      document.documentElement.dataset.oiuWindowFocused = 'false';
      document.documentElement.dataset.floWindowFocused = 'false';
    };
    const focused = typeof document !== 'undefined' && document.hasFocus() ? 'true' : 'false';
    document.documentElement.dataset.oiuWindowFocused = focused;
    document.documentElement.dataset.floWindowFocused = focused;
    window.addEventListener('focus', handleFocus);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('blur', handleBlur);
      delete document.documentElement.dataset.oiuWindowFocused;
      delete document.documentElement.dataset.floWindowFocused;
    };
  }, []);

  const businessName = currentTenant?.business_name || tCommon('brandName');
  const staffName = user?.name || user?.email || tNav('user');
  const staffIsEmail = !user?.name && Boolean(user?.email);

  const roleKey = currentTenant?.role;
  const roleLabel = roleKey
    ? (roleKey === 'owner'
      ? tStaff('roleOwner')
      : roleKey === 'manager'
      ? tStaff('roleManager')
      : roleKey === 'cashier'
      ? tStaff('roleCashier')
      : roleKey === 'server'
      ? tStaff('roleServer')
      : roleKey === 'chef'
      ? tStaff('roleChef')
      : roleKey.charAt(0).toUpperCase() + roleKey.slice(1))
    : null;

  const activeBranchLabel = selectedBranchId === 'all'
    ? `All Outlets (${branches.length})`
    : (branches.find((b) => b.id === selectedBranchId)?.name || '');

  return (
    <header
      data-testid="desktop-title-bar"
      className="oiu-title-bar flo-title-bar shrink-0 flex z-50 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60"
      aria-label={businessName}
    >
      <div className="oiu-title-bar__safe-area flo-title-bar__safe-area pointer-events-none flex w-full items-center justify-between">
        {/* Leading edge: Sidebar toggle button (placed after traffic lights on macOS, top-left on Windows/Linux) */}
        <div className="oiu-title-bar__interactive flo-title-bar__interactive pointer-events-auto flex items-center translate-y-[1.5px]">
          <SidebarTrigger
            aria-label={tNav('toggleSidebar')}
            className="touch-target size-8 md:size-7 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent/60 transition-colors flex"
          />
        </div>

        {/* Trailing edge: Global Outlet Selector, Sync Indicator & Update badge */}
        <div className="oiu-title-bar__interactive flo-title-bar__interactive pointer-events-auto ms-auto flex items-center gap-2">
          {branchResolved && branches.length > 0 && (
            branches.length > 1 ? (
              <div className="flex items-center gap-1.5 rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 text-xs">
                <Store className="size-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                <select
                  aria-label="Active Outlet"
                  data-testid="global-branch-selector"
                  value={selectedBranchId}
                  onChange={(e) => setSelectedBranchId(e.target.value)}
                  className="bg-transparent text-xs font-medium text-foreground focus:outline-none max-w-[11rem] sm:max-w-[15rem] truncate cursor-pointer"
                >
                  {canSelectAll && <option value="all">All Outlets ({branches.length})</option>}
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>
            ) : (
              <span
                data-testid="global-branch-badge"
                className="hidden sm:inline-flex items-center gap-1 rounded-md border border-border/60 bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-muted-foreground max-w-[12rem] truncate"
                title={activeBranchLabel}
              >
                <Store className="size-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{activeBranchLabel}</span>
              </span>
            )
          )}
          <SyncIndicator />
          <UpdateBadge />
        </div>
      </div>

      {/* Centered business name and user identity */}
      <div className="pointer-events-none absolute inset-0 m-auto flex h-fit w-fit flex-col items-center justify-center leading-tight text-center max-w-[calc(100vw-11rem)] md:max-w-[min(60vw,32rem)] select-none">
        <span className="truncate text-xs font-semibold text-foreground max-w-full" title={businessName}>
          {businessName}
        </span>
        <span
          className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground max-w-full"
          title={`${staffName}${roleLabel ? ` (${roleLabel})` : ''}`}
        >
          <UserCircle aria-hidden="true" className="size-3 shrink-0" />
          <span className="truncate">
            {staffIsEmail ? <Ltr>{staffName}</Ltr> : staffName}
            {roleLabel ? ` (${roleLabel})` : ''}
          </span>
        </span>
      </div>
    </header>
  );
}
