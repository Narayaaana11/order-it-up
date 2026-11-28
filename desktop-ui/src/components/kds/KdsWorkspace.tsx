'use client';

import { useState } from 'react';
import { History } from 'lucide-react';
import { KdsHeader } from '@/components/kds/KdsHeader';
import { KdsKanbanBoard } from '@/components/kds/KdsKanbanBoard';
import { KdsTabsView } from '@/components/kds/KdsTabsView';
import { KdsRecallModal } from '@/components/kds/KdsRecallModal';
import { useKdsView } from '@/hooks/useKdsView';
import type { UseKdsConnectionResult } from '@/hooks/useKdsConnection';

export function KdsWorkspace({ conn, serverDefault }: { conn: UseKdsConnectionResult; serverDefault: 'tabs' | 'kanban' | null }) {
  const { viewMode, setViewMode } = useKdsView(serverDefault);
  const [showRecall, setShowRecall] = useState(false);

  return (
    <div data-testid="kds-workspace" className="h-full flex flex-col relative">
      <KdsHeader
        userName={conn.user!.name}
        userRole={conn.user!.role}
        connected={conn.connected}
        connectionMode={conn.connectionMode}
        viewMode={viewMode}
        onChangeView={setViewMode}
        onLogout={conn.handleLogout}
      />
      <div className="px-4 py-1.5 border-b bg-muted/30 flex justify-end">
        <button
          type="button"
          onClick={() => setShowRecall(true)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border bg-card hover:bg-muted text-xs font-semibold"
        >
          <History size={14} /> Recall Completed
        </button>
      </div>
      <div className="flex-1 min-h-0 flex flex-col">
        {viewMode === 'kanban' ? (
          <KdsKanbanBoard orders={conn.orders} updating={conn.updating} updateItemStatus={conn.updateItemStatus} />
        ) : (
          <KdsTabsView
            orders={conn.orders}
            updating={conn.updating}
            updateItemStatus={conn.updateItemStatus}
          />
        )}
      </div>
      <KdsRecallModal open={showRecall} onClose={() => setShowRecall(false)} />
      {conn.ConfirmDialog}
    </div>
  );
}
