'use client';

import { PointerActivationConstraints, PointerSensor } from '@dnd-kit/dom';
import { DragDropProvider, useDraggable, type DragEndEvent } from '@dnd-kit/react';
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { KdsColumn } from '@/components/kds/KdsColumn';
import { KdsItemModal } from '@/components/kds/KdsItemModal';
import { Badge } from '@/components/ui/badge';
import {
  STATUS_CONFIG,
  STATUS_ORDER,
  normalizeKitchenStatus,
  ORDER_TYPE_BADGE_STYLES,
  type KitchenStatus,
  type KdsOrder,
  type KdsOrderItem,
} from '@/hooks/useKdsConnection';
import { ORDER_TYPE_LABEL_KEYS, type OrderType } from '@/lib/order-types';
import { useTranslations } from 'use-intl';
import { useConfirm } from '@/hooks/use-confirm';
import { Ltr } from '@/components/layout/Ltr';

export interface KdsKanbanBoardProps {
  orders: KdsOrder[];
  updating: string | number | null;
  updateItemStatus: (itemId: string | number, status: KitchenStatus, opts?: { silent?: boolean; expectedStatus?: KitchenStatus }) => Promise<boolean>;
}

interface DropData {
  status: KitchenStatus;
}

interface DragData {
  itemIds: Array<string | number>;
  fromStatus: KitchenStatus;
}

function statusOf(item: KdsOrderItem): KitchenStatus {
  return normalizeKitchenStatus(item.status);
}

// The 4 draggable stages; 'voided' is read-only and non-draggable
// to preserve manager-PIN void requirements.
type BoardStatus = Exclude<KitchenStatus, 'voided'>;

export function KdsKanbanBoard({ orders, updating, updateItemStatus }: KdsKanbanBoardProps) {
  const [modalItem, setModalItem] = useState<{ item: KdsOrderItem; orderNumber: string } | null>(null);
  const resolvedModalItem = modalItem
    ? { ...modalItem, item: orders.flatMap((order) => order.items || []).find((item) => item.id === modalItem.item.id) || modalItem.item }
    : null;
  const t = useTranslations('kds');
  const { confirm, ConfirmDialog } = useConfirm();

  // Group by status, then by order. Default rendering matches the tabs view:
  // one card per order, with the order header and a list of items in that status.
  const groupsByStatus = useMemo(() => {
    const map: Record<BoardStatus, Array<{ order: KdsOrder; items: KdsOrderItem[] }>> = {
      pending: [],
      preparing: [],
      ready: [],
      served: [],
    };
    for (const order of orders) {
      const buckets: Record<BoardStatus, KdsOrderItem[]> = {
        pending: [],
        preparing: [],
        ready: [],
        served: [],
      };
      for (const item of order.items || []) {
        const status = statusOf(item);
        if (status in buckets) buckets[status as BoardStatus].push(item);
      }
      for (const status of STATUS_ORDER) {
        if (buckets[status].length > 0) map[status].push({ order, items: buckets[status] });
      }
    }
    return map;
  }, [orders]);

  // Voided items, grouped per order — read-only, struck through, and never a
  // drag source or drop target (see BoardStatus above).
  const voidedGroups = useMemo(() => {
    const groups: Array<{ order: KdsOrder; items: KdsOrderItem[] }> = [];
    for (const order of orders) {
      const items = (order.items || []).filter((item) => statusOf(item) === 'voided');
      if (items.length > 0) groups.push({ order, items });
    }
    return groups;
  }, [orders]);

  async function handleDragEnd(event: DragEndEvent) {
    if (event.canceled) return;
    const sourceData = event.operation.source?.data as DragData | undefined;
    const targetData = event.operation.target?.data as DropData | undefined;
    if (!event.operation.target || !sourceData || !targetData) return;
    if (sourceData.fromStatus === targetData.status) return;

    const sourceIdx = STATUS_ORDER.indexOf(sourceData.fromStatus as BoardStatus);
    const targetIdx = STATUS_ORDER.indexOf(targetData.status as BoardStatus);
    // Require confirmation when skipping stages forward to prevent accidental status jumps.
    const skipsStage = sourceIdx >= 0 && targetIdx > sourceIdx + 1;
    if (skipsStage) {
      const targetLabel = t(STATUS_CONFIG[targetData.status].labelKey);
      const proceed = await confirm(
        t('skipStageMessage', { status: targetLabel }),
        { title: t('skipStageTitle'), confirmLabel: t('markAs', { status: targetLabel }) },
      );
      if (!proceed) return;
    }

    const results = await Promise.all(sourceData.itemIds.map((id) =>
      updateItemStatus(id, targetData.status, { silent: !skipsStage, expectedStatus: sourceData.fromStatus }),
    ));
    const failed = results.filter((result) => !result).length;
    if (failed > 0) {
      toast.error(t('itemsUpdateFailed', { count: failed }));
    }
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <DragDropProvider
        sensors={(defaults) => [
          ...defaults.filter((sensor) => sensor !== PointerSensor),
          PointerSensor.configure({
            activationConstraints: [new PointerActivationConstraints.Distance({ value: 6 })],
            preventActivation: () => false,
          }),
        ]}
        onDragEnd={handleDragEnd}
      >
        <div className="flex gap-3 px-1 overflow-x-auto flex-1 min-h-0">
          {STATUS_ORDER.map((status) => {
            const groups = groupsByStatus[status];
            return (
              <KdsColumn key={status} status={status} count={groups.length}>
                {groups.map(({ order, items }) => (
                  <KanbanOrderCard
                    key={`${order.id}-${status}`}
                    order={order}
                    status={status}
                    items={items}
                    updating={updating}
                    onItemOpen={(item) => setModalItem({ item, orderNumber: order.order_number })}
                  />
                ))}
              </KdsColumn>
            );
          })}

          {voidedGroups.length > 0 && (
            <VoidedColumn
              groups={voidedGroups}
              onItemOpen={(item, orderNumber) => setModalItem({ item, orderNumber })}
            />
          )}
        </div>
      </DragDropProvider>

      {ConfirmDialog}

      {resolvedModalItem && (
        <KdsItemModal
          item={resolvedModalItem.item}
          orderNumber={resolvedModalItem.orderNumber}
          updating={updating === resolvedModalItem.item.id}
          onClose={() => setModalItem(null)}
          onUpdateStatus={async (itemId, status) => {
            const updated = await updateItemStatus(itemId, status, { expectedStatus: statusOf(resolvedModalItem.item) });
            if (updated) setModalItem(null);
          }}
        />
      )}
    </div>
  );
}

