import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Loader2,
  MapPin,
  Ticket as TicketIcon,
} from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { useSettings } from '../contexts/SettingsContext';
import { supabase } from '../lib/supabase';
import { TicketLookupData } from '../types/database';
import { formatDateVN, formatVND } from '../lib/format';

export function TicketPage() {
  const { lookupToken } = useParams<{ lookupToken: string }>();
  const { settings } = useSettings();

  const [ticket, setTicket] = useState<TicketLookupData | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [copiedLink, setCopiedLink] = useState(false);
  const downloadingRef = useRef(false);

  useEffect(() => {
    const load = async () => {
      if (!lookupToken) {
        setLoading(false);
        return;
      }
      setLoading(true);
      const { data } = await supabase.rpc('lookup_ticket_safe', {
        p_lookup_token: lookupToken,
      });

      if (data?.ok) {
        setTicket(data as TicketLookupData);
        const url = await QRCode.toDataURL(data.qr_code_hash, {
          width: 480,
          margin: 2,
          color: { dark: '#0F172A', light: '#FFFFFF' },
        });
        setQrDataUrl(url);
      } else {
        setTicket(null);
      }
      setLoading(false);
    };
    load();
  }, [lookupToken]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore
    }
  };

  // Vẽ vé PNG độ phân giải cao bằng Canvas API (không phụ thuộc DOM screenshot)
  const handleDownloadPNG = async () => {
    if (!ticket || !qrDataUrl || downloadingRef.current) return;
    downloadingRef.current = true;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 900;
      canvas.height = 1280;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Nền trắng
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Header đỏ AFC
      ctx.fillStyle = settings.primary_color || '#D71920';
      ctx.fillRect(0, 0, canvas.width, 210);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 28px Inter, Arial, sans-serif';
      ctx.fillText(settings.site_name || 'AFC OFFLINE VIETNAM', 48, 64);

      ctx.font = '900 38px Inter, Arial, sans-serif';
      ctx.fillText(ticket.event_name.slice(0, 38), 48, 122);

      ctx.font = '600 24px Inter, Arial, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillText(ticket.match_name.slice(0, 48), 48, 168);

      // QR Code ở giữa
      const qrImg = new Image();
      await new Promise<void>((res, rej) => {
        qrImg.onload = () => res();
        qrImg.onerror = () => rej();
        qrImg.src = qrDataUrl;
      });
      ctx.drawImage(qrImg, 250, 250, 400, 400);

      ctx.fillStyle = '#64748B';
      ctx.font = '600 22px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`MÃ ĐƠN: ${ticket.order_code}`, 450, 685);
      ctx.textAlign = 'left';

      // Đường kẻ đứt
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 3;
      ctx.setLineDash([12, 10]);
      ctx.beginPath();
      ctx.moveTo(48, 725);
      ctx.lineTo(852, 725);
      ctx.stroke();
      ctx.setLineDash([]);

      // Thông tin chi tiết
      const rows: [string, string][] = [
        ['Khách hàng:', ticket.customer_name],
        ['Địa điểm:', ticket.location_name],
        ['Thời gian:', `${formatDateVN(ticket.event_date)} • ${ticket.event_time?.slice(0, 5)}`],
        ['Số lượng vé:', `${ticket.quantity} vé (Đã dùng: ${ticket.checked_in_count} | Còn lại: ${ticket.remaining_checkins})`],
        ['Tổng tiền:', formatVND(ticket.total_amount)],
      ];

      let y = 790;
      for (const [label, val] of rows) {
        ctx.fillStyle = '#64748B';
        ctx.font = '600 24px Inter, Arial, sans-serif';
        ctx.fillText(label, 52, y);

        ctx.fillStyle = '#0F172A';
        ctx.font = 'bold 26px Inter, Arial, sans-serif';
        ctx.fillText(val.slice(0, 44), 240, y);
        y += 66;
      }

      ctx.fillStyle = '#94A3B8';
      ctx.font = '500 20px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Xuất trình mã QR này cho nhân viên khi check-in tại địa điểm Offline', 450, 1210);

      const link = document.createElement('a');
      link.download = `Ve-AFC-${ticket.order_code}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } finally {
      downloadingRef.current = false;
    }
  };

  const getTicketStatusBadge = () => {
    if (!ticket) return null;
    if (ticket.ticket_status === 'cancelled' || ticket.reconcile_status === 'cancelled') {
      return <span className="px-3 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-800">Vé đã bị hủy</span>;
    }
    if (ticket.ticket_status === 'locked') {
      return <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800">Vé đang tạm khóa</span>;
    }
    if (ticket.remaining_checkins <= 0) {
      return <span className="px-3 py-1 rounded-full text-xs font-bold bg-slate-200 text-slate-700">Đã sử dụng hết</span>;
    }
    return <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">Hợp lệ • Sẵn sàng check-in</span>;
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-100">
      <Navbar />

      <main className="flex-1 max-w-lg w-full mx-auto px-4 py-6 sm:py-10">
        {loading ? (
          <div className="bg-white rounded-2xl p-12 text-center shadow-sm">
            <Loader2 className="w-8 h-8 animate-spin text-afc-red mx-auto mb-3" />
            <p className="text-slate-600 font-medium">Đang tải vé điện tử...</p>
          </div>
        ) : !ticket ? (
          <div className="bg-white rounded-2xl p-8 text-center shadow-sm space-y-4">
            <AlertTriangle className="w-12 h-12 text-amber-500 mx-auto" />
            <h1 className="text-xl font-bold text-slate-900">Không tìm thấy vé điện tử</h1>
            <p className="text-sm text-slate-600">Đường dẫn vé không hợp lệ hoặc không tồn tại.</p>
            <Link to="/lookup" className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl afc-gradient text-white font-semibold text-sm">
              Tra cứu lại vé
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex items-center gap-2.5 text-sm text-emerald-900">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>Đăng ký thành công! Vui lòng lưu ảnh vé hoặc đường dẫn này để check-in tại sự kiện.</span>
            </div>

            {/* THẺ VÉ ĐIỆN TỬ */}
            <div className="bg-white rounded-3xl overflow-hidden shadow-lg border border-slate-200">
              <div className="afc-gradient p-5 text-white">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-white/80">
                    {settings.site_name}
                  </span>
                  <TicketIcon className="w-5 h-5 text-white/90" />
                </div>
                <h1 className="text-xl font-black leading-tight">{ticket.event_name}</h1>
                <p className="text-sm text-white/90 font-semibold mt-0.5">{ticket.match_name}</p>
              </div>

              <div className="p-6 flex flex-col items-center border-b-2 border-dashed border-slate-200 relative">
                {qrDataUrl && (
                  <img
                    src={qrDataUrl}
                    alt="QR Vé điện tử"
                    className="w-56 h-56 rounded-2xl border border-slate-200 p-2 bg-white shadow-sm"
                  />
                )}
                <div className="mt-3 font-mono text-sm font-bold text-slate-800 tracking-wider">
                  {ticket.order_code}
                </div>
                <div className="mt-2">{getTicketStatusBadge()}</div>
              </div>

              <div className="p-5 sm:p-6 space-y-3 text-sm">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Họ và tên</span>
                  <span className="font-bold text-slate-900 text-right">{ticket.customer_name}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-afc-red" /> Địa điểm
                  </span>
                  <span className="font-bold text-slate-900 text-right">{ticket.location_name}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-afc-red" /> Ngày tổ chức
                  </span>
                  <span className="font-bold text-slate-900">{formatDateVN(ticket.event_date)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-afc-red" /> Giờ bắt đầu
                  </span>
                  <span className="font-bold text-slate-900">{ticket.event_time?.slice(0, 5)}</span>
                </div>

                <div className="pt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-center">
                  <div className="bg-slate-50 rounded-xl p-2.5">
                    <div className="text-[11px] text-slate-500">Đã đăng ký</div>
                    <div className="text-lg font-black text-slate-900">{ticket.quantity}</div>
                  </div>
                  <div className="bg-slate-50 rounded-xl p-2.5">
                    <div className="text-[11px] text-slate-500">Đã check-in</div>
                    <div className="text-lg font-black text-blue-600">{ticket.checked_in_count}</div>
                  </div>
                  <div className="bg-emerald-50 rounded-xl p-2.5">
                    <div className="text-[11px] text-emerald-700">Còn lại</div>
                    <div className="text-lg font-black text-emerald-700">{ticket.remaining_checkins}</div>
                  </div>
                </div>

                <div className="flex justify-between items-center pt-2 border-t border-slate-100">
                  <span className="text-slate-500">Tổng thanh toán</span>
                  <span className="text-lg font-black text-afc-red">{formatVND(ticket.total_amount)}</span>
                </div>
              </div>
            </div>

            {/* HÀNH ĐỘNG */}
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={handleDownloadPNG}
                className="py-3 px-4 rounded-xl afc-gradient text-white font-bold text-sm shadow flex items-center justify-center gap-2 hover:opacity-95"
              >
                <Download className="w-4 h-4" />
                <span>Tải vé PNG</span>
              </button>
              <button
                type="button"
                onClick={handleCopyLink}
                className="py-3 px-4 rounded-xl bg-white border border-slate-300 text-slate-800 font-bold text-sm flex items-center justify-center gap-2 hover:bg-slate-50"
              >
                {copiedLink ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                <span>{copiedLink ? 'Đã sao chép' : 'Lưu link vé'}</span>
              </button>
            </div>

            <div className="text-center pt-2">
              <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-afc-red">
                <ArrowLeft className="w-4 h-4" /> Quay về trang chủ
              </Link>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
