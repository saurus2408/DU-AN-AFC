import { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { AFCEvent, Order } from '../../types/database';
import { exportToCSV, exportToExcel, formatVND } from '../../lib/format';

type DateMode = 'registered' | 'event';
type GroupByMode = 'event' | 'location' | 'day' | 'month' | 'quarter' | 'year';

export function AdminRevenuePage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [events, setEvents] = useState<AFCEvent[]>([]);
  const [loading, setLoading] = useState(true);

  const [dateMode, setDateMode] = useState<DateMode>('registered');
  const [groupBy, setGroupBy] = useState<GroupByMode>('event');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [filterEventId, setFilterEventId] = useState('ALL');

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      const [ordRes, evRes] = await Promise.all([
        supabase.from('orders').select('*, events(name, event_date), event_locations(name)'),
        supabase.from('events').select('id, name, event_date').order('event_date', { ascending: false }),
      ]);
      setOrders((ordRes.data as Order[]) || []);
      setEvents((evRes.data as AFCEvent[]) || []);
      setLoading(false);
    };
    load();
  }, []);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (filterEventId !== 'ALL' && o.event_id !== filterEventId) return false;
      const targetDate =
        dateMode === 'registered'
          ? new Date(o.created_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' })
          : o.events?.event_date || '';
      if (fromDate && targetDate < fromDate) return false;
      if (toDate && targetDate > toDate) return false;
      return true;
    });
  }, [orders, filterEventId, dateMode, fromDate, toDate]);

  const summary = useMemo(() => {
    const valid = filteredOrders.filter((o) => o.reconcile_status !== 'cancelled');
    return {
      registeredAmount: valid.reduce((s, o) => s + Number(o.total_amount), 0),
      paidAmount: filteredOrders.filter((o) => o.reconcile_status === 'paid').reduce((s, o) => s + Number(o.total_amount), 0),
      needCheckAmount: filteredOrders.filter((o) => o.reconcile_status === 'need_check').reduce((s, o) => s + Number(o.total_amount), 0),
      cancelledAmount: filteredOrders.filter((o) => o.reconcile_status === 'cancelled').reduce((s, o) => s + Number(o.total_amount), 0),
      ticketsSold: valid.reduce((s, o) => s + o.quantity, 0),
    };
  }, [filteredOrders]);

  const groupedRows = useMemo(() => {
    const map = new Map<
      string,
      { label: string; ordersCount: number; tickets: number; regAmt: number; paidAmt: number; checkAmt: number; cancelAmt: number }
    >();

    for (const o of filteredOrders) {
      const dateStr =
        dateMode === 'registered'
          ? new Date(o.created_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' })
          : o.events?.event_date || 'Không rõ';

      let key = '';
      if (groupBy === 'event') key = o.events?.name || 'Không rõ';
      else if (groupBy === 'location') key = `${o.events?.name || ''} — ${o.event_locations?.name || ''}`;
      else if (groupBy === 'day') key = dateStr;
      else if (groupBy === 'month') key = dateStr.slice(0, 7);
      else if (groupBy === 'quarter') {
        const [y, m] = dateStr.split('-');
        const q = Math.ceil(Number(m || 1) / 3);
        key = `${y}-Q${q}`;
      } else {
        key = dateStr.slice(0, 4);
      }

      const cur = map.get(key) || {
        label: key,
        ordersCount: 0,
        tickets: 0,
        regAmt: 0,
        paidAmt: 0,
        checkAmt: 0,
        cancelAmt: 0,
      };

      if (o.reconcile_status !== 'cancelled') {
        cur.ordersCount += 1;
        cur.tickets += o.quantity;
        cur.regAmt += Number(o.total_amount);
      }
      if (o.reconcile_status === 'paid') cur.paidAmt += Number(o.total_amount);
      if (o.reconcile_status === 'need_check') cur.checkAmt += Number(o.total_amount);
      if (o.reconcile_status === 'cancelled') cur.cancelAmt += Number(o.total_amount);

      map.set(key, cur);
    }

    return Array.from(map.values()).sort((a, b) => b.label.localeCompare(a.label));
  }, [filteredOrders, groupBy, dateMode]);

  const exportRows = () =>
    groupedRows.map((r) => ({
      'Nhóm thống kê': r.label,
      'Số đơn hợp lệ': r.ordersCount,
      'Số vé bán': r.tickets,
      'Doanh thu đăng ký (VNĐ)': r.regAmt,
      'Thực thu đã đối soát (VNĐ)': r.paidAmt,
      'Cần kiểm tra (VNĐ)': r.checkAmt,
      'Đơn đã hủy (VNĐ)': r.cancelAmt,
    }));

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-2xl font-black text-slate-900">Báo cáo Doanh thu</h1>
        <div className="flex items-center gap-2">
          <button
            onClick={() => exportToExcel(exportRows(), `Doanh-thu-AFC-${new Date().toISOString().slice(0, 10)}`)}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Xuất Excel
          </button>
          <button
            onClick={() => exportToCSV(exportRows(), `Doanh-thu-AFC-${new Date().toISOString().slice(0, 10)}`)}
            className="px-3.5 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Xuất CSV
          </button>
        </div>
      </div>

      {/* Bộ lọc */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-sm">
        <select value={dateMode} onChange={(e) => setDateMode(e.target.value as DateMode)} className="border border-slate-300 rounded-xl px-3 py-2 bg-white">
          <option value="registered">Lọc theo ngày đăng ký</option>
          <option value="event">Lọc theo ngày tổ chức</option>
        </select>

        <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupByMode)} className="border border-slate-300 rounded-xl px-3 py-2 bg-white">
          <option value="event">Theo Sự kiện</option>
          <option value="location">Theo Địa điểm</option>
          <option value="day">Theo Ngày</option>
          <option value="month">Theo Tháng</option>
          <option value="quarter">Theo Quý</option>
          <option value="year">Theo Năm</option>
        </select>

        <select value={filterEventId} onChange={(e) => setFilterEventId(e.target.value)} className="border border-slate-300 rounded-xl px-3 py-2 bg-white">
          <option value="ALL">Tất cả sự kiện</option>
          {events.map((ev) => (
            <option key={ev.id} value={ev.id}>{ev.name}</option>
          ))}
        </select>

        <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="border border-slate-300 rounded-xl px-3 py-2" />
        <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="border border-slate-300 rounded-xl px-3 py-2" />
      </div>

      {/* Tổng hợp */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl p-4 border border-slate-200">
          <div className="text-xs text-slate-500 font-semibold">Doanh thu đăng ký ({summary.ticketsSold} vé)</div>
          <div className="text-xl font-black text-slate-900 mt-1">{formatVND(summary.registeredAmount)}</div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-slate-200">
          <div className="text-xs text-emerald-700 font-semibold">Thực thu đã nhận</div>
          <div className="text-xl font-black text-emerald-600 mt-1">{formatVND(summary.paidAmount)}</div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-slate-200">
          <div className="text-xs text-amber-700 font-semibold">Cần kiểm tra lại</div>
          <div className="text-xl font-black text-amber-600 mt-1">{formatVND(summary.needCheckAmount)}</div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-slate-200">
          <div className="text-xs text-rose-700 font-semibold">Giá trị đơn đã hủy</div>
          <div className="text-xl font-black text-rose-600 mt-1">{formatVND(summary.cancelledAmount)}</div>
        </div>
      </div>

      {/* Bảng chi tiết */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-xs sm:text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-600">
            <tr>
              <th className="p-3.5">Nhóm</th>
              <th className="p-3.5">Đơn hợp lệ</th>
              <th className="p-3.5">Số vé</th>
              <th className="p-3.5">Doanh thu ĐK</th>
              <th className="p-3.5">Thực thu đã đối soát</th>
              <th className="p-3.5">Cần kiểm tra</th>
              <th className="p-3.5">Đã hủy</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr><td colSpan={7} className="p-8 text-center text-slate-500">Đang tính toán doanh thu...</td></tr>
            ) : groupedRows.length === 0 ? (
              <tr><td colSpan={7} className="p-8 text-center text-slate-500">Không có dữ liệu.</td></tr>
            ) : (
              groupedRows.map((r) => (
                <tr key={r.label} className="hover:bg-slate-50">
                  <td className="p-3.5 font-bold text-slate-900">{r.label}</td>
                  <td className="p-3.5">{r.ordersCount}</td>
                  <td className="p-3.5 font-semibold">{r.tickets}</td>
                  <td className="p-3.5 font-bold">{formatVND(r.regAmt)}</td>
                  <td className="p-3.5 font-bold text-emerald-700">{formatVND(r.paidAmt)}</td>
                  <td className="p-3.5 text-amber-700">{formatVND(r.checkAmt)}</td>
                  <td className="p-3.5 text-rose-600">{formatVND(r.cancelAmt)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
