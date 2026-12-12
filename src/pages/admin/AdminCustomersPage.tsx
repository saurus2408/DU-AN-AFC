import { useEffect, useMemo, useState } from 'react';
import { Eye, GitMerge, Search, ShieldOff, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { Customer, Order } from '../../types/database';
import { formatDateVN, formatVND, RECONCILE_STATUS_META } from '../../lib/format';

export function AdminCustomersPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [customerOrders, setCustomerOrders] = useState<Order[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const loadCustomers = async () => {
    setLoading(true);
    const { data } = await supabase
      .from('customers')
      .select('*')
      .order('last_registered_at', { ascending: false })
      .limit(500);
    setCustomers((data as Customer[]) || []);
    setLoading(false);
  };

  useEffect(() => {
    loadCustomers();
  }, []);

  const filtered = useMemo(() => {
    if (!search.trim()) return customers;
    const q = search.trim().toLowerCase();
    return customers.filter(
      (c) =>
        c.full_name.toLowerCase().includes(q) ||
        c.phone_normalized.includes(q) ||
        c.customer_code.toLowerCase().includes(q)
    );
  }, [customers, search]);

  const openHistory = async (c: Customer) => {
    setSelectedCustomer(c);
    setLoadingHistory(true);
    const { data } = await supabase
      .from('orders')
      .select('*, events(name, match_name, event_date), event_locations(name)')
      .eq('customer_id', c.id)
      .order('created_at', { ascending: false });
    setCustomerOrders((data as Order[]) || []);
    setLoadingHistory(false);
  };

  const handleMerge = async (source: Customer) => {
    const targetCode = window.prompt(
      `Nhập MÃ KHÁCH HÀNG đích (VD: KH-000001) để gộp dữ liệu của ${source.customer_code} (${source.full_name}) vào:`
    );
    if (!targetCode) return;
    const target = customers.find((c) => c.customer_code.toUpperCase() === targetCode.trim().toUpperCase());
    if (!target) {
      alert('Không tìm thấy mã khách hàng đích.');
      return;
    }
    if (!window.confirm(`Xác nhận gộp ${source.customer_code} vào ${target.customer_code}? Thao tác này không thể hoàn tác.`)) {
      return;
    }
    const { data, error } = await supabase.rpc('admin_merge_customers', {
      p_source_customer_id: source.id,
      p_target_customer_id: target.id,
    });
    if (error || !data?.ok) alert(error?.message || data?.message);
    else loadCustomers();
  };

  const handleAnonymize = async (c: Customer) => {
    if (!window.confirm(`Ẩn danh hóa thông tin cá nhân của ${c.full_name} (${c.phone_normalized})? Dữ liệu doanh thu và thống kê vẫn được giữ lại.`)) {
      return;
    }
    const { error } = await supabase.rpc('admin_anonymize_customer', { p_customer_id: c.id });
    if (error) alert(error.message);
    else loadCustomers();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-2xl font-black text-slate-900">Kho dữ liệu Khách hàng</h1>
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm tên, SĐT hoặc mã KH..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm bg-white outline-none focus:border-afc-red"
          />
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-xs sm:text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
            <tr>
              <th className="p-3.5">Mã KH</th>
              <th className="p-3.5">Họ và tên & SĐT</th>
              <th className="p-3.5">Số buổi ĐK / Tham gia</th>
              <th className="p-3.5">Tổng vé</th>
              <th className="p-3.5">Tổng ĐK / Thực thu</th>
              <th className="p-3.5">Lần cuối</th>
              <th className="p-3.5 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={7} className="p-8 text-center text-slate-500">Đang tải danh sách khách hàng...</td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-8 text-center text-slate-500">Không có khách hàng nào.</td>
              </tr>
            ) : (
              filtered.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <td className="p-3.5 font-mono font-bold text-slate-700">{c.customer_code}</td>
                  <td className="p-3.5">
                    <div className="font-bold text-slate-900">{c.full_name}</div>
                    <div className="text-xs text-slate-500">{c.phone_normalized}</div>
                  </td>
                  <td className="p-3.5">
                    <span className="font-bold text-slate-900">{c.total_registered_events}</span> ĐK /{' '}
                    <span className="font-bold text-emerald-700">{c.total_attended_events}</span> tham gia
                  </td>
                  <td className="p-3.5 font-bold">{c.total_tickets_bought}</td>
                  <td className="p-3.5">
                    <div className="font-semibold text-slate-900">{formatVND(c.total_registered_amount)}</div>
                    <div className="text-xs text-emerald-700">Thực thu: {formatVND(c.total_reconciled_amount)}</div>
                  </td>
                  <td className="p-3.5 text-xs text-slate-500">{formatDateVN(c.last_registered_at)}</td>
                  <td className="p-3.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        onClick={() => openHistory(c)}
                        className="p-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100"
                        title="Xem lịch sử tham gia"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleMerge(c)}
                        className="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
                        title="Gộp khách hàng trùng"
                      >
                        <GitMerge className="w-4 h-4" />
                      </button>
                      {!c.is_anonymized && (
                        <button
                          onClick={() => handleAnonymize(c)}
                          className="p-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100"
                          title="Ẩn danh hóa dữ liệu cá nhân"
                        >
                          <ShieldOff className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Modal lịch sử khách hàng */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-black text-slate-900">
                  {selectedCustomer.full_name} ({selectedCustomer.customer_code})
                </h3>
                <p className="text-xs text-slate-500">SĐT: {selectedCustomer.phone_normalized}</p>
              </div>
              <button onClick={() => setSelectedCustomer(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            {loadingHistory ? (
              <div className="py-8 text-center text-slate-500 text-sm">Đang tải lịch sử...</div>
            ) : customerOrders.length === 0 ? (
              <div className="py-8 text-center text-slate-500 text-sm">Chưa có đơn hàng nào.</div>
            ) : (
              <div className="space-y-2.5">
                {customerOrders.map((o) => {
                  const rec = RECONCILE_STATUS_META[o.reconcile_status];
                  return (
                    <div key={o.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 text-xs sm:text-sm space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-slate-900">{o.order_code}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${rec?.color}`}>{rec?.label}</span>
                      </div>
                      <div className="font-semibold text-afc-red">{o.events?.name} — {o.events?.match_name}</div>
                      <div className="text-slate-600">
                        Địa điểm: {o.event_locations?.name} • Ngày tổ chức: {formatDateVN(o.events?.event_date)}
                      </div>
                      <div className="flex justify-between pt-1 text-slate-700">
                        <span>Số vé: <strong>{o.quantity}</strong> (Đã check-in: <strong>{o.checked_in_count}</strong>)</span>
                        <span className="font-bold">{formatVND(o.total_amount)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