function KanbanOrderCard({
  order,
  status,
  items,
  updating,
  onItemOpen,
}: {
  order: KdsOrder;
  status: KitchenStatus;
  items: KdsOrderItem[];
  updating: string | number | null;
  onItemOpen: (item: KdsOrderItem) => void;
}) {
  const t = useTranslations('kds');
  const tOrders = useTranslations('orders');
  const config = STATUS_CONFIG[status];
  const itemIds = items.map((i) => i.id);
  const busy = items.some((i) => updating === i.id);
  const { ref, isDragging } = useDraggable({
    id: `order-${order.id}-${status}`,
    data: { itemIds, fromStatus: status },
  });

  return (
    <div
      ref={ref}
      className={`select-none cursor-grab active:cursor-grabbing transition ${
        isDragging ? 'opacity-40 scale-95' : ''
      } ${busy ? 'pointer-events-none opacity-60' : ''}`}
    >
      <div className={`rounded-xl border-2 ${config.border} bg-card flex flex-col shadow-md overflow-hidden`}>
        {/* Card header */}
        <div className={`flex justify-between items-center px-3 py-2.5 ${config.bg} gap-2`}>
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <Ltr as="span" className={`font-black text-xl shrink-0 ${config.text}`}>#{order.order_number}</Ltr>
            <Badge
              variant="outline"
              className={`text-xs font-semibold ${ORDER_TYPE_BADGE_STYLES[order.type] || 'bg-muted text-foreground border-border'}`}
            >
              {ORDER_TYPE_LABEL_KEYS[order.type as OrderType]
                ? tOrders(ORDER_TYPE_LABEL_KEYS[order.type as OrderType])
                : order.type}
            </Badge>
            {order.online_platform === 'swiggy' && (
              <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-black bg-[#fc8019] text-white tracking-wider shadow-sm">
                SWIGGY {order.aggregator_order_id ? `#${order.aggregator_order_id}` : ''}
              </span>
            )}
            {order.online_platform === 'zomato' && (
              <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-black bg-[#cb202d] text-white tracking-wider shadow-sm">
                ZOMATO {order.aggregator_order_id ? `#${order.aggregator_order_id}` : ''}
              </span>
            )}
            {order.table?.name && (
              <Badge variant="secondary" className="text-xs font-semibold">{t('tableLabel', { name: order.table.name })}</Badge>
            )}
            {(order as any).is_rush ? (
              <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-black bg-red-600 text-white tracking-wider shadow-sm animate-pulse">
                RUSH
              </span>
            ) : null}
          </div>
          {/* Timer — large and urgent-colored when old */}
          <ElapsedTimeBadge dateStr={order.created_at} />
        </div>

        {(order.rider_name || order.rider_status) && (
          <div className="mx-3 mt-2 px-2.5 py-1.5 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-lg text-xs flex items-center justify-between font-medium text-blue-900 dark:text-blue-200">
            <span className="flex items-center gap-1.5">
              🛵 <span>{order.rider_name || 'Delivery Partner'}</span>
              <span className="px-1.5 py-0.5 rounded bg-blue-200/60 dark:bg-blue-800/60 text-[10px] font-bold uppercase">{order.rider_status || 'Assigned'}</span>
            </span>
            {order.rider_phone && <span className="font-mono text-[11px] opacity-80">{order.rider_phone}</span>}
          </div>
        )}

        {order.special_instructions && (
          <p className="mx-3 mt-2 px-2 py-1.5 bg-amber-50 dark:bg-amber-900/20 border border-amber-300 rounded-lg text-sm text-amber-800 dark:text-amber-200 font-semibold break-words">
            📝 {order.special_instructions}
          </p>
        )}

        {/* Item list */}
        <div className="p-2 space-y-1.5">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onItemOpen(item);
              }}
              className={`w-full text-start rounded-xl border-2 ${config.border} ${config.bg} px-3 py-2.5 hover:brightness-95 active:scale-[0.98] transition`}
            >
              <div className="flex items-center gap-3">
                <span className={`text-2xl font-black shrink-0 ${config.text}`}>{item.quantity}×</span>
                <span className="text-xl text-foreground font-bold flex-1 leading-tight">{item.product_name}</span>
                {item.addons && item.addons.length > 0 && (
                  <span className="text-xs font-semibold text-blue-600 bg-blue-100 dark:bg-blue-900/30 px-1.5 py-0.5 rounded-full shrink-0">+{item.addons.length} add-on</span>
                )}
              </div>
              {item.special_instructions && (
                <p className="ms-[44px] text-sm text-red-600 dark:text-red-400 italic mt-1 font-semibold break-words">
                  {`"${item.special_instructions}"`}
                </p>
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// Urgency-aware elapsed time badge — turns amber after 10 min, red after 20 min.
function ElapsedTimeBadge({ dateStr }: { dateStr: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 10000);
    return () => clearInterval(id);
  }, []);
  const start = new Date(dateStr).getTime();
  const minutes = now !== null && Number.isFinite(start) ? Math.max(0, Math.floor((now - start) / 60000)) : 0;
  const display = now === null
    ? '0m'
    : minutes < 60
      ? `${minutes}m`
      : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;

  const urgencyClass = minutes >= 20
    ? 'bg-red-500 text-white'
    : minutes >= 10
    ? 'bg-amber-400 text-amber-900'
    : 'bg-black/10 dark:bg-white/10 text-foreground/70';

  return (
    <span className={`text-base font-black font-mono px-2.5 py-1 rounded-lg shrink-0 tabular-nums ${urgencyClass}`}>
      {display}
    </span>
  );
}

// Read-only display column for voided items; drag-and-drop transitions are disabled.
function VoidedColumn({
  groups,
  onItemOpen,
}: {
  groups: Array<{ order: KdsOrder; items: KdsOrderItem[] }>;
  onItemOpen: (item: KdsOrderItem, orderNumber: string) => void;
}) {
  const t = useTranslations('kds');
  const config = STATUS_CONFIG.voided;
  const count = groups.reduce((sum, g) => sum + g.items.length, 0);

  return (
    <div className="flex-1 min-w-[260px] flex flex-col">
      <div className={`flex items-center gap-2 px-3 py-2 ${config.bg} rounded-t-lg border-2 ${config.border} border-b-0`}>
        <div className={`w-2 h-2 rounded-full ${config.color}`} />
        <span className={`text-base font-semibold ${config.text}`}>{t(config.labelKey)}</span>
        <span className="ms-auto text-xs px-1.5 py-0.5 rounded-full bg-card/70 text-foreground font-medium tabular-nums">
          {count}
        </span>
      </div>
      <div
        className={`flex-1 border-2 ${config.border} border-t-0 rounded-b-lg p-2 space-y-2 overflow-y-auto bg-muted/40`}
        style={{ minHeight: '60vh', maxHeight: 'calc(100vh - 220px)' }}
      >
        {groups.map(({ order, items }) => (
          <div key={order.id} className={`rounded-xl border-2 ${config.border} bg-card p-3 flex flex-col shadow-sm opacity-80`}>
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap mb-2">
              <Ltr as="span" className="font-bold text-sm shrink-0">#{order.order_number}</Ltr>
              {order.table?.name && (
                <Badge variant="secondary">{t('tableLabel', { name: order.table.name })}</Badge>
              )}
            </div>
            <div className="space-y-1">
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onItemOpen(item, order.order_number)}
                  className={`w-full text-start rounded-lg border ${config.border} ${config.bg} px-2 py-1.5 hover:brightness-95 active:scale-[0.98] transition`}
                >
                  <div className="flex items-center gap-2">
                    <span className={`text-base font-bold w-6 shrink-0 ${config.text}`}>{item.quantity}×</span>
                    <span className="text-lg text-gray-400 line-through font-medium flex-1 truncate">{item.product_name}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        ))}
        {count === 0 && (
          <div className="flex flex-col items-center justify-center py-6 text-gray-400 text-xs">
            <span>{t('emptyColumn')}</span>
          </div>
        )}
      </div>
    </div>
  );
}
