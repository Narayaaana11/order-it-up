'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { getLandingUrl } from '@/lib/urls';
import {
  LayoutDashboard,
  ShoppingCart,
  ClipboardList,
  Package,
  Grid3X3,
  Users,
  UserCog,
  Settings,
  LogOut,
  ChefHat,
  UserCircle,
  MessageCircle,
  LifeBuoy,
  ChevronUp,
  Sun,
  Moon,
  Monitor,
  BarChart3,
  Boxes,
  Receipt,
  CalendarDays,
  Bike,
  Sparkles,
  Globe,
  type LucideIcon,
} from 'lucide-react';
import { useTranslations, type AppConfig } from 'use-intl';
import { useAuthStore } from '@/store/auth';
import { usePosSettingsStore } from '@/store/pos-settings';
import { useSubscriptionStore } from '@/store/subscription';
import { type FeatureKey } from '@shared/feature-catalog';
import { getLandingPage } from '@/components/layout/AuthGuard';
import { shouldHideInCloud } from '@/lib/cloud-surface';
import api, { isCapacitorEnvironment, isCloudApiActive, isElectronEnvironment } from '@/lib/api';
import { fetchAppBootstrap, invalidateAppBootstrapCache } from '@/store/app-bootstrap';
import { useIsClient } from '@/hooks/useIsClient';
import { useConfirm } from '@/hooks/use-confirm';
import { useThemeModeToggle } from '@/hooks/useThemeModeToggle';
import { ROLE_ACCESS, hasRole, type Role } from '@shared/role-permissions';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar';

// Leaf keys of the `nav` message namespace (use-intl resolves leaf keys
// within the namespace scope, so no dotted keys).
type NavKey = keyof AppConfig['Messages']['nav'];

interface NavItem {
  href: string;
  labelKey: NavKey;
  icon: LucideIcon;
  roles: readonly Role[];
  businessTypes: string[] | null;
  requiredFeature?: FeatureKey;
  hideOnStarter?: boolean;
}

// null = show for all business types
const ALL_NAV_ITEMS: NavItem[] = [
  { href: '/pos', labelKey: 'pos', icon: ShoppingCart, roles: ROLE_ACCESS.ownerManagerCashier, businessTypes: null },
  { href: '/dashboard', labelKey: 'dashboard', icon: LayoutDashboard, roles: ROLE_ACCESS.owner, businessTypes: null },
  { href: '/ai-insights', labelKey: 'aiInsights', icon: Sparkles, roles: ROLE_ACCESS.ownerManager, businessTypes: null, requiredFeature: 'aiCopilot' },
  { href: '/orders', labelKey: 'orders', icon: ClipboardList, roles: ROLE_ACCESS.ownerManagerCashier, businessTypes: null },
  { href: '/online-orders', labelKey: 'onlineOrders', icon: Bike, roles: ROLE_ACCESS.ownerManagerCashier, businessTypes: null, requiredFeature: 'onlineAggregators' },
  { href: '/reports', labelKey: 'reports', icon: BarChart3, roles: ROLE_ACCESS.ownerManager, businessTypes: null, requiredFeature: 'advancedReports' },
  { href: '/reservations', labelKey: 'reservations', icon: CalendarDays, roles: ROLE_ACCESS.ownerManagerCashier, businessTypes: ['restaurant'], requiredFeature: 'tablesReservations' },
  { href: '/inventory', labelKey: 'inventory', icon: Boxes, roles: ROLE_ACCESS.ownerManager, businessTypes: null, requiredFeature: 'inventoryTracking' },
  { href: '/expenses', labelKey: 'expenses', icon: Receipt, roles: ROLE_ACCESS.ownerManager, businessTypes: null, requiredFeature: 'advancedReports' },
  { href: '/whatsapp', labelKey: 'whatsapp', icon: MessageCircle, roles: ROLE_ACCESS.ownerManagerCashier, businessTypes: null, requiredFeature: 'whatsappReceipts' },
  { href: '/products', labelKey: 'products', icon: Package, roles: ROLE_ACCESS.ownerManager, businessTypes: null },
  { href: '/tables', labelKey: 'tables', icon: Grid3X3, roles: ROLE_ACCESS.ownerManager, businessTypes: ['restaurant'], requiredFeature: 'tablesReservations' },
  { href: '/settings?tab=kds', labelKey: 'kds', icon: ChefHat, roles: ROLE_ACCESS.ownerManager, businessTypes: ['restaurant'], requiredFeature: 'kdsStations' },
  { href: '/customers', labelKey: 'customers', icon: Users, roles: ROLE_ACCESS.ownerManager, businessTypes: null, hideOnStarter: true },
  { href: '/staff', labelKey: 'staff', icon: UserCog, roles: ROLE_ACCESS.ownerManager, businessTypes: null, hideOnStarter: true },
  { href: '/settings', labelKey: 'settings', icon: Settings, roles: ROLE_ACCESS.ownerManager, businessTypes: null },
];

