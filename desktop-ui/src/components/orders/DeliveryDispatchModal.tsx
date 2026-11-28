'use client';

import { useState, useEffect } from 'react';
import api from '@/lib/api';
import { Button } from '@/components/ui/button';
import toast from 'react-hot-toast';
import { Bike, X } from 'lucide-react';

export function DeliveryDispatchModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [drivers, setDrivers] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');

  const loadAll = async () => {
    try {
      const [drvRes, ordRes] = await Promise.all([api.get('/delivery/drivers'), api.get('/delivery/orders')]);
      setDrivers(drvRes.data.drivers || []);
      setOrders(ordRes.data.orders || []);
    } catch {}
  };

  useEffect(() => {
    if (open) void loadAll();
  }, [open]);

  if (!open) return null;

  const handleAddDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!driverName.trim() || !driverPhone.trim()) return;
    try {
      await api.post('/delivery/drivers', { name: driverName.trim(), phone: driverPhone.trim() });
      toast.success('Driver added');
      setDriverName('');
      setDriverPhone('');
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Could not add driver');
    }
  };

  const handleAssign = async (orderId: number, driverId: string) => {
    if (!driverId) return;
    try {
      await api.post('/delivery/assign', { order_id: orderId, driver_id: driverId });
      toast.success('Driver assigned');
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Assignment failed');
    }
  };

  const handleSettleCod = async (orderId: number, total: number) => {
    try {
      await api.post(`/delivery/${orderId}/settle-cod`, { cod_amount: total });
      toast.success('COD settled');
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'COD settlement failed');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl w-full max-w-3xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <div className="flex items-center gap-2">
            <Bike size={18} className="text-brand" />
            <h2 className="font-bold text-lg">In-House Delivery Dispatch</h2>
          </div>
          <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X size={20} />
          </button>
        </div>

        <div className="p-5 max-h-[75vh] overflow-y-auto space-y-5">
          <form onSubmit={handleAddDriver} className="flex flex-wrap gap-2 p-3 rounded-xl border">
            <input
              type="text"
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
              placeholder="Driver Name"
              className="flex-1 min-w-[150px] px-3 py-2 border rounded-lg text-sm bg-background"
            />
            <input
              type="text"
              value={driverPhone}
              onChange={(e) => setDriverPhone(e.target.value)}
              placeholder="Phone"
              className="w-40 px-3 py-2 border rounded-lg text-sm bg-background"
            />
            <Button type="submit" size="sm">Add Driver</Button>
          </form>

          <div className="space-y-2">
            {orders.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-6">No delivery orders.</p>
            ) : (
              orders.map((o) => (
                <div key={o.id} className="p-3 rounded-xl border flex flex-wrap items-center justify-between gap-3 text-sm">
                  <div>
                    <p className="font-semibold">{o.order_number} · {o.customer_name || 'Delivery Guest'}</p>
                    <p className="text-xs text-muted-foreground">
                      Status: {o.rider_status || 'unassigned'} {o.assigned_driver_name ? `· Driver: ${o.assigned_driver_name}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      className="px-2.5 py-1.5 border rounded-lg text-xs bg-background"
                      value={o.driver_id || ''}
                      onChange={(e) => handleAssign(o.id, e.target.value)}
                    >
                      <option value="">Assign driver...</option>
                      {drivers.map((d) => (
                        <option key={d.id} value={d.id}>{d.name} ({d.status})</option>
                      ))}
                    </select>
                    {!o.delivery_settled_at && (
                      <Button type="button" size="sm" variant="outline" onClick={() => handleSettleCod(o.id, Number(o.total || 0))}>
                        Settle COD
                      </Button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
