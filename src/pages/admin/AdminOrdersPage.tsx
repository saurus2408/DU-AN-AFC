import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bookmark,
  Download,
  ExternalLink,
  Eye,
  Lock,
  Search,
  SlidersHorizontal,
  Unlock,
  X,
} from 'lucide-react';
import { invokeEdgeFunction, supabase } from '../../lib/supabase';
import { AFCEvent, Order, ReconcileStatus } from '../../types/database';
import {
  exportToCSV,
  exportToExcel,
  formatDateTimeVN,
  formatVND,
  RECONCILE_STATUS_META,
} from '../../lib/format';

export function AdminOrdersPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [events, setEvents] = useState<AFCEvent[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [filterEvent, setFilterEvent] = useState('ALL');
  const [filterReconcile, setFilterReconcile] = useState('ALL');

  const [proofModalUrl, setProofModalUrl] = useState<string | null>(null);
  const [proofOrder, setProofOrder] = useState<Order | null>(null);

  const loadData = async () => {
    setLoading(true);
    const [ordRes, evRes] = await Promise.all([
      supabase
        .from('orders')
        .select('*, events(name, match_name, event_date, event_time), event_locations(name, address)')
        .order('created_at', { ascending: false })
        .limit(500),
      supabase.from('events').select('id, name').order('event_date', { ascending: false }),
    ]);
    setOrders((ordRes.data as Order[]) || []);
    setEvents((evRes.data as AFCEvent[]) || []);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  const filtered = useMemo(() => {
    return orders.filter((o) => {
      if (filterEvent !== 'ALL' && o.event_id !== filterEvent) return false;
      if (filterReconcile !== 'ALL' && o.reconcile_status !== filterReconcile) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const match =
          o.order_code.toLowerCase().includes(q) ||
          o.customer_name.toLowerCase().includes(q) ||
          o.customer_phone.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [orders, filterEvent, filterReconcile, search]);

  const handleOpenProof = async (order: Order) => {
    if (!order.proof_storage_path) return;
    const { data, error } = await supabase.storage
      .from('payment-proofs')
      .createSignedUrl(order.proof_storage_path, 120);
    if (error || !data?.signedUrl) {
      alert('Không thể mở ảnh minh chứng: ' + (error?.message || 'Lỗi không xác định'));
      return;
    }
    setProofOrder(order);
    setProofModalUrl(data.signedUrl);
  };

  const handleReconcileChange = async (order: Order, status: ReconcileStatus) => {
    if (status === 'cancelled' && !window.confirm(`Hủy đơn ${order.order_code}? Vé chưa sử dụng sẽ được hoàn lại kho.`)) {
      return;
    }
    const note = window.prompt('Ghi chú đối soát (tùy chọn):', order.reconcile_note || '') ?? order.reconcile_note;
    const { data, error } = await supabase.rpc('admin_update_reconcile_status', {
      p_order_id: order.id,
      p_status: status,
      p_note: note,
    });
    if (error || !data?.ok) {
      alert(error?.message || data?.message || 'Lỗi cập nhật');
      return;
    }
    invokeEdgeFunction('sync-google-sheets', { action: 'process_queue' }).catch(() => {});
    loadData();
  };

  const handleToggleLock = async (order: Order) => {
    const nextStatus = order.ticket_status === 'locked' ? 'active' : 'locked';
    const reason = window.prompt(`Lý do ${nextStatus === 'locked' ? 'khóa' : 'mở khóa'} vé:`, '') || '';
    const { error } = await supabase.rpc('admin_set_ticket_status', {
      p_order_id: order.id,
      p_ticket_status: nextStatus,
      p_reason: reason,
    });
    if (error) alert(error.message);
    else {
      invokeEdgeFunction('sync-google-sheets', { action: 'process_queue' }).catch(() => {});
      loadData();
    }
  };

  const handleAdjustCheckIn = async (order: Order) => {
    const valStr = window.prompt(
      `Nhập số lượt đã check-in mới (0 đến ${order.quantity}) cho đơn ${order.order_code}:`,
      String(order.checked_in_count)
    );
    if (valStr === null) return;
    const newCount = parseInt(valStr, 10);
    if (Number.isNaN(newCount) || newCount < 0 || newCount > order.quantity) {
      alert('Số lượt không hợp lệ.');
      return;
    }
    const reason = window.prompt('Lý do điều chỉnh:', 'Điều chỉnh quét nhầm');
    if (reason === null) return;

    const { data, error } = await supabase.rpc('admin_adjust_check_in', {
      p_order_id: order.id,
      p_new_count: newCount,
      p_reason: reason,
    });
    if (error || !data?.ok) alert(error?.message || data?.message);
    else {
      invokeEdgeFunction('sync-google-sheets', { action: 'process_queue' }).catch(() => {});
      loadData();
    }
  };

  const handleToggleKeepProof = async (order: Order) => {
    await supabase.from('orders').update({ keep_proof: !order.keep_proof }).eq('id', order.id);
    loadData();
  };

  const buildExportRows = () =>
    filtered.map((o, idx) => ({
      STT: idx + 1,
      'Mã đơn hàng': o.order_code,
      'Thời gian ĐK': formatDateTimeVN(o.created_at),
      'Sự kiện': o.events?.name || '',
      'Địa điểm': o.event_locations?.name || '',
      'Họ và tên': o.customer_name,
      'Số điện thoại': o.customer_phone,
      'Số lượng vé': o.quantity,
      'Đơn giá': o.unit_price,
      'Tổng tiền': o.total_amount,
      'Nội dung CK': o.transfer_content,
      'Đối soát': RECONCILE_STATUS_META[o.reconcile_status]?.label || o.reconcile_status,
      'Đã check-in': o.checked_in_count,
      'Còn lại': o.quantity - o.checked_in_count,
      'Trạng thái vé': o.ticket_status,
      'Ghi chú': [o.customer_note, o.reconcile_note].filter(Boolean).join(' | '),
    }));

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-2xl font-black text-slate-900">Quản lý Đơn hàng & Đối soát</h1>
        <div className="flex items-center gap-2">
          <button
            onClick={() => exportToExcel(buildExportRows(), `Don-hang-AFC-${new Date().toISOString().slice(0, 10)}`)}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-emerald-700"
          >
            <Download className="w-3.5 h-3.5" /> Xuất Excel
          </button>
          <button
            onClick={() => exportToCSV(buildExportRows(), `Don-hang-AFC-${new Date().toISOString().slice(0, 10)}`)}
            className="px-3.5 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-slate-700"
          >
            <Download className="w-3.5 h-3.5" /> Xuất CSV
          </button>
        </div>
      </div>

      {/* Bộ lọc */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm mã đơn, tên, SĐT..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-afc-red"
          />
        </div>
        <select
          value={filterEvent}
          onChange={(e) => setFilterEvent(e.target.value)}
          className="border border-slate-300 rounded-xl px-3 py-2 text-sm bg-white"
        >
          <option value="ALL">Tất cả sự kiện</option>
          {events.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
        <select
          value={filterReconcile}
          onChange={(e) => setFilterReconcile(e.target.value)}
          className="border border-slate-300 rounded-xl px-3 py-2 text-sm bg-white"
        >
          <option value="ALL">Tất cả trạng thái đối soát</option>
          <option value="pending">Chưa đối soát</option>
          <option value="paid">Đã nhận tiền</option>
          <option value="need_check">Cần kiểm tra lại</option>
          <option value="cancelled">Đã hủy đơn</option>
        </select>
      </div>

      {/* Bảng đơn hàng */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-xs sm:text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
            <tr>
              <th className="p-3.5">Mã đơn & Thời gian</th>
              <th className="p-3.5">Khách hàng</th>
              <th className="p-3.5">Sự kiện / Địa điểm</th>
              <th className="p-3.5">Vé & Tổng tiền</th>
              <th className="p-3.5">Đối soát</th>
              <th className="p-3.5">Check-in</th>
              <th className="p-3.5 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={7} className="p-8 text-center text-slate-500">Đang tải đơn hàng...</td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-8 text-center text-slate-500">Không có đơn hàng nào phù hợp.</td>
              </tr>
            ) : (
              filtered.map((o) => {
                const recMeta = RECONCILE_STATUS_META[o.reconcile_status];
                return (
                  <tr key={o.id} className="hover:bg-slate-50/70">
                    <td className="p-3.5 align-top">
                      <div className="font-mono font-bold text-slate-900">{o.order_code}</div>
                      <div className="text-[11px] text-slate-500">{formatDateTimeVN(o.created_at)}</div>
                      {o.ticket_status === 'locked' && (
                        <span className="inline-block mt-1 text-[10px] px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">
                          Đang khóa vé
                        </span>
                      )}
                    </td>
                    <td className="p-3.5 align-top">
                      <div className="font-bold text-slate-900">{o.customer_name}</div>
                      <div className="text-xs text-slate-600">{o.customer_phone}</div>
                      {o.customer_note && <div className="text-[11px] text-slate-400 italic mt-0.5">{o.customer_note}</div>}
                    </td>
                    <td className="p-3.5 align-top">
                      <div className="font-semibold text-slate-800">{o.events?.name}</div>
                      <div className="text-xs text-slate-500">{o.event_locations?.name}</div>
                    </td>
                    <td className="p-3.5 align-top">
                      <div className="font-bold text-afc-red">{formatVND(o.total_amount)}</div>
                      <div className="text-xs text-slate-600">{o.quantity} vé × {formatVND(o.unit_price)}</div>
                    </td>
                    <td className="p-3.5 align-top">
                      <select
                        value={o.reconcile_status}
                        disabled={o.reconcile_status === 'cancelled'}
                        onChange={(e) => handleReconcileChange(o, e.target.value as ReconcileStatus)}
                        className={`text-xs font-bold px-2.5 py-1 rounded-lg border border-slate-200 ${recMeta?.color}`}
                      >
                        <option value="pending">Chưa đối soát</option>
                        <option value="paid">Đã nhận tiền</option>
                        <option value="need_check">Cần kiểm tra lại</option>
                        <option value="cancelled">Đã hủy đơn</option>
                      </select>
                      {o.reconcile_note && <div className="text-[11px] text-slate-500 mt-1">{o.reconcile_note}</div>}
                    </td>
                    <td className="p-3.5 align-top">
                      <div className="font-bold text-slate-900">
                        {o.checked_in_count} / {o.quantity}
                      </div>
                      <button
                        onClick={() => handleAdjustCheckIn(o)}
                        className="text-[11px] text-blue-600 hover:underline inline-flex items-center gap-0.5 mt-0.5"
                      >
                        <SlidersHorizontal className="w-3 h-3" /> Điều chỉnh
                      </button>
                    </td>
                    <td className="p-3.5 align-top text-right">
                      <div className="inline-flex items-center gap-1">
                        {o.proof_storage_path && !o.proof_deleted_at && (
                          <button
                            onClick={() => handleOpenProof(o)}
                            className="p-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100"
                            title="Xem ảnh chuyển khoản"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          onClick={() => handleToggleKeepProof(o)}
                          className={`p-1.5 rounded-lg ${
                            o.keep_proof ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                          }`}
                          title={o.keep_proof ? 'Đang giữ ảnh (không tự xóa)' : 'Đánh dấu giữ lại ảnh đối soát'}
                        >
                          <Bookmark className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleToggleLock(o)}
                          disabled={o.ticket_status === 'cancelled'}
                          className="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 disabled:opacity-40"
                          title={o.ticket_status === 'locked' ? 'Mở khóa vé' : 'Khóa vé'}
                        >
                          {o.ticket_status === 'locked' ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                        </button>
                        <Link
                          to={`/ticket/${o.lookup_token}`}
                          target="_blank"
                          className="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
                          title="Xem vé QR"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Modal xem ảnh chuyển khoản */}
      {proofModalUrl && proofOrder && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-bold text-slate-900">Ảnh chuyển khoản — {proofOrder.order_code}</div>
                <div className="text-xs text-slate-500">
                  {proofOrder.customer_name} • {formatVND(proofOrder.total_amount)} • ND: {proofOrder.transfer_content}
                </div>
              </div>
              <button onClick={() => setProofModalUrl(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <img src={proofModalUrl} alt="Minh chứng chuyển khoản" className="w-full max-h-[65vh] object-contain rounded-xl bg-slate-100" />
          </div>
        </div>
      )}
    </div>
  );
}
