import * as XLSX from 'xlsx';

export function formatVND(amount: number | string | null | undefined): string {
  const num = Number(amount || 0);
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(num);
}

export function formatDateVN(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
}

export function formatDateTimeVN(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}

export function normalizeVNPhone(raw: string): string {
  let clean = raw.replace(/[^0-9+]/g, '');
  if (clean.startsWith('+84')) clean = '0' + clean.slice(3);
  else if (clean.startsWith('84') && clean.length >= 10) clean = '0' + clean.slice(2);
  return clean;
}

export function exportToExcel(rows: Record<string, unknown>[], fileName: string, sheetName = 'Data') {
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  XLSX.writeFile(wb, `${fileName}.xlsx`);
}

export function exportToCSV(rows: Record<string, unknown>[], fileName: string) {
  const ws = XLSX.utils.json_to_sheet(rows);
  const csv = '\uFEFF' + XLSX.utils.sheet_to_csv(ws);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${fileName}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// Âm thanh check-in bằng Web Audio API (không cần file mp3, 0KB storage)
export function playCheckInSound(success: boolean) {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (success) {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.25, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.28);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.28);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, ctx.currentTime);
      osc.frequency.setValueAtTime(160, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.28, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.35);
    }
  } catch {
    // Bỏ qua nếu trình duyệt chặn audio
  }
}

export const EVENT_STATUS_META: Record<string, { label: string; color: string }> = {
  upcoming: { label: 'Chưa mở đăng ký', color: 'bg-slate-100 text-slate-700' },
  open: { label: 'Đang mở đăng ký', color: 'bg-emerald-100 text-emerald-800' },
  sold_out: { label: 'Hết vé', color: 'bg-amber-100 text-amber-800' },
  closed: { label: 'Đã đóng đăng ký', color: 'bg-rose-100 text-rose-800' },
  ended: { label: 'Đã kết thúc', color: 'bg-slate-200 text-slate-700' },
  archived: { label: 'Đã lưu trữ', color: 'bg-slate-300 text-slate-800' },
};

export const RECONCILE_STATUS_META: Record<string, { label: string; color: string }> = {
  pending: { label: 'Chưa đối soát', color: 'bg-slate-100 text-slate-700' },
  paid: { label: 'Đã nhận tiền', color: 'bg-emerald-100 text-emerald-800' },
  need_check: { label: 'Cần kiểm tra lại', color: 'bg-amber-100 text-amber-800' },
  cancelled: { label: 'Đã hủy đơn', color: 'bg-rose-100 text-rose-800' },
};
