import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Database,
  DollarSign,
  HardDrive,
  Ticket,
  Users,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { formatBytes, formatVND } from '../../lib/format';
import { StorageUsageStats } from '../../types/database';

interface EventChartRow {
  name: string;
  registeredAmount: number;
  paidAmount: number;
  ticketsSold: number;
  checkedIn: number;
}

export function AdminOverviewPage() {
  const [loading, setLoading] = useState(true);
  const [kpis, setKpis] = useState({
    totalEvents: 0,
    totalCustomers: 0,
    totalTickets: 0,
    totalCheckedIn: 0,
    remainingTickets: 0,
    registeredRevenue: 0,
    reconciledRevenue: 0,
  });
  const [usage, setUsage] = useState<StorageUsageStats | null>(null);
  const [chartData, setChartData] = useState<EventChartRow[]>([]);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      const [evRes, locRes, custRes, ordRes, usageRes] = await Promise.all([
        supabase.from('events').select('id, name, event_date').order('event_date', { ascending: false }),
        supabase.from('event_locations').select('event_id, remaining_tickets'),
        supabase.from('customers').select('id', { count: 'exact', head: true }),
        supabase.from('orders').select('event_id, quantity, checked_in_count, total_amount, reconcile_status'),
        supabase.rpc('get_storage_and_db_usage'),
      ]);

      const events = evRes.data || [];
      const locs = locRes.data || [];
      const orders = ordRes.data || [];

      const validOrders = orders.filter((o) => o.reconcile_status !== 'cancelled');
      const totalTickets = validOrders.reduce((s, o) => s + o.quantity, 0);
      const totalCheckedIn = validOrders.reduce((s, o) => s + o.checked_in_count, 0);
      const remainingTickets = locs.reduce((s, l) => s + l.remaining_tickets, 0);
      const registeredRevenue = validOrders.reduce((s, o) => s + Number(o.total_amount), 0);
      const reconciledRevenue = orders
        .filter((o) => o.reconcile_status === 'paid')
        .reduce((s, o) => s + Number(o.total_amount), 0);

      setKpis({
        totalEvents: events.length,
        totalCustomers: custRes.count || 0,
        totalTickets,
        totalCheckedIn,
        remainingTickets,
        registeredRevenue,
        reconciledRevenue,
      });

      if (usageRes.data) {
        setUsage(usageRes.data as StorageUsageStats);
      }

      const rows: EventChartRow[] = events.slice(0, 6).reverse().map((ev) => {
        const evOrds = validOrders.filter((o) => o.event_id === ev.id);
        return {
          name: ev.name,
          registeredAmount: evOrds.reduce((s, o) => s + Number(o.total_amount), 0),
          paidAmount: evOrds
            .filter((o) => o.reconcile_status === 'paid')
            .reduce((s, o) => s + Number(o.total_amount), 0),
          ticketsSold: evOrds.reduce((s, o) => s + o.quantity, 0),
          checkedIn: evOrds.reduce((s, o) => s + o.checked_in_count, 0),
        };
      });
      setChartData(rows);
      setLoading(false);
    };
    load();
  }, []);

  const checkInRate = kpis.totalTickets > 0 ? Math.round((kpis.totalCheckedIn / kpis.totalTickets) * 100) : 0;
  const dbPct = usage ? Math.min(100, Math.round((usage.db_bytes / usage.db_limit_bytes) * 100)) : 0;
  const storagePct = usage ? Math.min(100, Math.round((usage.storage_bytes / usage.storage_limit_bytes) * 100)) : 0;
  const maxChartRev = Math.max(1, ...chartData.map((c) => c.registeredAmount));
  const maxChartTickets = Math.max(1, ...chartData.map((c) => c.ticketsSold));

  const getWarnBadge = (pct: number) => {
    if (pct >= 95) return { text: 'Nguy hiểm (≥95%)', cls: 'bg-rose-100 text-rose-800' };
    if (pct >= 85) return { text: 'Cảnh báo cao (≥85%)', cls: 'bg-amber-100 text-amber-800' };
    if (pct >= 70) return { text: 'Lưu ý (≥70%)', cls: 'bg-yellow-100 text-yellow-800' };
    return { text: 'An toàn', cls: 'bg-emerald-100 text-emerald-800' };
  };

  if (loading) {
    return <div className="py-12 text-center text-slate-500">Đang tải dữ liệu tổng quan...</div>;
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-black text-slate-900">Tổng quan hệ thống</h1>

      {/* Cảnh báo dung lượng Free Tier */}
      {(dbPct >= 70 || storagePct >= 70) && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 flex items-start gap-3 text-sm text-amber-900">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <strong>Cảnh báo dung lượng Free Tier:</strong> Database đang dùng {dbPct}% (500 MB), Storage đang dùng {storagePct}% (1 GB). Vui lòng vào mục <strong>Lưu trữ & Sao lưu</strong> để dọn dẹp ảnh minh chứng cũ.
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>TỔNG SỰ KIỆN</span>
            <CalendarDays className="w-4 h-4 text-afc-red" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-2">{kpis.totalEvents}</div>
          <div className="text-xs text-slate-500 mt-1">Tổng khách hàng: <strong>{kpis.totalCustomers}</strong></div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>VÉ ĐÃ ĐĂNG KÝ</span>
            <Ticket className="w-4 h-4 text-afc-red" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-2">{kpis.totalTickets.toLocaleString('vi-VN')}</div>
          <div className="text-xs text-slate-500 mt-1">Vé còn lại: <strong>{kpis.remainingTickets.toLocaleString('vi-VN')}</strong></div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>TỶ LỆ CHECK-IN</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-emerald-600 mt-2">{checkInRate}%</div>
          <div className="text-xs text-slate-500 mt-1">
            Đã vào cổng: <strong>{kpis.totalCheckedIn}/{kpis.totalTickets}</strong>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>DOANH THU ĐĂNG KÝ</span>
            <DollarSign className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl font-black text-afc-red mt-2">{formatVND(kpis.registeredRevenue)}</div>
          <div className="text-xs text-emerald-700 mt-1">
            Thực thu đã đối soát: <strong>{formatVND(kpis.reconciledRevenue)}</strong>
          </div>
        </div>
      </div>

      {/* Giám sát dung lượng */}
      {usage && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-slate-800 text-sm">
                <Database className="w-4 h-4 text-blue-600" /> Dung lượng Database (Giới hạn 500 MB)
              </div>
              <span className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ${getWarnBadge(dbPct).cls}`}>
                {getWarnBadge(dbPct).text}
              </span>
            </div>
            <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full bg-blue-600 rounded-full" style={{ width: `${Math.max(2, dbPct)}%` }} />
            </div>
            <div className="text-xs text-slate-500 flex justify-between">
              <span>Đã dùng: <strong>{formatBytes(usage.db_bytes)}</strong></span>
              <span>{dbPct}% / 500 MB</span>
            </div>
          </div>

          <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-slate-800 text-sm">
                <HardDrive className="w-4 h-4 text-afc-red" /> Dung lượng Storage (Giới hạn 1 GB)
              </div>
              <span className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ${getWarnBadge(storagePct).cls}`}>
                {getWarnBadge(storagePct).text}
              </span>
            </div>
            <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full bg-afc-red rounded-full" style={{ width: `${Math.max(2, storagePct)}%` }} />
            </div>
            <div className="text-xs text-slate-500 flex justify-between">
              <span>Đã dùng: <strong>{formatBytes(usage.storage_bytes)}</strong> ({usage.proofs_count} ảnh CK)</span>
              <span>{storagePct}% / 1 GB</span>
            </div>
          </div>
        </div>
      )}

      {/* Biểu đồ doanh thu & khách tham gia */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-4">
          <h2 className="font-bold text-slate-900 text-base">Biểu đồ Doanh thu theo sự kiện</h2>
          {chartData.length === 0 ? (
            <p className="text-sm text-slate-400 py-8 text-center">Chưa có dữ liệu sự kiện.</p>
          ) : (
            <div className="space-y-3">
              {chartData.map((row) => (
                <div key={row.name} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-slate-700 truncate max-w-[55%]">{row.name}</span>
                    <span className="text-slate-500">
                      ĐK: <strong>{formatVND(row.registeredAmount)}</strong> | Thu: <strong className="text-emerald-700">{formatVND(row.paidAmount)}</strong>
                    </span>
                  </div>
                  <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden relative">
                    <div
                      className="h-full bg-red-200 rounded-full"
                      style={{ width: `${(row.registeredAmount / maxChartRev) * 100}%` }}
                    />
                    <div
                      className="h-full bg-emerald-500 rounded-full absolute top-0 left-0"
                      style={{ width: `${(row.paidAmount / maxChartRev) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-4">
          <h2 className="font-bold text-slate-900 text-base flex items-center gap-2">
            <Users className="w-4 h-4 text-afc-red" /> Số lượng vé bán & Check-in thực tế
          </h2>
          {chartData.length === 0 ? (
            <p className="text-sm text-slate-400 py-8 text-center">Chưa có dữ liệu sự kiện.</p>
          ) : (
            <div className="space-y-3">
              {chartData.map((row) => (
                <div key={row.name} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-slate-700 truncate max-w-[55%]">{row.name}</span>
                    <span className="text-slate-500">
                      Check-in: <strong className="text-blue-700">{row.checkedIn}</strong> / {row.ticketsSold} vé
                    </span>
                  </div>
                  <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden relative">
                    <div
                      className="h-full bg-slate-300 rounded-full"
                      style={{ width: `${(row.ticketsSold / maxChartTickets) * 100}%` }}
                    />
                    <div
                      className="h-full bg-blue-600 rounded-full absolute top-0 left-0"
                      style={{ width: `${(row.checkedIn / maxChartTickets) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
