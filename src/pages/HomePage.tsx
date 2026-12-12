import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  ImagePlus,
  Loader2,
  MapPin,
  Phone,
  ShieldAlert,
  Ticket,
  Users,
} from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { useSettings } from '../contexts/SettingsContext';
import { invokeEdgeFunction, isSupabaseConfigured, supabase } from '../lib/supabase';
import { AFCEvent, EventLocation } from '../types/database';
import { EVENT_STATUS_META, formatBytes, formatDateVN, formatVND } from '../lib/format';
import { compressPaymentProof } from '../lib/imageCompression';

export function HomePage() {
  const { settings } = useSettings();
  const navigate = useNavigate();

  const [events, setEvents] = useState<AFCEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [selectedLocationId, setSelectedLocationId] = useState<string>('');
  const [quantity, setQuantity] = useState<number>(1);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerNote, setCustomerNote] = useState('');

  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreview, setProofPreview] = useState<string | null>(null);
  const [proofStats, setProofStats] = useState<{ original: number; compressed: number } | null>(null);
  const [compressing, setCompressing] = useState(false);

  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => crypto.randomUUID());
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadEvents = async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data } = await supabase
      .from('events')
      .select('*, event_locations(*)')
      .in('status', ['open', 'upcoming', 'sold_out', 'closed'])
      .order('event_date', { ascending: true });

    const list = (data as AFCEvent[]) || [];
    setEvents(list);
    if (list.length > 0 && !selectedEventId) {
      const firstOpen = list.find((e) => e.status === 'open') || list[0];
      setSelectedEventId(firstOpen.id);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadEvents();
  }, []);

  const selectedEvent = useMemo(
    () => events.find((e) => e.id === selectedEventId) || null,
    [events, selectedEventId]
  );

  const openLocations = useMemo(() => {
    if (!selectedEvent?.event_locations) return [];
    return selectedEvent.event_locations.filter((l) => l.is_open && l.remaining_tickets > 0);
  }, [selectedEvent]);

  useEffect(() => {
    if (openLocations.length > 0) {
      if (!openLocations.some((l) => l.id === selectedLocationId)) {
        setSelectedLocationId(openLocations[0].id);
        setQuantity(1);
      }
    } else {
      setSelectedLocationId('');
    }
  }, [openLocations, selectedLocationId]);

  const selectedLocation: EventLocation | null = useMemo(
    () => openLocations.find((l) => l.id === selectedLocationId) || null,
    [openLocations, selectedLocationId]
  );

  const maxAllowedQty = selectedLocation
    ? Math.min(10, selectedLocation.max_tickets_per_order, selectedLocation.remaining_tickets)
    : 1;

  useEffect(() => {
    if (quantity > maxAllowedQty) {
      setQuantity(Math.max(1, maxAllowedQty));
    }
  }, [maxAllowedQty, quantity]);

  const totalAmount = selectedLocation ? selectedLocation.ticket_price * quantity : 0;

  const suggestedTransferContent = useMemo(() => {
    const cleanPhone = customerPhone.replace(/\D/g, '') || 'SDT';
    const cleanName = customerName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9 ]/g, '')
      .trim()
      .toUpperCase()
      .slice(0, 18) || 'HO TEN';
    return `AFC ${cleanPhone} ${cleanName}`.trim();
  }, [customerPhone, customerName]);

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Fallback
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);

    const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type.toLowerCase())) {
      setErrorMsg('Chỉ hỗ trợ ảnh JPG, JPEG, PNG hoặc WEBP.');
      return;
    }

    setCompressing(true);
    try {
      const compressed = await compressPaymentProof(file);
      setProofFile(compressed);
      setProofStats({ original: file.size, compressed: compressed.size });
      if (proofPreview) URL.revokeObjectURL(proofPreview);
      setProofPreview(URL.createObjectURL(compressed));
    } catch {
      setErrorMsg('Không thể xử lý ảnh. Vui lòng thử lại với ảnh khác.');
    } finally {
      setCompressing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !selectedEvent || !selectedLocation) return;

    setErrorMsg(null);
    if (customerName.trim().length < 2) {
      setErrorMsg('Vui lòng nhập họ và tên đầy đủ.');
      return;
    }
    const digits = customerPhone.replace(/\D/g, '');
    if (digits.length < 9 || digits.length > 12) {
      setErrorMsg('Vui lòng nhập số điện thoại hợp lệ.');
      return;
    }
    if (!proofFile) {
      setErrorMsg('Vui lòng tải ảnh minh chứng chuyển khoản trước khi hoàn tất.');
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('idempotency_key', idempotencyKey);
      formData.append('event_id', selectedEvent.id);
      formData.append('location_id', selectedLocation.id);
      formData.append('customer_name', customerName.trim());
      formData.append('customer_phone', customerPhone.trim());
      formData.append('customer_note', customerNote.trim());
      formData.append('quantity', String(quantity));
      formData.append('transfer_content', suggestedTransferContent);
      formData.append('proof_file', proofFile);

      const res = await invokeEdgeFunction<{
        ok: boolean;
        lookup_token?: string;
        message?: string;
      }>('register-order', formData, true);

      if (!res.ok || !res.lookup_token) {
        setErrorMsg(res.message || 'Đăng ký không thành công. Vui lòng thử lại.');
        // Nếu lỗi do hết vé, tải lại số vé mới nhất & tạo idempotencyKey mới cho lần thử sau
        await loadEvents();
        setIdempotencyKey(crypto.randomUUID());
        return;
      }

      navigate(`/ticket/${res.lookup_token}`);
    } catch (err) {
      setErrorMsg((err as Error).message || 'Có lỗi kết nối. Vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
  };

  const bannerSrc = selectedEvent?.banner_url || settings.default_banner_url;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <Navbar />

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-5 sm:py-8 space-y-6">
        {!isSupabaseConfigured && (
          <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 text-sm text-amber-900 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <strong>Chưa cấu hình biến môi trường Supabase:</strong> Vui lòng tạo file <code>.env</code> từ <code>.env.example</code> để kết nối cơ sở dữ liệu.
            </div>
          </div>
        )}

        {loading ? (
          <div className="bg-white rounded-2xl p-12 text-center shadow-sm border border-slate-200">
            <Loader2 className="w-8 h-8 animate-spin text-afc-red mx-auto mb-3" />
            <p className="text-slate-600 font-medium">Đang tải thông tin sự kiện Offline AFC...</p>
          </div>
        ) : events.length === 0 ? (
          <div className="bg-white rounded-2xl p-10 text-center shadow-sm border border-slate-200">
            <Ticket className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <h2 className="text-lg font-bold text-slate-800">Hiện chưa có buổi Offline nào mở đăng ký</h2>
            <p className="text-sm text-slate-500 mt-1">Vui lòng quay lại sau hoặc liên hệ Ban Tổ Chức để biết thêm chi tiết.</p>
          </div>
        ) : (
          <>
            {/* Chọn sự kiện nếu có nhiều sự kiện */}
            {events.length > 1 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {events.map((ev) => {
                  const active = ev.id === selectedEventId;
                  const meta = EVENT_STATUS_META[ev.status] || EVENT_STATUS_META.upcoming;
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => setSelectedEventId(ev.id)}
                      className={`shrink-0 px-4 py-2.5 rounded-xl border text-left transition ${
                        active
                          ? 'border-afc-red bg-red-50/70 shadow-sm'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="text-xs font-bold text-slate-900">{ev.name}</div>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="text-xs text-slate-500">{formatDateVN(ev.event_date)}</span>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${meta.color}`}>
                          {meta.label}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {selectedEvent && (
              <>
                {/* BƯỚC 1: THÔNG TIN SỰ KIỆN */}
                <section className="bg-white rounded-2xl overflow-hidden shadow-sm border border-slate-200">
                  {bannerSrc ? (
                    <div className="aspect-[21/9] w-full bg-slate-900 relative overflow-hidden">
                      <img src={bannerSrc} alt={selectedEvent.name} className="w-full h-full object-cover" />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
                      <div className="absolute bottom-4 left-4 right-4 text-white">
                        <span className="inline-block px-2.5 py-1 rounded-full text-xs font-bold bg-afc-red mb-2">
                          {EVENT_STATUS_META[selectedEvent.status]?.label}
                        </span>
                        <h1 className="text-xl sm:text-3xl font-black tracking-tight">{selectedEvent.name}</h1>
                        <p className="text-sm sm:text-base text-white/90 font-semibold mt-0.5">{selectedEvent.match_name}</p>
                      </div>
                    </div>
                  ) : (
                    <div className="afc-gradient p-6 sm:p-8 text-white">
                      <span className="inline-block px-2.5 py-1 rounded-full text-xs font-bold bg-white/20 mb-2">
                        {EVENT_STATUS_META[selectedEvent.status]?.label}
                      </span>
                      <h1 className="text-2xl sm:text-3xl font-black">{selectedEvent.name}</h1>
                      <p className="text-base sm:text-lg text-white/90 font-semibold mt-1">{selectedEvent.match_name}</p>
                    </div>
                  )}

                  <div className="p-5 sm:p-6 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                      <div className="flex items-center gap-2.5 bg-slate-50 px-3.5 py-2.5 rounded-xl border border-slate-100">
                        <Calendar className="w-4 h-4 text-afc-red shrink-0" />
                        <span>
                          Ngày tổ chức: <strong className="text-slate-900">{formatDateVN(selectedEvent.event_date)}</strong>
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 bg-slate-50 px-3.5 py-2.5 rounded-xl border border-slate-100">
                        <Clock className="w-4 h-4 text-afc-red shrink-0" />
                        <span>
                          Giờ bắt đầu: <strong className="text-slate-900">{selectedEvent.event_time?.slice(0, 5)}</strong>
                        </span>
                      </div>
                    </div>

                    {(selectedEvent.announcement_title || selectedEvent.announcement_content) && (
                      <div className="bg-red-50/60 border border-red-100 rounded-xl p-4 space-y-1">
                        {selectedEvent.announcement_title && (
                          <h3 className="font-bold text-afc-red text-sm">{selectedEvent.announcement_title}</h3>
                        )}
                        {selectedEvent.announcement_content && (
                          <p className="text-sm text-slate-700 whitespace-pre-line">{selectedEvent.announcement_content}</p>
                        )}
                      </div>
                    )}

                    {selectedEvent.rules && (
                      <div className="text-xs sm:text-sm text-slate-600 bg-slate-50 rounded-xl p-4 border border-slate-100">
                        <div className="font-bold text-slate-800 flex items-center gap-1.5 mb-1">
                          <FileText className="w-4 h-4 text-slate-500" /> Quy định tham gia
                        </div>
                        <p className="whitespace-pre-line">{selectedEvent.rules}</p>
                      </div>
                    )}

                    {(selectedEvent.contact_info || settings.contact_phone) && (
                      <div className="text-xs sm:text-sm text-slate-600 flex items-center gap-2">
                        <Phone className="w-4 h-4 text-afc-red shrink-0" />
                        <span>Liên hệ BTC: <strong>{selectedEvent.contact_info || settings.contact_phone}</strong></span>
                      </div>
                    )}
                  </div>
                </section>

                {/* FORM ĐĂNG KÝ NẾU SỰ KIỆN ĐANG MỞ & CÒN ĐỊA ĐIỂM MỞ */}
                {selectedEvent.status !== 'open' || openLocations.length === 0 ? (
                  <div className="bg-white rounded-2xl p-6 text-center border border-slate-200 shadow-sm">
                    <ShieldAlert className="w-10 h-10 text-amber-500 mx-auto mb-2" />
                    <h2 className="text-lg font-bold text-slate-900">
                      {selectedEvent.status === 'sold_out' || openLocations.length === 0
                        ? 'Sự kiện đã hết vé hoặc tạm đóng đăng ký'
                        : 'Sự kiện hiện chưa mở đăng ký'}
                    </h2>
                    <p className="text-sm text-slate-600 mt-1">
                      Nếu bạn đã chuyển khoản nhưng chưa kịp hoàn tất đơn, vui lòng liên hệ QTV:{' '}
                      <strong>{selectedEvent.contact_info || settings.contact_phone || 'Ban Tổ Chức AFC'}</strong>.
                    </p>
                  </div>
                ) : (
                  <form onSubmit={handleSubmit} className="space-y-6">
                    {/* BƯỚC 2: CHỌN ĐỊA ĐIỂM & SỐ LƯỢNG VÉ */}
                    <section className="bg-white rounded-2xl p-5 sm:p-6 shadow-sm border border-slate-200 space-y-4">
                      <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-full afc-gradient text-white text-xs font-bold flex items-center justify-center">
                          1
                        </span>
                        <h2 className="text-lg font-bold text-slate-900">Chọn địa điểm & Số lượng vé</h2>
                      </div>

                      <div className="grid grid-cols-1 gap-3">
                        {openLocations.map((loc) => {
                          const isSelected = loc.id === selectedLocationId;
                          return (
                            <label
                              key={loc.id}
                              className={`block cursor-pointer rounded-xl border-2 p-4 transition ${
                                isSelected
                                  ? 'border-afc-red bg-red-50/40'
                                  : 'border-slate-200 hover:border-slate-300 bg-white'
                              }`}
                            >
                              <input
                                type="radio"
                                name="location"
                                value={loc.id}
                                checked={isSelected}
                                onChange={() => setSelectedLocationId(loc.id)}
                                className="sr-only"
                              />
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <div className="space-y-1">
                                  <div className="font-bold text-slate-900 flex items-center gap-2">
                                    <MapPin className="w-4 h-4 text-afc-red shrink-0" />
                                    <span>{loc.name}</span>
                                  </div>
                                  <p className="text-xs sm:text-sm text-slate-600">{loc.address}</p>
                                  {loc.note && <p className="text-xs text-slate-500 italic">{loc.note}</p>}
                                  {loc.google_maps_url && (
                                    <a
                                      href={loc.google_maps_url}
                                      target="_blank"
                                      rel="noreferrer"
                                      onClick={(ev) => ev.stopPropagation()}
                                      className="inline-block text-xs font-semibold text-blue-600 hover:underline"
                                    >
                                      Xem bản đồ Google Maps →
                                    </a>
                                  )}
                                </div>
                                <div className="sm:text-right shrink-0 flex sm:flex-col items-center sm:items-end justify-between border-t sm:border-t-0 pt-2 sm:pt-0 mt-2 sm:mt-0 border-slate-100">
                                  <div className="text-base sm:text-lg font-black text-afc-red">
                                    {formatVND(loc.ticket_price)}
                                    <span className="text-xs font-normal text-slate-500">/vé</span>
                                  </div>
                                  <div className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full">
                                    Còn {loc.remaining_tickets} vé
                                  </div>
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>

                      {selectedLocation && (
                        <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div>
                            <label className="block text-sm font-semibold text-slate-700 mb-1">
                              Số lượng vé (tối đa {maxAllowedQty} vé/đơn)
                            </label>
                            <div className="inline-flex items-center border border-slate-300 rounded-xl overflow-hidden bg-white">
                              <button
                                type="button"
                                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                                className="w-11 h-10 font-bold text-lg text-slate-700 hover:bg-slate-100"
                              >
                                -
                              </button>
                              <span className="w-12 text-center font-bold text-slate-900">{quantity}</span>
                              <button
                                type="button"
                                onClick={() => setQuantity((q) => Math.min(maxAllowedQty, q + 1))}
                                className="w-11 h-10 font-bold text-lg text-slate-700 hover:bg-slate-100"
                              >
                                +
                              </button>
                            </div>
                          </div>

                          <div className="bg-slate-900 text-white px-5 py-3 rounded-xl flex items-center justify-between sm:block sm:text-right">
                            <div className="text-xs text-slate-300">Tổng tiền thanh toán</div>
                            <div className="text-xl font-black text-amber-400">{formatVND(totalAmount)}</div>
                          </div>
                        </div>
                      )}
                    </section>

                    {/* BƯỚC 3: THÔNG TIN KHÁCH HÀNG */}
                    <section className="bg-white rounded-2xl p-5 sm:p-6 shadow-sm border border-slate-200 space-y-4">
                      <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-full afc-gradient text-white text-xs font-bold flex items-center justify-center">
                          2
                        </span>
                        <h2 className="text-lg font-bold text-slate-900">Thông tin người đăng ký</h2>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-sm font-semibold text-slate-700 mb-1">
                            Họ và tên <span className="text-afc-red">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            value={customerName}
                            onChange={(e) => setCustomerName(e.target.value)}
                            placeholder="Nguyễn Văn A"
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-afc-red focus:border-afc-red outline-none text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-semibold text-slate-700 mb-1">
                            Số điện thoại <span className="text-afc-red">*</span>
                          </label>
                          <input
                            type="tel"
                            required
                            value={customerPhone}
                            onChange={(e) => setCustomerPhone(e.target.value)}
                            placeholder="0912345678"
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-afc-red focus:border-afc-red outline-none text-sm"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-1">
                          Ghi chú (không bắt buộc)
                        </label>
                        <input
                          type="text"
                          value={customerNote}
                          onChange={(e) => setCustomerNote(e.target.value)}
                          placeholder="Ví dụ: Đi cùng nhóm bạn, cần hỗ trợ chỗ ngồi..."
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-afc-red focus:border-afc-red outline-none text-sm"
                        />
                      </div>
                    </section>

                    {/* BƯỚC 4: CHUYỂN KHOẢN QR & TẢI ẢNH MINH CHỨNG */}
                    <section className="bg-white rounded-2xl p-5 sm:p-6 shadow-sm border border-slate-200 space-y-5">
                      <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-full afc-gradient text-white text-xs font-bold flex items-center justify-center">
                          3
                        </span>
                        <h2 className="text-lg font-bold text-slate-900">Thanh toán chuyển khoản & Tải ảnh minh chứng</h2>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-center bg-slate-50 p-4 rounded-xl border border-slate-200">
                        <div className="flex flex-col items-center justify-center">
                          {settings.bank_qr_url ? (
                            <img
                              src={settings.bank_qr_url}
                              alt="Mã QR Ngân hàng"
                              className="w-56 h-56 object-contain rounded-xl border border-slate-200 bg-white p-2 shadow-sm"
                            />
                          ) : (
                            <div className="w-56 h-56 rounded-xl border-2 border-dashed border-slate-300 flex items-center justify-center text-xs text-slate-400 text-center p-4">
                              QTV chưa tải lên mã QR ngân hàng
                            </div>
                          )}
                          <span className="text-xs text-slate-500 mt-2">Quét mã QR bằng ứng dụng ngân hàng</span>
                        </div>

                        <div className="space-y-2.5 text-sm">
                          <div>
                            <div className="text-xs text-slate-500">Ngân hàng</div>
                            <div className="font-bold text-slate-900">{settings.bank_name || 'Chưa cấu hình'}</div>
                          </div>
                          <div>
                            <div className="text-xs text-slate-500">Chủ tài khoản</div>
                            <div className="font-bold text-slate-900">{settings.bank_account_name || 'Chưa cấu hình'}</div>
                          </div>
                          <div className="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-lg border border-slate-200">
                            <div>
                              <div className="text-[11px] text-slate-500">Số tài khoản</div>
                              <div className="font-bold text-slate-900 font-mono">{settings.bank_account_number || '---'}</div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopy(settings.bank_account_number, 'acc')}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold flex items-center gap-1"
                            >
                              {copiedKey === 'acc' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                              <span>{copiedKey === 'acc' ? 'Đã chép' : 'Chép'}</span>
                            </button>
                          </div>

                          <div className="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-lg border border-slate-200">
                            <div>
                              <div className="text-[11px] text-slate-500">Số tiền cần chuyển</div>
                              <div className="font-black text-afc-red">{formatVND(totalAmount)}</div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopy(String(totalAmount), 'amt')}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold flex items-center gap-1"
                            >
                              {copiedKey === 'amt' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                              <span>{copiedKey === 'amt' ? 'Đã chép' : 'Chép'}</span>
                            </button>
                          </div>

                          <div className="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-lg border border-slate-200">
                            <div className="min-w-0">
                              <div className="text-[11px] text-slate-500">Nội dung chuyển khoản</div>
                              <div className="font-bold text-slate-900 truncate font-mono text-xs">{suggestedTransferContent}</div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopy(suggestedTransferContent, 'note')}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold flex items-center gap-1 shrink-0"
                            >
                              {copiedKey === 'note' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                              <span>{copiedKey === 'note' ? 'Đã chép' : 'Chép'}</span>
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Upload ảnh minh chứng */}
                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-2">
                          Tải ảnh minh chứng chuyển khoản <span className="text-afc-red">*</span>
                        </label>
                        <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 hover:border-afc-red rounded-xl p-5 cursor-pointer bg-slate-50/70 transition">
                          <input
                            type="file"
                            accept="image/jpeg,image/jpg,image/png,image/webp"
                            onChange={handleFileChange}
                            className="hidden"
                          />
                          {compressing ? (
                            <div className="flex items-center gap-2 text-sm text-slate-600">
                              <Loader2 className="w-5 h-5 animate-spin text-afc-red" />
                              <span>Đang tối ưu dung lượng ảnh...</span>
                            </div>
                          ) : proofPreview ? (
                            <div className="flex flex-col items-center gap-2">
                              <img src={proofPreview} alt="Xem trước minh chứng" className="max-h-56 rounded-lg shadow border border-slate-200" />
                              <div className="text-xs text-emerald-700 font-semibold flex items-center gap-1">
                                <CheckCircle2 className="w-4 h-4" />
                                Đã sẵn sàng ({proofStats ? `${formatBytes(proofStats.original)} → ${formatBytes(proofStats.compressed)}` : ''}) — Bấm để đổi ảnh
                              </div>
                            </div>
                          ) : (
                            <div className="text-center space-y-1">
                              <ImagePlus className="w-8 h-8 text-slate-400 mx-auto" />
                              <div className="text-sm font-semibold text-slate-700">Chọn ảnh chụp màn hình chuyển khoản</div>
                              <div className="text-xs text-slate-500">Hỗ trợ JPG, PNG, WEBP (tự động nén nhẹ để tải nhanh)</div>
                            </div>
                          )}
                        </label>
                      </div>

                      {errorMsg && (
                        <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-xl text-sm flex items-start gap-2">
                          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                          <span>{errorMsg}</span>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={submitting || compressing}
                        className="w-full py-4 rounded-xl afc-gradient text-white font-extrabold text-base shadow-lg hover:opacity-95 disabled:opacity-60 transition flex items-center justify-center gap-2"
                      >
                        {submitting ? (
                          <>
                            <Loader2 className="w-5 h-5 animate-spin" />
                            <span>Đang xử lý & cấp vé QR...</span>
                          </>
                        ) : (
                          <>
                            <Users className="w-5 h-5" />
                            <span>Hoàn tất đăng ký & Nhận vé QR ({formatVND(totalAmount)})</span>
                          </>
                        )}
                      </button>
                    </section>
                  </form>
                )}
              </>
            )}
          </>
        )}
      </main>

      <footer className="bg-white border-t border-slate-200 py-5 text-center text-xs text-slate-500">
        © {new Date().getFullYear()} {settings.site_name}. Hệ thống đăng ký vé Offline AFC.
      </footer>
    </div>
  );
}
