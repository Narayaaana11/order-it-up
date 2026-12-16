'use client';

import { useState, useEffect, Suspense, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations, type AppConfig } from 'use-intl';
import { getLandingPage } from '@/components/layout/AuthGuard';
import { useAuthStore, StorageUnavailableError } from '@/store/auth';
import { parseLoginFailure } from '@/lib/login-errors';
import { getPilotAccessUrl } from '@/lib/urls';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import toast from 'react-hot-toast';
import { Eye, EyeOff } from 'lucide-react';
import { ROLE_LABEL_KEYS } from '@/lib/i18n-enums';
import { isElectronEnvironment } from '@/lib/api';
import QuickLoginPanel, { type QuickLoginUser } from '@/components/auth/QuickLoginPanel';

// Backend enum -> leaf key maps for the tenant picker.
type BusinessTypeKey = keyof AppConfig['Messages']['businessType'];

const BUSINESS_TYPE_LEAF_KEYS: Record<string, BusinessTypeKey> = {
  restaurant: 'restaurant',
};

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login, quickLogin, selectTenant, user, tenants, currentTenant, loadFromStorage } = useAuthStore();
  const t = useTranslations('auth');
  const tStaff = useTranslations('staff');
  const tBusinessType = useTranslations('businessType');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [loading, setLoading] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [quickUsers, setQuickUsers] = useState<QuickLoginUser[]>([]);
  const [quickLoadingUserId, setQuickLoadingUserId] = useState<string | null>(null);

  const triggerDesktopDownload = () => {
    toast.error('Desktop installer downloads are temporarily unavailable. Please contact Order It Up support.');
  };

  useEffect(() => {
    if (!isElectronEnvironment()) return;

    fetch('/api/auth/setup/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.needsSetup) router.replace('/setup');
      })
      .catch(() => {});

    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && data.status !== 'ok') {
          setDbError(data.db || t('dbErrorPrefix'));
        }
      })
      .catch(() => {});

    fetch('/api/auth/quick-users')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data?.users)) {
          setQuickUsers(data.users);
        }
      })
      .catch(() => {});
  }, [router, t]);

  useEffect(() => {
    loadFromStorage();
  }, [loadFromStorage]);

  const handleTenantSelect = useCallback(
    async (tenantId: number | string) => {
      setLoading(true);
      try {
        await selectTenant(tenantId);
      } catch {
        toast.error(t('selectBusinessFailed'));
      } finally {
        setLoading(false);
      }
    },
    [selectTenant, t],
  );

  useEffect(() => {
    if (user && currentTenant) {
      router.push(getLandingPage());
    }
  }, [user, currentTenant, router]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setLoginError(null);
    try {
      await login(email, password, rememberMe);
      toast.success(t('signInSuccess'));
      if (searchParams.get('redirect') === 'download') {
        triggerDesktopDownload();
      }
    } catch (err: unknown) {
      if (err instanceof StorageUnavailableError) {
        setLoginError(t('storageUnavailable'));
      } else {
        const failure = parseLoginFailure(err);
        if (failure.status === 401) {
          const remaining = failure.attemptsRemaining;
          if (remaining === 0) {
            const mins = failure.lockoutMinutes ?? 15;
            setLoginError(t('lockedOut', { minutes: mins }));
          } else if (typeof remaining === 'number' && remaining < 4) {
            setLoginError(t('invalidCredentials') + ' ' + t('attemptsRemaining', { count: remaining }));
          } else {
            setLoginError(t('invalidCredentials'));
          }
        } else if (failure.status === 429) {
          setLoginError(t('lockedOut', { minutes: 15 }));
        } else if (failure.status === undefined) {
          setLoginError(t('connectionFailed'));
        } else {
          setDbError(t('loginFailed'));
        }
      }
    } finally {
      setLoading(false);
    }
  };

  const handleQuickLogin = async (userId: string) => {
    setLoading(true);
    setQuickLoadingUserId(userId);
    setLoginError(null);
    try {
      await quickLogin(userId);
      toast.success(t('signInSuccess'));
    } catch (err: unknown) {
      if (err instanceof StorageUnavailableError) {
        setLoginError(t('storageUnavailable'));
      } else {
        setLoginError(t('loginFailed'));
      }
    } finally {
      setLoading(false);
      setQuickLoadingUserId(null);
    }
  };

  const shouldShowTenantSelect = !!(user && (tenants.length > 1 || searchParams.get('select_tenant') === 'true'));

  if (shouldShowTenantSelect) {
    return (
      <div className="min-h-screen min-h-dvh flex flex-col items-center justify-center bg-background px-4 pt-[max(3.5rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))]">
        <div className="w-full max-w-md">
          <Card>
            <CardContent className="pt-6">
              <h2 className="text-2xl font-bold mb-2">{t('selectBusiness')}</h2>
              <p className="text-muted-foreground text-sm mb-6">{t('selectBusinessHint')}</p>
              <div className="space-y-3">
                {tenants.map((tenant) => {
                  const businessTypeKey = tenant.business_type ? BUSINESS_TYPE_LEAF_KEYS[tenant.business_type] : undefined;
                  const roleKey = tenant.role ? ROLE_LABEL_KEYS[tenant.role] : undefined;
                  return (
                    <button
                      key={tenant.id}
                      onClick={() => handleTenantSelect(tenant.id)}
                      disabled={loading}
                      className="w-full text-start p-4 border rounded-lg hover:border-primary hover:bg-accent transition-colors group"
                    >
                      <div className="font-semibold group-hover:text-primary">{tenant.business_name}</div>
                      <div className="text-sm text-muted-foreground mt-0.5">
                        {businessTypeKey ? tBusinessType(businessTypeKey) : tenant.business_type ?? ''} &middot;{' '}
                        {roleKey ? tStaff(roleKey) : tenant.role ?? ''}
                      </div>
                    </button>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  const hasQuickUsers = quickUsers.length > 0;

  return (
    <div className="min-h-screen min-h-dvh flex flex-col items-center justify-center bg-background px-4 pt-[max(3.5rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))]">
      <div className={`w-full mx-auto ${hasQuickUsers ? 'max-w-5xl' : 'max-w-md'}`}>
        <div className="text-center mb-6">
          <img
            src="/logo.png"
            alt="Order It Up"
            width={72}
            height={72}
            className="mx-auto mb-3 object-contain"
          />
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Order It Up POS</h1>
          <p className="text-muted-foreground text-sm mt-1">{t('signInTitle')}</p>
        </div>

        {dbError && (
          <div className="mb-5 rounded-lg border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            <strong>{t('dbErrorPrefix')}</strong> {dbError}
          </div>
        )}

        <div className={hasQuickUsers ? 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start' : ''}>
          <Card className={`shadow-sm border-border/80 ${hasQuickUsers ? 'lg:col-span-5' : ''}`}>
          <CardContent className="pt-6">
            <form onSubmit={handleLogin} className="space-y-4">

              <div className="space-y-2">
                <Label htmlFor="email">{t('email')}</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t('emailPlaceholder')}
                  dir="ltr"
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="password">{t('password')}</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t('passwordPlaceholder')}
                    className="pe-10"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute end-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground focus:outline-none"
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm text-muted-foreground select-none cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded border-input text-primary focus:ring-primary"
                />
                {t('rememberMe')}
              </label>

              {loginError && <p className="text-sm text-destructive text-center font-medium">{loginError}</p>}

              <Button type="submit" disabled={loading} className="w-full" size="lg">
                {loading ? t('signingIn') : t('signIn')}
              </Button>

              <button
                type="button"
                onClick={() => router.push('/auth/recover')}
                className="w-full text-center text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                {t('forgotPasswordLink')}
              </button>

              <div className="pt-4 border-t border-border text-center">
                <p className="text-xs text-muted-foreground">
                  Don&apos;t have a store account?{' '}
                  <a
                    href={getPilotAccessUrl()}
                    className="font-semibold text-primary hover:underline transition-colors"
                  >
                    Register here
                  </a>
                </p>
              </div>
            </form>
          </CardContent>
        </Card>

          {hasQuickUsers && (
            <div className="lg:col-span-7">
              <QuickLoginPanel
                users={quickUsers}
                loadingUserId={quickLoadingUserId}
                disabled={loading}
                onQuickLogin={handleQuickLogin}
              />
            </div>
          )}
        </div>

        <p className="text-center text-[11px] text-muted-foreground/80 mt-6 tracking-wide">
          Order It Up POS &bull; Developed by <span className="font-semibold text-foreground">IndentDev</span>
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginContent />
    </Suspense>
  );
}
