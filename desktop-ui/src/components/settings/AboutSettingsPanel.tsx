'use client';

import { useState, useEffect } from 'react';
import api from '@/lib/api';
import { QrCode, Smartphone } from 'lucide-react';
import { useTranslations } from 'use-intl';

export type MoreApp = {
  id: string;
  name: string;
  tagline: string;
  ios_url: string | null;
  android_url: string | null;
  qr_data_url: string | null;
  available: boolean;
};

export function AboutSettingsPanel() {
  const t = useTranslations('settings');
  const [moreApps, setMoreApps] = useState<MoreApp[]>([]);
  const [moreAppsLoading, setMoreAppsLoading] = useState(true);

  useEffect(() => {
    api.get('/more-apps').then((res) => {
      setMoreApps(res.data.apps || []);
    }).catch(() => {
      // Silent — this tab is informational, not critical
    }).finally(() => setMoreAppsLoading(false));
  }, []);

  return (
    <div className="pb-6 max-w-3xl space-y-6">
      <div className="bg-card rounded-2xl border-2 border-border p-6">
        <h2 className="font-semibold text-foreground mb-4">About Order It Up</h2>
        <p className="text-sm text-muted-foreground mb-6">
          {t('aboutDescription')}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border">
          <div className="p-3 bg-muted/40 rounded-lg">
            <div className="text-xs text-muted-foreground">Application</div>
            <div className="text-sm font-semibold text-foreground">Order It Up POS</div>
          </div>
          <div className="p-3 bg-muted/40 rounded-lg">
            <div className="text-xs text-muted-foreground">Operation Mode</div>
            <div className="text-sm font-semibold text-emerald-600">Offline-First (Local)</div>
          </div>
        </div>
      </div>

      <div className="bg-card rounded-2xl border-2 border-border p-6">
        <div className="flex items-center gap-2 mb-4">
          <Smartphone size={20} className="text-muted-foreground" />
          <h2 className="font-bold text-foreground">{t('moreApps')}</h2>
        </div>
        <p className="text-sm text-muted-foreground mb-5">
          {t('moreAppsHint')}
        </p>

        {moreAppsLoading && (
          <div className="flex items-center justify-center py-10">
            <div className="w-6 h-6 border-2 border-brand border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {!moreAppsLoading && (
          <div className="space-y-4">
            {moreApps.map((app) => (
              <div key={app.id} className="flex flex-col sm:flex-row gap-5 items-start border border-border rounded-xl p-5">
                <div className="shrink-0">
                  {app.qr_data_url ? (
                    <img src={app.qr_data_url} alt={t('appQrAlt', { name: app.name })}
                      className="w-32 h-32 rounded-lg border border-border" />
                  ) : (
                    <div className="w-32 h-32 rounded-lg border border-border flex items-center justify-center text-gray-400">
                      <QrCode size={36} />
                    </div>
                  )}
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <h3 className="font-semibold text-foreground">{app.name}</h3>
                    {!app.available && (
                      <span className="text-xs font-medium text-gray-400 bg-muted px-2 py-0.5 rounded-full">{t('comingSoon')}</span>
                    )}
                  </div>
                  <p className="text-sm text-muted-foreground mb-3">{app.tagline}</p>
                  <div className="flex gap-3 text-sm">
                    {app.ios_url && (
                      <a href={app.ios_url} target="_blank" rel="noopener noreferrer" className="text-brand hover:underline">
                        {t('downloadForIos')}
                      </a>
                    )}
                    {app.android_url && (
                      <a href={app.android_url} target="_blank" rel="noopener noreferrer" className="text-brand hover:underline">
                        {t('downloadForAndroid')}
                      </a>
                    )}
                  </div>
                </div>
              </div>
            ))}
            {moreApps.length === 0 && (
              <p className="text-sm text-gray-400 text-center py-10">{t('noAppsToShow')}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
