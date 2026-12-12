import { useEffect, useMemo, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  LogOut,
  RefreshCw,
  Search,
  Ticket,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { invokeEdgeFunction, supabase } from '../lib/supabase';
import { AFCEvent, EventLocation, Order } from '../types/database';
import { playCheckInSound, RECONCILE_STATUS_META } from '../lib/format';

interface CheckInResult {
  ok: boolean;
  code: string;
  message: string;
  order_code?: string;
  customer_name?: string;
  quantity?: number;
  checked_in_count?: number;
  remaining?: number;
  reconcile_status?: string;
}

export function StaffCheckInPage() {
  const { profile, signOut } = useAuth();

  const [events, setEvents] = useState<AFCEvent[]>([]);
  const [allowedLocMap, setAllowedLocMap] = useState<Record<string, string[] | 'ALL'>>({});
  const [selectedEventId, setSelectedEventId] = useState('');
  const [selectedLocationId, setSelectedLocationId] = useState('');
  const [loadingInit, setLoadingInit] = useState(true);

  const [tab, setTab] = useState<'scan' | 'lookup'>('scan');
  const [scannerActive, setScannerActive] = useState(false);
  const [pausedResult, setPausedResult] = useState<CheckInResult | null>(null);
  const [processingScan, setProcessingScan] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Order[]>([]);
  const [searching, setSearching] = useState(false);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const isLockedRef = useRef(false);

  useEffect(() => {
    const loadPermissions = async () => {
      if (!profile) return;
      setLoadingInit(true);

      if (profile.role === 'admin') {
        const { data: evs } = await supabase
          .from('events')
          .select('*, event_locations(*)')
          .in('status', ['open', 'sold_out', 'closed', 'upcoming'])
          .order('event_date', { ascending: false });
        const list = (evs as AFCEvent[]) || [];
        const map: Record<string, 'ALL'> = {};
        list.forEach((e) => {
          map[e.id] = 'ALL';
        });
        setEvents(list);
        setAllowedLocMap(map);
        if (list.length > 0) setSelectedEventId(list[0].id);
      } else {
        const { data: assigns } = await supabase
          .from('staff_assignments')
          .select('event_id, location_id')
          .eq('staff_id', profile.id);

        const map: Record<string, string[] | 'ALL'> = {};
        for (const a of assigns || []) {
          if (a.location_id === null) {
            map[a.event_id] = 'ALL';
          } else if (map[a.event_id] !== 'ALL') {
            const arr = (map[a.event_id] as string[]) || [];
            arr.push(a.location_id);
            map[a.event_id] = arr;
          }
        }

        const eventIds = Object.keys(map);
        if (eventIds.length > 0) {
          const { data: evs } = await supabase
            .from('events')
            .select('*, event_locations(*)')
            .in('id', eventIds)
            .neq('status', 'archived')
            .order('event_date', { ascending: false });
          const list = (evs as AFCEvent[]) || [];
          setEvents(list);
          setAllowedLocMap(map);
          if (list.length > 0) setSelectedEventId(list[0].id);
        }
      }
      setLoadingInit(false);
    };

    loadPermissions();
    return () => {
      stopCamera();
    };
  }, [profile]);

  const availableLocations: EventLocation[] = useMemo(() => {
    const ev = events.find((e) => e.id === selectedEventId);
    if (!ev?.event_locations) return [];
    const rule = allowedLocMap[ev.id];
    if (rule === 'ALL') return ev.event_locations;
    if (Array.isArray(rule)) {
      return ev.event_locations.filter((l) => rule.includes(l.id));
    }
    return [];
  }, [events, selectedEventId, allowedLocMap]);

  useEffect(() => {
    if (availableLocations.length > 0) {
      if (!availableLocations.some((l) => l.id === selectedLocationId)) {
        setSelectedLocationId(availableLocations[0].id);
      }
    } else {
      setSelectedLocationId('');
    }
  }, [availableLocations, selectedLocationId]);

  const stopCamera = async () => {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        scannerRef.current.clear();
      } catch {
        // Ignore
      }
      scannerRef.current = null;
    }
    setScannerActive(false);
  };

  const handleQrDetected = async (decodedText: string) => {
    if (isLockedRef.current || !selectedEventId || !selectedLocationId) return;
    isLockedRef.current = true;
    setProcessingScan(true);

    // Tạm dừng camera ngay khi nhận diện được mã
    try {
      scannerRef.current?.pause(true);
    } catch {
      // Ignore
    }

    const { data, error } = await supabase.rpc('process_check_in', {
      p_qr_hash: decodedText.trim(),
      p_event_id: selectedEventId,
      p_location_id: selectedLocationId,
    });

    const result: CheckInResult = error
      ? { ok: false, code: 'RPC_ERROR', message: error.message }
      : (data as CheckInResult);

    playCheckInSound(result.ok);
    setPausedResult(result);
    setProcessingScan(false);

    if (result.ok) {
      // Đồng bộ Google Sheets ngầm
      invokeEdgeFunction('sync-google-sheets', { action: 'process_queue' }).catch(() => {});
    }
  };

  const startCamera = async () => {
    if (!selectedEventId || !selectedLocationId) return;
    await stopCamera();
    setPausedResult(null);
    isLockedRef.current = false;

    const html5Qr = new Html5Qrcode('qr-reader-container');
    scannerRef.current = html5Qr;
    try {
      await html5Qr.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        handleQrDetected,
        () => {}
      );
      setScannerActive(true);
    } catch (err) {
      alert('Không thể mở camera. Vui lòng cấp quyền camera và đảm bảo truy cập qua HTTPS. Chi tiết: ' + (err as Error).message);
      setScannerActive(false);
    }
  };

  const handleContinueScan = () => {
    setPausedResult(null);
    isLockedRef.current = false;
    try {
      scannerRef.current?.resume();
    } catch {
      startCamera();
    }
  };

  const handleLookupSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEventId || !selectedLocationId || !searchQuery.trim()) return;
    setSearching(true);
    const q = searchQuery.trim();
    const { data } = await supabase
      .from('orders')
      .select('*')
      .eq('event_id', selectedEventId)
      .eq('location_id', selectedLocationId)
      .or(`order_code.ilike.%${q}%,customer_name.ilike.%${q}%,customer_phone.ilike.%${q}%`)
      .order('created_at', { ascending: false })
      .limit(20);
    setSearchResults((data as Order[]) || []);
    setSearching(false);
  };

  const handleManualCheckIn = async (order: Order) => {
    const { data, error } = await supabase.rpc('process_check_in', {
      p_qr_hash: order.qr_code_hash,
      p_event_id: selectedEventId,
      p_location_id: selectedLocationId,
    });
    const res: CheckInResult = error
      ? { ok: false, code: 'ERROR', message: error.message }
      : (data as CheckInResult);
    playCheckInSound(res.ok);
    setPausedResult(res);
    if (res.ok) {
      invokeEdgeFunction('sync-google-sheets', { action: 'process_queue' }).catch(() => {});
      setSearchResults((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, checked_in_count: res.checked_in_count ?? o.checked_in_count + 1 } : o))
      );
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 text-white flex flex-col">
      {/* Header gọn cho điện thoại */}
      <header className="bg-slate-950 border-b border-slate-800 px-4 py-3 flex items-center justify-between">
        <div>
          <div className="text-xs font-bold text-afc-red uppercase tracking-wider">AFC Check-in Staff</div>
          <div className="text-sm font-bold text-white truncate">{profile?.full_name}</div>
        </div>
        <button
          onClick={signOut}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200"
        >
          <LogOut className="w-3.5 h-3.5" /> Đăng xuất
        </button>
      </header>

      <main className="flex-1 max-w-lg w-full mx-auto p-4 space-y-4">
        {loadingInit ? (
          <div className="text-center py-12 text-slate-400">Đang tải danh sách phân quyền...</div>
        ) : events.length === 0 ? (
          <div className="bg-slate-800 rounded-2xl p-6 text-center space-y-2">
            <Ticket className="w-10 h-10 text-slate-500 mx-auto" />
            <div className="font-bold">Chưa được phân quyền sự kiện nào</div>
            <p className="text-xs text-slate-400">Vui lòng liên hệ Quản trị viên để được gán sự kiện & địa điểm check-in.</p>
          </div>
        ) : (
          <>
            {/* Chọn sự kiện & địa điểm */}
            <div className="bg-slate-800 rounded-2xl p-4 space-y-3 border border-slate-700">
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">Sự kiện đang check-in</label>
                <select
                  value={selectedEventId}
                  onChange={(e) => {
                    stopCamera();
                    setSelectedEventId(e.target.value);
                  }}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-afc-red"
                >
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name} ({ev.match_name})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">Địa điểm</label>
                <select
                  value={selectedLocationId}
                  onChange={(e) => {
                    stopCamera();
                    setSelectedLocationId(e.target.value);
                  }}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-afc-red"
                >
                  {availableLocations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Chuyển chế độ Quét QR / Tra cứu */}
            <div className="grid grid-cols-2 gap-2 bg-slate-800 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setTab('scan')}
                className={`py-2.5 rounded-lg text-sm font-bold flex items-center justify-center gap-1.5 transition ${
                  tab === 'scan' ? 'bg-afc-red text-white shadow' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Camera className="w-4 h-4" /> Quét mã QR
              </button>
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setTab('lookup');
                }}
                className={`py-2.5 rounded-lg text-sm font-bold flex items-center justify-center gap-1.5 transition ${
                  tab === 'lookup' ? 'bg-afc-red text-white shadow' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Search className="w-4 h-4" /> Tra cứu vé
              </button>
            </div>

            {/* KẾT QUẢ CHECK-IN (XANH / ĐỎ) */}
            {pausedResult && (
              <div
                className={`rounded-2xl p-6 text-center space-y-4 shadow-xl border-2 ${
                  pausedResult.ok
                    ? 'bg-emerald-600 border-emerald-400 text-white'
                    : 'bg-rose-600 border-rose-400 text-white'
                }`}
              >
                {pausedResult.ok ? (
                  <CheckCircle2 className="w-16 h-16 mx-auto" />
                ) : (
                  <XCircle className="w-16 h-16 mx-auto" />
                )}

                <div>
                  <h2 className="text-2xl font-black uppercase">
                    {pausedResult.ok ? 'HỢP LỆ — MỜI VÀO' : 'TỪ CHỐI CHECK-IN'}
                  </h2>
                  <p className="text-sm font-semibold text-white/95 mt-1">{pausedResult.message}</p>
                </div>

                {pausedResult.customer_name && (
                  <div className="bg-black/20 rounded-xl p-4 text-left space-y-1.5 text-sm">
                    <div className="flex justify-between">
                      <span className="text-white/75">Khách hàng:</span>
                      <span className="font-bold">{pausedResult.customer_name}</span>
                    </div>
                    {pausedResult.order_code && (
                      <div className="flex justify-between">
                        <span className="text-white/75">Mã đơn:</span>
                        <span className="font-mono font-bold">{pausedResult.order_code}</span>
                      </div>
                    )}
                    {typeof pausedResult.quantity === 'number' && (
                      <div className="grid grid-cols-3 gap-2 pt-2 mt-2 border-t border-white/20 text-center">
                        <div>
                          <div className="text-[11px] text-white/75">Tổng vé</div>
                          <div className="text-lg font-black">{pausedResult.quantity}</div>
                        </div>
                        <div>
                          <div className="text-[11px] text-white/75">Đã dùng</div>
                          <div className="text-lg font-black">{pausedResult.checked_in_count}</div>
                        </div>
                        <div>
                          <div className="text-[11px] text-white/75">Còn lại</div>
                          <div className="text-lg font-black">{pausedResult.remaining}</div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {tab === 'scan' ? (
                  <button
                    type="button"
                    onClick={handleContinueScan}
                    className="w-full py-3.5 rounded-xl bg-white text-slate-900 font-black text-base shadow hover:bg-slate-100 flex items-center justify-center gap-2"
                  >
                    <RefreshCw className="w-5 h-5" /> Quét tiếp
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setPausedResult(null)}
                    className="w-full py-3 rounded-xl bg-white text-slate-900 font-bold text-sm"
                  >
                    Đóng thông báo
                  </button>
                )}
              </div>
            )}

            {tab === 'scan' ? (
              <div className="bg-slate-800 rounded-2xl p-4 border border-slate-700 space-y-4">
                <div
                  id="qr-reader-container"
                  className="w-full overflow-hidden rounded-xl bg-black min-h-[260px] flex items-center justify-center"
                />

                {processingScan && (
                  <div className="text-center text-sm text-amber-400 font-semibold">
                    Đang xác thực mã QR...
                  </div>
                )}

                {!scannerActive ? (
                  <button
                    type="button"
                    onClick={startCamera}
                    disabled={!selectedLocationId}
                    className="w-full py-3.5 rounded-xl bg-afc-red text-white font-bold text-base flex items-center justify-center gap-2 shadow"
                  >
                    <Camera className="w-5 h-5" /> Bật camera quét QR
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="w-full py-3 rounded-xl bg-slate-700 text-slate-200 font-semibold text-sm flex items-center justify-center gap-2"
                  >
                    <CameraOff className="w-4 h-4" /> Tắt camera
                  </button>
                )}
              </div>
            ) : (
              <div className="bg-slate-800 rounded-2xl p-4 border border-slate-700 space-y-4">
                <form onSubmit={handleLookupSearch} className="flex gap-2">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Nhập mã đơn, tên hoặc SĐT..."
                    className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-afc-red"
                  />
                  <button
                    type="submit"
                    disabled={searching}
                    className="px-4 py-2.5 rounded-xl bg-afc-red text-white font-bold text-sm"
                  >
                    Tìm
                  </button>
                </form>

                <div className="space-y-2.5">
                  {searchResults.map((ord) => {
                    const remaining = ord.quantity - ord.checked_in_count;
                    const recMeta = RECONCILE_STATUS_META[ord.reconcile_status];
                    return (
                      <div key={ord.id} className="bg-slate-900 rounded-xl p-3.5 border border-slate-700 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-amber-400 text-sm">{ord.order_code}</span>
                          <span className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${recMeta?.color}`}>
                            {recMeta?.label}
                          </span>
                        </div>
                        <div className="text-sm font-bold">{ord.customer_name} • {ord.customer_phone}</div>
                        <div className="flex items-center justify-between text-xs text-slate-400">
                          <span>
                            Đã check-in: <strong className="text-white">{ord.checked_in_count}/{ord.quantity}</strong> (Còn {remaining})
                          </span>
                          <button
                            type="button"
                            disabled={remaining <= 0 || ord.ticket_status !== 'active' || ord.reconcile_status === 'cancelled'}
                            onClick={() => handleManualCheckIn(ord)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold inline-flex items-center gap-1"
                          >
                            <UserCheck className="w-3.5 h-3.5" /> Check-in 1 vé
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {searchResults.length === 0 && searchQuery && !searching && (
                    <div className="text-center text-xs text-slate-400 py-4">Không tìm thấy đơn nào khớp.</div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
