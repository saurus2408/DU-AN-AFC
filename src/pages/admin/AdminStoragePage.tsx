import { useEffect, useState } from 'react';
import { Database, Download, HardDrive, RefreshCw, Trash2 } from 'lucide-react';
import { invokeEdgeFunction, supabase } from '../../lib/supabase';
import { AFCEvent, Order, StorageUsageStats } from '../../types/database';
import { formatBytes, formatDateTimeVN } from '../../lib/format';
import { useSettings } from '../../contexts/SettingsContext';

export function AdminStoragePage() {
  const { settings, refreshSettings } = useSettings();
  const [usage, setUsage] = useState<StorageUsageStats | null>(null);
  const [proofOrders, setProofOrders] = useState<Order[]>([]);
  const [events, setEvents] = useState<AFCEvent[]>([]);
  const [autoDeleteDays, setAutoDeleteDays] = useState(settings.auto_delete_proof_days);
  const [retentionDays, setRetentionDays] = useState(settings.data_retention_days);
  const [busy, setBusy] = useState(false);

  const loadData = async () => {
    const [uRes, oRes, eRes] = await Promise.all([
      supabase.rpc('get_storage_and_db_usage'),
      supabase
        .from('orders')
        .select('id, order_code, customer_name, event_id, proof_storage_path, proof_size_bytes, keep_proof, created_at, events(name)')
        .not('proof_storage_path', 'is', null)
        .is('proof_deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(200),
      supabase.from('events').select('id, name, status').order('event_date', { ascending: false }),
    ]);

    if (uRes.data) setUsage(uRes.data as StorageUsageStats);
    setProofOrders((oRes.data as Order[]) || []);
    setEvents((eRes.data as AFCEvent[]) || []);
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSaveRetention = async () => {
    await supabase
      .from('system_settings')
      .update({ auto_delete_proof_days: autoDeleteDays, data_retention_days: retentionDays })
      .eq('id', 1);
    await refreshSettings();
    alert('Đã lưu cấu hình thời hạn lưu trữ.');
  };

  const handleDeleteSingle = async (orderId: string) => {
    if (!window.confirm('Xóa ảnh minh chứng của đơn này? Thông tin đơn hàng & doanh thu vẫn được giữ nguyên.')) return;
    setBusy(true);
    await invokeEdgeFunction('cleanup-proofs', { action: 'delete_single', order_id: orderId });
    await loadData();
    setBusy(false);
  };

  const handleDeleteByEvent = async (eventId: string) => {
    if (!window.confirm('Xóa toàn bộ ảnh minh chứng của sự kiện này (trừ các ảnh đang đánh dấu giữ lại)?')) return;
    setBusy(true);
    const res = await invokeEdgeFunction<{ ok: boolean; deleted_count?: number }>('cleanup-proofs', {
      action: 'delete_by_event',
      event_id: eventId,
      include_kept: false,
    });
    alert(`Đã xóa ${res.deleted_count || 0} ảnh.`);
    await loadData();
    setBusy(false);
  };

  const handleAutoCleanupNow = async () => {
    setBusy(true);
    const res = await invokeEdgeFunction<{ ok: boolean; deleted_count?: number }>('cleanup-proofs', {
      action: 'auto_cleanup',
    });
    alert(`Đã tự động dọn dẹp ${res.deleted_count || 0} ảnh hết hạn.`);
    await loadData();
    setBusy(false);
  };

  const handleExportBackup = async () => {
    setBusy(true);
    const [eventsRes, locsRes, custRes, ordRes, logsRes] = await Promise.all([
      supabase.from('events').select('*'),
      supabase.from('event_locations').select('*'),
      supabase.from('customers').select('*'),
      supabase.from('orders').select('*'),
      supabase.from('check_in_logs').select('*'),
    ]);
    const backup = {
      exported_at: new Date().toISOString(),
      events: eventsRes.data || [],
      event_locations: locsRes.data || [],
      customers: custRes.data || [],
      orders: ordRes.data || [],
      check_in_logs: logsRes.data || [],
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `AFC-Backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBusy(false);
  };

  const dbPct = usage ? Math.min(100, Math.round((usage.db_bytes / usage.db_limit_bytes) * 100)) : 0;
  const stPct = usage ? Math.min(100, Math.round((usage.storage_bytes / usage.storage_limit_bytes) * 100)) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-2xl font-black text-slate-900">Quản lý Lưu trữ & Sao lưu</h1>
        <div className="flex gap-2">
          <button
            onClick={handleAutoCleanupNow}
            disabled={busy}
            className="px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Dọn ảnh hết hạn ngay
          </button>
          <button
            onClick={handleExportBackup}
            disabled={busy}
            className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Sao lưu dữ liệu (JSON)
          </button>
        </div>
      </div>

      {/* Dung lượng */}
      {usage && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white rounded-2xl p-5 border border-slate-200 space-y-2">
            <div className="flex items-center justify-between text-sm font-bold">
              <span className="flex items-center gap-2"><Database className="w-4 h-4 text-blue-600" /> Database (500 MB)</span>
              <span>{dbPct}%</span>
            </div>
            <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full bg-blue-600" style={{ width: `${Math.max(2, dbPct)}%` }} />
            </div>
            <div className="text-xs text-slate-500">Đang dùng {formatBytes(usage.db_bytes)} / 500 MB</div>
          </div>

          <div className="bg-white rounded-2xl p-5 border border-slate-200 space-y-2">
            <div className="flex items-center justify-between text-sm font-bold">
              <span className="flex items-center gap-2"><HardDrive className="w-4 h-4 text-afc-red" /> File Storage (1 GB)</span>
              <span>{stPct}%</span>
            </div>
            <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full bg-afc-red" style={{ width: `${Math.max(2, stPct)}%` }} />
            </div>
            <div className="text-xs text-slate-500">
              Đang dùng {formatBytes(usage.storage_bytes)} / 1 GB ({usage.proofs_count} ảnh chuyển khoản)
            </div>
          </div>
        </div>
      )}

      {/* Cấu hình tự động xóa */}
      <div className="bg-white rounded-2xl p-5 border border-slate-200 space-y-4">
        <h2 className="font-bold text-slate-900">Cấu hình thời hạn lưu trữ</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div>
            <label className="block font-semibold mb-1">Tự động xóa ảnh chuyển khoản sau (ngày kể từ khi sự kiện kết thúc)</label>
            <input
              type="number"
              min={0}
              value={autoDeleteDays}
              onChange={(e) => setAutoDeleteDays(Number(e.target.value))}
              className="w-full border border-slate-300 rounded-xl px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Thời hạn lưu thông tin cá nhân (ngày)</label>
            <input
              type="number"
              min={30}
              value={retentionDays}
              onChange={(e) => setRetentionDays(Number(e.target.value))}
              className="w-full border border-slate-300 rounded-xl px-3 py-2"
            />
          </div>
        </div>
        <button onClick={handleSaveRetention} className="px-4 py-2 rounded-xl afc-gradient text-white font-bold text-sm">
          Lưu cấu hình
        </button>
      </div>

      {/* Xóa theo sự kiện */}
      <div className="bg-white rounded-2xl p-5 border border-slate-200 space-y-3">
        <h2 className="font-bold text-slate-900">Xóa toàn bộ ảnh chuyển khoản theo sự kiện</h2>
        <div className="flex flex-wrap gap-2">
          {events.map((ev) => (
            <button
              key={ev.id}
              disabled={busy}
              onClick={() => handleDeleteByEvent(ev.id)}
              className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" /> Xóa ảnh: {ev.name}
            </button>
          ))}
        </div>
      </div>

      {/* Danh sách ảnh đang lưu */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-xs sm:text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-600">
            <tr>
              <th className="p-3.5">Mã đơn</th>
              <th className="p-3.5">Khách hàng</th>
              <th className="p-3.5">Sự kiện</th>
              <th className="p-3.5">Dung lượng</th>
              <th className="p-3.5">Trạng thái giữ</th>
              <th className="p-3.5 text-right">Xóa</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {proofOrders.length === 0 ? (
              <tr><td colSpan={6} className="p-8 text-center text-slate-500">Không có ảnh minh chứng nào đang lưu trữ.</td></tr>
            ) : (
              proofOrders.map((o) => (
                <tr key={o.id}>
                  <td className="p-3.5 font-mono font-bold">{o.order_code}</td>
                  <td className="p-3.5">{o.customer_name}</td>
                  <td className="p-3.5 text-xs">{o.events?.name} • {formatDateTimeVN(o.created_at)}</td>
                  <td className="p-3.5">{formatBytes(o.proof_size_bytes)}</td>
                  <td className="p-3.5">
                    {o.keep_proof ? (
                      <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">Đang giữ lại</span>
                    ) : (
                      <span className="text-xs text-slate-400">Tự động xóa theo lịch</span>
                    )}
                  </td>
                  <td className="p-3.5 text-right">
                    <button
                      onClick={() => handleDeleteSingle(o.id)}
                      className="p-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
