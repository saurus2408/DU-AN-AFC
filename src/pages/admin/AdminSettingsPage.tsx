import React, { useEffect, useState } from 'react';
import { RefreshCw, Save, Upload } from 'lucide-react';
import { useSettings } from '../../contexts/SettingsContext';
import { invokeEdgeFunction, supabase } from '../../lib/supabase';

export function AdminSettingsPage() {
  const { settings, refreshSettings } = useSettings();
  const [form, setForm] = useState(settings);
  const [serviceAccountJson, setServiceAccountJson] = useState('');
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [queueStats, setQueueStats] = useState({ pending: 0, failed: 0 });

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const loadQueueStats = async () => {
    const [p, f] = await Promise.all([
      supabase.from('sheets_sync_queue').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.from('sheets_sync_queue').select('id', { count: 'exact', head: true }).eq('status', 'failed'),
    ]);
    setQueueStats({ pending: p.count || 0, failed: f.count || 0 });
  };

  useEffect(() => {
    loadQueueStats();
  }, []);

  const uploadPublicAsset = async (file: File, folder: string): Promise<string | null> => {
    const ext = file.name.split('.').pop() || 'png';
    const path = `${folder}/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from('public-assets').upload(path, file, { upsert: true });
    if (error) {
      alert('Lỗi upload ảnh: ' + error.message);
      return null;
    }
    const { data } = supabase.storage.from('public-assets').getPublicUrl(path);
    return data.publicUrl;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const { error } = await supabase
      .from('system_settings')
      .update({
        site_name: form.site_name,
        site_subtitle: form.site_subtitle,
        logo_url: form.logo_url,
        default_banner_url: form.default_banner_url,
        primary_color: form.primary_color,
        secondary_color: form.secondary_color,
        contact_phone: form.contact_phone,
        contact_zalo: form.contact_zalo,
        contact_facebook: form.contact_facebook,
        contact_email: form.contact_email,
        bank_name: form.bank_name,
        bank_account_name: form.bank_account_name,
        bank_account_number: form.bank_account_number,
        bank_qr_url: form.bank_qr_url,
        google_sheet_id: form.google_sheet_id,
        google_sheets_enabled: form.google_sheets_enabled,
      })
      .eq('id', 1);

    if (serviceAccountJson.trim()) {
      const res = await invokeEdgeFunction<{ ok: boolean; message?: string }>('sync-google-sheets', {
        action: 'save_credentials',
        service_account_json: serviceAccountJson.trim(),
      });
      if (!res.ok) alert('Lỗi lưu Google Service Account: ' + res.message);
      else setServiceAccountJson('');
    }

    setSaving(false);
    if (error) alert(error.message);
    else {
      await refreshSettings();
      alert('Đã lưu cài đặt hệ thống!');
    }
  };

  const handleSyncNow = async (fullSync = false) => {
    setSyncing(true);
    try {
      const res = await invokeEdgeFunction<{ ok: boolean; processed?: number; failed?: number; message?: string }>(
        'sync-google-sheets',
        { action: fullSync ? 'full_sync' : 'process_queue' }
      );
      await loadQueueStats();
      if (!res.ok) alert('Lỗi đồng bộ: ' + res.message);
      else alert(`Đồng bộ hoàn tất! Thành công: ${res.processed ?? 0}, Lỗi: ${res.failed ?? 0}`);
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-6 max-w-4xl">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-black text-slate-900">Cài đặt Hệ thống</h1>
        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2.5 rounded-xl afc-gradient text-white font-bold text-sm inline-flex items-center gap-2 shadow"
        >
          <Save className="w-4 h-4" /> {saving ? 'Đang lưu...' : 'Lưu tất cả'}
        </button>
      </div>

      {/* Thương hiệu & Giao diện */}
      <section className="bg-white rounded-2xl p-5 border border-slate-200 space-y-4 text-sm">
        <h2 className="font-bold text-base text-slate-900">1. Thương hiệu & Giao diện</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-semibold mb-1">Tên Website / Hội CĐV</label>
            <input value={form.site_name} onChange={(e) => setForm({ ...form, site_name: e.target.value })} className="w-full border border-slate-300 rounded-xl px-3 py-2" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Mô tả ngắn</label>
            <input value={form.site_subtitle} onChange={(e) => setForm({ ...form, site_subtitle: e.target.value })} className="w-full border border-slate-300 rounded-xl px-3 py-2" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Màu chủ đạo (Đỏ AFC)</label>
            <input type="color" value={form.primary_color} onChange={(e) => setForm({ ...form, primary_color: e.target.value })} className="h-10 w-24 border border-slate-300 rounded-lg" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Màu phụ</label>
            <input type="color" value={form.secondary_color} onChange={(e) => setForm({ ...form, secondary_color: e.target.value })} className="h-10 w-24 border border-slate-300 rounded-lg" />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-semibold mb-1">Logo AFC</label>
            <div className="flex items-center gap-2">
              <input value={form.logo_url || ''} onChange={(e) => setForm({ ...form, logo_url: e.target.value })} placeholder="URL Logo..." className="flex-1 border border-slate-300 rounded-xl px-3 py-2" />
              <label className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 cursor-pointer inline-flex items-center gap-1 font-semibold">
                <Upload className="w-4 h-4" /> Tải
                <input type="file" accept="image/*" className="hidden" onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    const url = await uploadPublicAsset(f, 'logos');
                    if (url) setForm({ ...form, logo_url: url });
                  }
                }} />
              </label>
            </div>
          </div>

          <div>
            <label className="block font-semibold mb-1">Banner mặc định</label>
            <div className="flex items-center gap-2">
              <input value={form.default_banner_url || ''} onChange={(e) => setForm({ ...form, default_banner_url: e.target.value })} placeholder="URL Banner..." className="flex-1 border border-slate-300 rounded-xl px-3 py-2" />
              <label className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 cursor-pointer inline-flex items-center gap-1 font-semibold">
                <Upload className="w-4 h-4" /> Tải
                <input type="file" accept="image/*" className="hidden" onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    const url = await uploadPublicAsset(f, 'banners');
                    if (url) setForm({ ...form, default_banner_url: url });
                  }
                }} />
              </label>
            </div>
          </div>
        </div>
      </section>

      {/* Thông tin ngân hàng & QR */}
      <section className="bg-white rounded-2xl p-5 border border-slate-200 space-y-4 text-sm">
        <h2 className="font-bold text-base text-slate-900">2. Tài khoản Ngân hàng & Mã QR cố định</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block font-semibold mb-1">Tên ngân hàng</label>
            <input value={form.bank_name} onChange={(e) => setForm({ ...form, bank_name: e.target.value })} placeholder="VD: Vietcombank / MB Bank" className="w-full border border-slate-300 rounded-xl px-3 py-2" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Chủ tài khoản</label>
            <input value={form.bank_account_name} onChange={(e) => setForm({ ...form, bank_account_name: e.target.value })} placeholder="NGUYEN VAN A" className="w-full border border-slate-300 rounded-xl px-3 py-2" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Số tài khoản</label>
            <input value={form.bank_account_number} onChange={(e) => setForm({ ...form, bank_account_number: e.target.value })} className="w-full border border-slate-300 rounded-xl px-3 py-2 font-mono" />
          </div>
        </div>

        <div>
          <label className="block font-semibold mb-1">Ảnh mã QR ngân hàng cố định</label>
          <div className="flex items-center gap-3">
            <input value={form.bank_qr_url || ''} onChange={(e) => setForm({ ...form, bank_qr_url: e.target.value })} placeholder="URL ảnh QR..." className="flex-1 border border-slate-300 rounded-xl px-3 py-2" />
            <label className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 cursor-pointer inline-flex items-center gap-1 font-semibold">
              <Upload className="w-4 h-4" /> Tải ảnh QR
              <input type="file" accept="image/*" className="hidden" onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) {
                  const url = await uploadPublicAsset(f, 'bank-qr');
                  if (url) setForm({ ...form, bank_qr_url: url });
                }
              }} />
            </label>
          </div>
          {form.bank_qr_url && <img src={form.bank_qr_url} alt="Bank QR" className="mt-3 h-36 rounded-xl border border-slate-200 p-1" />}
        </div>
      </section>

      {/* Liên hệ */}
      <section className="bg-white rounded-2xl p-5 border border-slate-200 space-y-4 text-sm">
        <h2 className="font-bold text-base text-slate-900">3. Thông tin liên hệ QTV</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-semibold mb-1">Số điện thoại / Hotline</label>
            <input value={form.contact_phone} onChange={(e) => setForm({ ...form, contact_phone: e.target.value })} className="w-full border border-slate-300 rounded-xl px-3 py-2" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Zalo / Facebook</label>
            <input value={form.contact_zalo} onChange={(e) => setForm({ ...form, contact_zalo: e.target.value })} className="w-full border border-slate-300 rounded-xl px-3 py-2" />
          </div>
        </div>
      </section>

      {/* Google Sheets */}
      <section className="bg-white rounded-2xl p-5 border border-slate-200 space-y-4 text-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="font-bold text-base text-slate-900">4. Kết nối Google Sheets tự động</h2>
          <div className="text-xs text-slate-500">
            Hàng đợi: <strong>{queueStats.pending}</strong> chờ • <strong className="text-rose-600">{queueStats.failed}</strong> lỗi
          </div>
        </div>

        <label className="flex items-center gap-2 font-semibold">
          <input
            type="checkbox"
            checked={form.google_sheets_enabled}
            onChange={(e) => setForm({ ...form, google_sheets_enabled: e.target.checked })}
          />
          <span>Bật tự động đồng bộ sang Google Sheets</span>
        </label>

        <div>
          <label className="block font-semibold mb-1">Google Spreadsheet ID</label>
          <input
            value={form.google_sheet_id}
            onChange={(e) => setForm({ ...form, google_sheet_id: e.target.value })}
            placeholder="Lấy từ URL: docs.google.com/spreadsheets/d/<SHEET_ID>/edit"
            className="w-full border border-slate-300 rounded-xl px-3 py-2 font-mono text-xs"
          />
        </div>

        <div>
          <label className="block font-semibold mb-1">
            Google Service Account JSON (Chỉ dán khi muốn cập nhật khóa mới — được mã hóa lưu tại máy chủ)
          </label>
          <textarea
            rows={4}
            value={serviceAccountJson}
            onChange={(e) => setServiceAccountJson(e.target.value)}
            placeholder='{"type":"service_account","client_email":"...","private_key":"-----BEGIN PRIVATE KEY-----..."}'
            className="w-full border border-slate-300 rounded-xl px-3 py-2 font-mono text-xs"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={syncing}
            onClick={() => handleSyncNow(false)}
            className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold text-xs inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} /> Xử lý hàng đợi ngay
          </button>
          <button
            type="button"
            disabled={syncing}
            onClick={() => handleSyncNow(true)}
            className="px-4 py-2 rounded-xl bg-slate-800 text-white font-bold text-xs inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} /> Đồng bộ toàn bộ 5 Sheets
          </button>
        </div>
      </section>
    </form>
  );
}
