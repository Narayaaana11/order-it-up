'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  ShoppingCart,
  ClipboardList,
  Grid3X3,
  Settings,
  ChefHat,
  Menu,
} from 'lucide-react';
import { useTranslations } from 'use-intl';
import { useAuthStore } from '@/store/auth';
import { usePosSettingsStore } from '@/store/pos-settings';
import { useSidebar } from '@/components/ui/sidebar';
import { ROLE_ACCESS, hasRole, type Role } from '@shared/role-permissions';
import { cn } from '@/lib/utils';
import { isElectronEnvironment } from '@/lib/api';
import { shouldHideInCloud } from '@/lib/cloud-surface';
import { useIsClient } from '@/hooks/useIsClient';

type NavLabelKey = 'pos' | 'orders' | 'tables' | 'kds' | 'dashboard' | 'settings';

interface NavItem {
  href: string;
  labelKey: NavLabelKey;
  icon: typeof ShoppingCart;
  roles: readonly Role[];
  businessTypes: string[] | null;
}

const ALL_NAV_ITEMS: readonly NavItem[] = [
  { href: '/pos', labelKey: 'pos', icon: ShoppingCart, roles: ROLE_ACCESS.ownerManagerCashier, businessTypes: null },
  { href: '/orders', labelKey: 'orders', icon: ClipboardList, roles: ROLE_ACCESS.sales, businessTypes: null },
  { href: '/tables', labelKey: 'tables', icon: Grid3X3, roles: ROLE_ACCESS.sales, businessTypes: ['restaurant'] },
  { href: '/kds', labelKey: 'kds', icon: ChefHat, roles: ROLE_ACCESS.kitchen, businessTypes: ['restaurant'] },
  { href: '/dashboard', labelKey: 'dashboard', icon: LayoutDashboard, roles: ROLE_ACCESS.owner, businessTypes: null },
  { href: '/settings', labelKey: 'settings', icon: Settings, roles: ROLE_ACCESS.ownerManager, businessTypes: null },
];

export default function BottomNav() {
  const pathname = usePathname();
  const { currentTenant } = useAuthStore();
  const { tablesRequired } = usePosSettingsStore();
  const { openMobile, toggleSidebar } = useSidebar();
  const t = useTranslations('nav');
  const isClient = useIsClient();

  const isElectron = isClient ? isElectronEnvironment() : false;
  const role = currentTenant?.role || 'cashier';
  const businessType = currentTenant?.business_type || 'restaurant';

  const navItems = ALL_NAV_ITEMS.filter((item) => {
    if (shouldHideInCloud(item.href, isElectron)) return false;
    if (item.href === '/tables' && !tablesRequired) return false;
    return hasRole(role, item.roles)
      && (item.businessTypes === null || item.businessTypes.includes(businessType));
  }).slice(0, 4);

  return (
    <nav
      aria-label="Mobile navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-50 flex min-h-16 items-center justify-around border-t border-border bg-card/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] px-1 shadow-[0_-1px_12px_rgba(0,0,0,0.08)]"
    >
      {navItems.map((item) => {
        const [hrefPath, hrefQuery] = item.href.split('?');
        const isActive = !hrefQuery && (pathname === hrefPath || pathname?.startsWith(hrefPath + '/'));

        return (
          <Link
            key={item.href}
            href={item.href}
            prefetch={false}
            aria-current={isActive ? 'page' : undefined}
            className="flex flex-col items-center justify-center flex-1 min-w-0 min-h-12 py-1 px-0.5 gap-1 transition-all touch-manipulation"
          >
            <div className={cn(
              "flex items-center justify-center w-10 h-7 rounded-xl transition-all",
              isActive ? "bg-brand/15 scale-105" : "scale-100"
            )}>
              <item.icon
                className={cn(
                  "transition-all",
                  isActive ? "size-5 text-brand" : "size-5 text-muted-foreground"
                )}
                strokeWidth={isActive ? 2.5 : 1.8}
              />
            </div>
            <span className={cn(
              "text-[10px] leading-none font-medium transition-colors max-w-full truncate",
              isActive ? "text-brand font-bold" : "text-muted-foreground"
            )}>
              {t(item.labelKey)}
            </span>
          </Link>
        );
      })}
      <button
        type="button"
        onClick={toggleSidebar}
        aria-label={t('toggleSidebar')}
        aria-expanded={openMobile}
        data-testid="mobile-nav-more"
        className="flex flex-col items-center justify-center flex-1 min-w-0 min-h-12 py-1 px-0.5 gap-1 transition-all touch-manipulation"
      >
        <div className={cn(
          "flex items-center justify-center w-10 h-7 rounded-xl transition-all",
          openMobile ? "bg-brand/15 scale-105" : "scale-100"
        )}>
          <Menu
            className={cn(
              "transition-all",
              openMobile ? "size-5 text-brand" : "size-5 text-muted-foreground"
            )}
            strokeWidth={openMobile ? 2.5 : 1.8}
          />
        </div>
        <span className={cn(
          "text-[10px] leading-none font-medium transition-colors max-w-full truncate",
          openMobile ? "text-brand font-bold" : "text-muted-foreground"
        )}>
          Menu
        </span>
      </button>
    </nav>
  );
}