export default function AppSidebar() {
  const pathname = usePathname();
  const { user, currentTenant, logout, updateCurrentTenant } = useAuthStore();
  const { tablesRequired, kdsEnabled, whatsappEnabled, setTablesRequired, setKdsEnabled, setWhatsappEnabled } = usePosSettingsStore();
  const { subscription, loaded: subscriptionLoaded, fetchSubscription, hydrateFromBootstrap, hasFeature } = useSubscriptionStore();
  const { isMobile, setOpenMobile } = useSidebar();
  const t = useTranslations('nav');
  const tCommon = useTranslations('common');
  const { confirm, ConfirmDialog } = useConfirm();
  const isClient = useIsClient();
  const isElectron = isClient ? isElectronEnvironment() : false;
  const [emailNeedsAttention, setEmailNeedsAttention] = useState(false);
  const closeMobile = () => { if (isMobile) setOpenMobile(false); };
  const tSettings = useTranslations('settings');
  const { mode: themeMode, cycle: cycleThemeMode } = useThemeModeToggle();
  const themeModeIcon = themeMode === 'light' ? Sun : themeMode === 'dark' ? Moon : Monitor;
  const themeModeLabel = themeMode === 'light'
    ? tSettings('themeLight')
    : themeMode === 'dark'
      ? tSettings('themeDark')
      : tSettings('themeSystem');
  const ThemeModeIcon = themeModeIcon;

  const role = currentTenant?.role || 'cashier';
  const businessType = currentTenant?.business_type || 'restaurant';
  const navItems = ALL_NAV_ITEMS.filter((item) => {
    if (shouldHideInCloud(item.href, isElectron)) return false;
    // Basic (starter) plan keeps only core counter workflows; hide Customers and Staff.
    if (item.hideOnStarter && (!subscriptionLoaded || subscription?.plan === 'starter')) return false;
    // Modular subscription feature gating → keep disabled features hidden.
    // Plan-included features (including KDS and WhatsApp) remain visible even before setup.
    if (item.requiredFeature && !hasFeature(item.requiredFeature)) return false;
    return hasRole(role, item.roles)
      && (item.businessTypes === null || item.businessTypes.includes(businessType));
  });
  const homeHref = getLandingPage();

  const currentTenantId = currentTenant?.id ? String(currentTenant.id) : '';
  const currentBusinessName = currentTenant?.business_name;

  useEffect(() => {
    if (!currentTenantId) return;
    if (isCloudApiActive()) {
      void fetchAppBootstrap(currentTenantId).then((boot) => {
        if (!boot) {
          void fetchSubscription();
          return;
        }
        if (boot.subscription) {
          hydrateFromBootstrap(boot.subscription);
        }
        void fetchSubscription();
        if (boot.business) {
          setTablesRequired(typeof boot.business.tables_required === 'boolean' ? boot.business.tables_required : false);
          const resolvedName = boot.business.business_name || boot.business.name;
          if (resolvedName && resolvedName !== currentBusinessName) {
            updateCurrentTenant({ business_name: resolvedName, name: resolvedName });
          }
        }
        if (typeof boot.kds_enabled === 'boolean') {
          setKdsEnabled(boot.kds_enabled);
        }
        if (typeof boot.whatsapp_enabled === 'boolean') {
          setWhatsappEnabled(boot.whatsapp_enabled);
        }
        if (hasRole(role, ROLE_ACCESS.owner) && (boot.cloud_account || boot.cloud)) {
          const deletionStatus = boot.cloud_account?.deletion_request?.status || boot.cloud?.cloud_deletion_status;
          setEmailNeedsAttention(
            (boot.cloud_account?.cloud_account_available !== false && Boolean(boot.cloud_account?.email) && !boot.cloud_account?.verified)
            || ['pending', 'processing', 'failed'].includes(deletionStatus)
          );
        }
      });
      return;
    }
    void fetchSubscription();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTenantId]);

  useEffect(() => {
    if (!currentTenantId || isCloudApiActive()) return;
    api.get('/settings/business')
      .then((res) => {
        setTablesRequired(typeof res.data.tables_required === 'boolean' ? res.data.tables_required : false);
        const resolvedName = res.data?.business_name || res.data?.name;
        if (resolvedName && resolvedName !== currentBusinessName) {
          updateCurrentTenant({ business_name: resolvedName, name: resolvedName });
        }
      })
      .catch(() => { });
    api.get('/settings/kds_enabled')
      .then((res) => setKdsEnabled(res.data.setting?.value !== 'false'))
      .catch(() => { });
    // Sync WhatsApp status from backend so sidebar only shows the entry
    // when integration is enabled on this tenant.
    api.get('/whatsapp/status')
      .then((res) => setWhatsappEnabled(!!res.data?.enabled))
      .catch(() => { });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTenantId, setTablesRequired, setKdsEnabled, setWhatsappEnabled]);

  useEffect(() => {
    if (!hasRole(role, ROLE_ACCESS.owner)) return;
    let active = true;
    const refreshCloudAttention = async (force = false) => {
      try {
        if (isCloudApiActive()) {
          if (force) invalidateAppBootstrapCache();
          if (!currentTenantId) return;
          const boot = await fetchAppBootstrap(currentTenantId, force);
          if (!active || !boot) return;
          const deletionStatus = boot.cloud_account?.deletion_request?.status || boot.cloud?.cloud_deletion_status;
          setEmailNeedsAttention(
            (boot.cloud_account?.cloud_account_available !== false && Boolean(boot.cloud_account?.email) && !boot.cloud_account?.verified)
            || ['pending', 'processing', 'failed'].includes(deletionStatus)
          );
          return;
        }
        const [accountResponse, cloudResponse] = await Promise.all([
          api.get('/settings/cloud/account'),
          api.get('/settings/cloud'),
        ]);
        if (!active) return;
        const deletionStatus = accountResponse.data?.deletion_request?.status || cloudResponse.data?.cloud_deletion_status;
        setEmailNeedsAttention(
          (accountResponse.data?.cloud_account_available !== false && Boolean(accountResponse.data?.email) && !accountResponse.data?.verified)
          || ['pending', 'processing', 'failed'].includes(deletionStatus)
        );
      } catch {
        if (active) setEmailNeedsAttention(false);
      }
    };
    if (!isCloudApiActive()) {
      void refreshCloudAttention();
    }
    const onStatusChanged = () => { void refreshCloudAttention(true); };
    window.addEventListener('oiu:cloud-account-status-changed', onStatusChanged);
    window.addEventListener('flo:cloud-account-status-changed', onStatusChanged);
    return () => {
      active = false;
      window.removeEventListener('oiu:cloud-account-status-changed', onStatusChanged);
      window.removeEventListener('flo:cloud-account-status-changed', onStatusChanged);
    };
  }, [role, currentTenantId]);

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <Link href={homeHref}>
                <div className="flex aspect-square size-8 shrink-0 items-center justify-center rounded-md overflow-hidden bg-transparent">
                  <img src="/logo.png" alt={currentTenant?.business_name || tCommon('brandName')} className="size-8 object-contain" />
                </div>
                <div className="flex flex-col gap-0.5 min-w-0 leading-none">
                  <span className="font-semibold truncate">{currentTenant?.business_name || tCommon('brandName')}</span>
                </div>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {navItems.map((item) => {
                const [hrefPath, hrefQuery] = item.href.split('?');
                const isActive = !hrefQuery && (pathname === hrefPath || pathname?.startsWith(hrefPath + '/'));
                return (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton asChild isActive={isActive} tooltip={t(item.labelKey)}>
                      <Link
                        href={item.href}
                        onClick={(e) => {
                          closeMobile();
                          if (isCapacitorEnvironment()) {
                            e.preventDefault();
                            const [p, q] = item.href.split('?');
                            const clean = p.replace(/\/+$/, '') || '';
                            const target = clean ? `${clean}/index.html` : '/index.html';
                            window.location.assign(q ? `${target}?${q}` : target);
                          }
                        }}
                      >
                        <span className="relative flex size-4 shrink-0 items-center justify-center">
                          <item.icon className="size-4 shrink-0" />
                          {item.href === '/settings' && emailNeedsAttention && (
                            <span aria-label="Email verification required" className="absolute -end-1 -top-1 h-2 w-2 rounded-full bg-red-500 ring-2 ring-sidebar" />
                          )}
                        </span>
                        <span>{t(item.labelKey)}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={cycleThemeMode}
              tooltip={`${tSettings('themeTitle')}: ${themeModeLabel}`}
            >
              <ThemeModeIcon className="size-4 shrink-0" />
              <span>{tSettings('themeTitle')}</span>
              <span className="ms-auto text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
                {themeModeLabel}
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton
                  className="rounded-xl border-0 bg-sidebar-accent/60 hover:bg-sidebar-accent hover:shadow-xs data-[state=open]:bg-sidebar-accent/90 transition-all h-9 px-3 font-normal group-data-[collapsible=icon]:h-8! group-data-[collapsible=icon]:p-2! group-data-[collapsible=icon]:bg-transparent group-data-[collapsible=icon]:rounded-lg"
                  tooltip={user?.name || user?.email || t('user')}
                >
                  <UserCircle className="size-4 shrink-0 text-sidebar-primary" />
                  <span className="font-medium text-sm truncate group-data-[collapsible=icon]:hidden text-sidebar-foreground">
                    {user?.name || user?.email || t('user')}
                  </span>
                  <ChevronUp className="ms-auto size-4 shrink-0 text-muted-foreground group-data-[collapsible=icon]:hidden transition-transform duration-200 group-data-[state=open]:rotate-180" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side={isMobile ? "bottom" : "top"}
                align={isMobile ? "end" : "start"}
                className="w-56 rounded-lg"
              >
                <DropdownMenuItem asChild className="cursor-pointer">
                  <Link href="/support" onClick={closeMobile} className="flex items-center gap-2">
                    <LifeBuoy className="size-4 shrink-0" />
                    <span>{t('support')}</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild className="cursor-pointer">
                  <a
                    href={getLandingUrl('/')}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2 text-orange-600 dark:text-orange-400 font-medium"
                  >
                    <Globe className="size-4 shrink-0" />
                    <span>Cloud Portal</span>
                  </a>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={async () => {
                    if (await confirm(t('confirmLogout'))) logout();
                  }}
                  className="cursor-pointer text-red-600 focus:text-red-600 focus:bg-red-50 dark:focus:bg-red-950/50 flex items-center gap-2"
                >
                  <LogOut className="size-4 shrink-0" />
                  <span>{t('logout')}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
      {ConfirmDialog}
    </Sidebar>
  );
}
