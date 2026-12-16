'use client';

import { usePathname } from 'next/navigation';
import AppSidebar from '@/components/layout/Sidebar';
import AuthGuard from '@/components/layout/AuthGuard';
import { SidebarProvider, SidebarInset } from '@/components/ui/sidebar';
import StatusBar from '@/components/layout/StatusBar';
import GlobalNotifications from '@/components/layout/GlobalNotifications';
import TitleBar from '@/components/layout/TitleBar';
import { usePrinterStatusSync } from '@/hooks/usePrinter';
import BottomNav from '@/components/layout/BottomNav';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const normalizedPath = pathname?.replace(/\/+$/, '') || '/';
  const isPos = normalizedPath === '/pos' || normalizedPath === '/kds';
  const isSettings = normalizedPath === '/settings';
  
  usePrinterStatusSync();

  return (
    <AuthGuard>
      <SidebarProvider defaultOpen className="flex h-screen h-dvh min-h-0 flex-col w-full md:pb-0 pb-[calc(4rem+env(safe-area-inset-bottom))]" style={{ minHeight: 0 }}>
        <TitleBar />
        <div className="flex min-h-0 flex-1 w-full overflow-hidden">
          <AppSidebar />
          <SidebarInset className="h-full min-h-0 overflow-hidden flex flex-col w-full">
            <GlobalNotifications />
            <div className={isPos
              ? 'flex-1 min-h-0 flex flex-col overflow-hidden p-2 sm:p-4'
              : isSettings
              ? 'flex-1 min-h-0 p-2.5 sm:p-4 overflow-auto md:overflow-hidden min-w-0'
              : 'flex-1 p-2.5 sm:p-4 overflow-auto min-w-0'
            }>
              {children}
            </div>
            <StatusBar showUpdateBadge={false} />
          </SidebarInset>
        </div>
        <BottomNav />
      </SidebarProvider>
    </AuthGuard>
  );
}
