import React, { useEffect, useState } from 'react';
import {
  Copy,
  Edit3,
  MapPin,
  Plus,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { AFCEvent, EventLocation, EventStatus } from '../../types/database';
import { EVENT_STATUS_META, formatDateVN, formatVND } from '../../lib/format';

export function AdminEventsPage() {
  const [events, setEvents] = useState<AFCEvent[]>([]);
  const [loading, setLoading] = useState(true);

  const [showEventModal, setShowEventModal] = useState(false);
  const [editingEvent, setEditingEvent] = useState<Partial<AFCEvent> | null>(null);
  const [savingEvent, setSavingEvent] = useState(false);

  const [showLocModal, setShowLocModal] = useState(false);
  const [editingLoc, setEditingLoc] = useState<Partial<EventLocation> & { _oldTotal?: number } | null>(null);
  const [savingLoc, setSavingLoc] = useState(false);

  const loadEvents = async () => {
    setLoading(true);
    const { data } = await supabase
      .from('events')
      .select('*, event_locations(*)')
      .order('event_date', { ascending: false });
    setEvents((data as AFCEvent[]) || []);
    setLoading(false);
  };

  useEffect(() => {
    loadEvents();
  }, []);

  const openNewEvent = () => {
    setEditingEvent({
      name: '',
      match_name: '',
      event_date: new Date().toISOString().slice(0, 10),
      event_time: '19:30',
      announcement_title: '',
      announcement_content: '',
      contact_info: '',
      rules: '',
      status: 'upcoming',
      banner_url: '',
      reg_open_at: null,
      reg_close_at: null,
    });
    setShowEventModal(true);
  };

  const handleUploadBanner = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingEvent) return;
    const ext = file.name.split('.').pop() || 'jpg';
    const path = `banners/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from('public-assets').upload(path, file, { upsert: true });
    if (error) {
      alert('Lỗi upload banner: ' + error.message);
      return;
    }
    const { data } = supabase.storage.from('public-assets').getPublicUrl(path);
    setEditingEvent({ ...editingEvent, banner_url: data.publicUrl });
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEvent) return;
    setSavingEvent(true);

    const payload = {
      name: editingEvent.name,
      match_name: editingEvent.match_name,
      banner_url: editingEvent.banner_url || null,
      event_date: editingEvent.event_date,
      event_time: editingEvent.event_time,
      announcement_title: editingEvent.announcement_title || '',
      announcement_content: editingEvent.announcement_content || '',
      contact_info: editingEvent.contact_info || '',
      rules: editingEvent.rules || '',
      reg_open_at: editingEvent.reg_open_at || null,
      reg_close_at: editingEvent.reg_close_at || null,
      status: editingEvent.status || 'upcoming',
      ended_at: editingEvent.status === 'ended' ? new Date().toISOString() : editingEvent.ended_at || null,
    };

    if (editingEvent.id) {
      await supabase.from('events').update(payload).eq('id', editingEvent.id);
    } else {
      await supabase.from('events').insert(payload);
    }

    setSavingEvent(false);
    setShowEventModal(false);
    loadEvents();
  };

  const handleCloneEvent = async (ev: AFCEvent) => {
    const newName = window.prompt('Nhập tên sự kiện mới:', `${ev.name} (Mới)`);
    if (!newName) return;
    const newMatch = window.prompt('Nhập tên trận đấu mới:', ev.match_name) || ev.match_name;
    const { error } = await supabase.rpc('admin_clone_event', {
      p_source_event_id: ev.id,
      p_new_name: newName,
      p_new_match_name: newMatch,
      p_new_date: new Date().toISOString().slice(0, 10),
      p_new_time: ev.event_time,
    });
    if (error) alert(error.message);
    else loadEvents();
  };

  const handleQuickStatus = async (evId: string, status: EventStatus) => {
    const update: Record<string, unknown> = { status };
    if (status === 'ended') update.ended_at = new Date().toISOString();
    await supabase.from('events').update(update).eq('id', evId);
    loadEvents();
  };

  const openNewLocation = (eventId: string) => {
    setEditingLoc({
      event_id: eventId,
      name: '',
      address: '',
      google_maps_url: '',
      note: '',
      ticket_price: 50000,
      total_tickets: 100,
      remaining_tickets: 100,
      max_tickets_per_order: 10,
      is_open: true,
      _oldTotal: 0,
    });
    setShowLocModal(true);
  };

  const openEditLocation = (loc: EventLocation) => {
    setEditingLoc({ ...loc, _oldTotal: loc.total_tickets });
    setShowLocModal(true);
  };

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLoc || !editingLoc.event_id) return;
    setSavingLoc(true);

    const newTotal = Number(editingLoc.total_tickets || 0);
    const oldTotal = Number(editingLoc._oldTotal || 0);
    const diff = newTotal - oldTotal;
    const newRemaining = editingLoc.id
      ? Math.max(0, Number(editingLoc.remaining_tickets || 0) + diff)
      : newTotal;

    const payload = {
      event_id: editingLoc.event_id,
      name: editingLoc.name,
      address: editingLoc.address,
      google_maps_url: editingLoc.google_maps_url || '',
      note: editingLoc.note || '',
      ticket_price: Number(editingLoc.ticket_price || 0),
      total_tickets: newTotal,
      remaining_tickets: newRemaining,
      max_tickets_per_order: Math.min(10, Math.max(1, Number(editingLoc.max_tickets_per_order || 10))),
      is_open: Boolean(editingLoc.is_open),
    };

    if (editingLoc.id) {
      await supabase.from('event_locations').update(payload).eq('id', editingLoc.id);
    } else {
      await supabase.from('event_locations').insert(payload);
    }

    setSavingLoc(false);
    setShowLocModal(false);
    loadEvents();
  };

  const toggleLocationOpen = async (loc: EventLocation) => {
    await supabase.from('event_locations').update({ is_open: !loc.is_open }).eq('id', loc.id);
    loadEvents();
  };

  const deleteLocation = async (loc: EventLocation) => {
    if (!window.confirm(`Xóa địa điểm "${loc.name}"? (Chỉ xóa được nếu chưa có đơn hàng)`)) return;
    const { error } = await supabase.from('event_locations').delete().eq('id', loc.id);
    if (error) alert('Không thể xóa địa điểm đã có đơn hàng.');
    else loadEvents();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-2xl font-black text-slate-900">Quản lý Sự kiện & Địa điểm</h1>
        <button
          onClick={openNewEvent}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl afc-gradient text-white font-bold text-sm shadow"
        >
          <Plus className="w-4 h-4" /> Tạo sự kiện mới
        </button>
      </div>

      {loading ? (
        <div className="py-12 text-center text-slate-500">Đang tải danh sách sự kiện...</div>
      ) : events.length === 0 ? (
        <div className="bg-white rounded-2xl p-10 text-center border border-slate-200 text-slate-500">
          Chưa có sự kiện nào. Hãy bấm "Tạo sự kiện mới".
        </div>
      ) : (
        <div className="space-y-5">
          {events.map((ev) => {
            const meta = EVENT_STATUS_META[ev.status] || EVENT_STATUS_META.upcoming;
            return (
              <div key={ev.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-5 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-lg font-black text-slate-900">{ev.name}</h2>
                      <span className={`text-xs px-2.5 py-0.5 rounded-full font-bold ${meta.color}`}>
                        {meta.label}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-afc-red">{ev.match_name}</div>
                    <div className="text-xs text-slate-500">
                      Ngày tổ chức: <strong>{formatDateVN(ev.event_date)}</strong> • Giờ: <strong>{ev.event_time?.slice(0, 5)}</strong>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={ev.status}
                      onChange={(e) => handleQuickStatus(ev.id, e.target.value as EventStatus)}
                      className="text-xs font-semibold border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                    >
                      <option value="upcoming">Chưa mở đăng ký</option>
                      <option value="open">Đang mở đăng ký</option>
                      <option value="sold_out">Hết vé</option>
                      <option value="closed">Đã đóng đăng ký</option>
                      <option value="ended">Đã kết thúc</option>
                      <option value="archived">Đã lưu trữ</option>
                    </select>

                    <button
                      onClick={() => {
                        setEditingEvent(ev);
                        setShowEventModal(true);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Sửa
                    </button>

                    <button
                      onClick={() => handleCloneEvent(ev)}
                      className="px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Copy className="w-3.5 h-3.5" /> Sao chép
                    </button>

                    <button
                      onClick={() => openNewLocation(ev.id)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" /> Thêm địa điểm
                    </button>
                  </div>
                </div>

                {/* Danh sách địa điểm */}
                <div className="p-4 bg-slate-50/70">
                  {!ev.event_locations || ev.event_locations.length === 0 ? (
                    <div className="text-xs text-slate-500 text-center py-3">
                      Chưa có địa điểm nào. Bấm "Thêm địa điểm" để mở bán vé.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {ev.event_locations.map((loc) => (
                        <div key={loc.id} className="bg-white rounded-xl p-4 border border-slate-200 flex flex-col justify-between gap-3">
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <div className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                                <MapPin className="w-4 h-4 text-afc-red shrink-0" />
                                <span>{loc.name}</span>
                              </div>
                              <button
                                onClick={() => toggleLocationOpen(loc)}
                                className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
                                  loc.is_open ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {loc.is_open ? 'Đang mở' : 'Đang đóng'}
                              </button>
                            </div>
                            <div className="text-xs text-slate-500 mt-1">{loc.address}</div>
                          </div>

                          <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                            <div>
                              Giá: <strong className="text-afc-red">{formatVND(loc.ticket_price)}</strong> • Còn{' '}
                              <strong>{loc.remaining_tickets}/{loc.total_tickets}</strong> vé (Max {loc.max_tickets_per_order}/đơn)
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => openEditLocation(loc)}
                                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600"
                                title="Sửa địa điểm"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => deleteLocation(loc)}
                                className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600"
                                title="Xóa địa điểm"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL SỰ KIỆN */}
      {showEventModal && editingEvent && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEvent}
            className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-black text-slate-900">
                {editingEvent.id ? 'Chỉnh sửa sự kiện' : 'Tạo sự kiện mới'}
              </h3>
              <button type="button" onClick={() => setShowEventModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <label className="block font-semibold mb-1">Tên sự kiện *</label>
                <input
                  required
                  value={editingEvent.name || ''}
                  onChange={(e) => setEditingEvent({ ...editingEvent, name: e.target.value })}
                  placeholder="Offline Cổ vũ Việt Nam vs Thái Lan"
                  className="w-full border border-slate-300 rounded-xl px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Tên trận đấu *</label>
                <input
                  required
                  value={editingEvent.match_name || ''}
                  onChange={(e) => setEditingEvent({ ...editingEvent, match_name: e.target.value })}
                  placeholder="ASEAN Cup 2026 - Chung kết lượt về"
                  className="w-full border border-slate-300 rounded-xl px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Ngày tổ chức *</label>
                <input
                  type="date"
                  required
                  value={editingEvent.event_date || ''}
                  onChange={(e) => setEditingEvent({ ...editingEvent, event_date: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Giờ tổ chức *</label>
                <input
                  type="time"
                  required
                  value={editingEvent.event_time?.slice(0, 5) || '19:30'}
                  onChange={(e) => setEditingEvent({ ...editingEvent, event_time: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2"
                />
              </div>
            </div>

            <div className="text-sm">
              <label className="block font-semibold mb-1">Banner sự kiện</label>
              <div className="flex items-center gap-3">
                <input
                  value={editingEvent.banner_url || ''}
                  onChange={(e) => setEditingEvent({ ...editingEvent, banner_url: e.target.value })}
                  placeholder="URL ảnh hoặc tải lên..."
                  className="flex-1 border border-slate-300 rounded-xl px-3 py-2"
                />
                <label className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 cursor-pointer font-semibold inline-flex items-center gap-1.5">
                  <Upload className="w-4 h-4" /> Tải ảnh
                  <input type="file" accept="image/*" onChange={handleUploadBanner} className="hidden" />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <label className="block font-semibold mb-1">Tự động mở đăng ký (tùy chọn)</label>
                <input
                  type="datetime-local"
                  value={editingEvent.reg_open_at ? editingEvent.reg_open_at.slice(0, 16) : ''}
                  onChange={(e) => setEditingEvent({ ...editingEvent, reg_open_at: e.target.value ? new Date(e.target.value).toISOString() : null })}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Tự động đóng đăng ký (tùy chọn)</label>
                <input
                  type="datetime-local"
                  value={editingEvent.reg_close_at ? editingEvent.reg_close_at.slice(0, 16) : ''}
                  onChange={(e) => setEditingEvent({ ...editingEvent, reg_close_at: e.target.value ? new Date(e.target.value).toISOString() : null })}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2"
                />
              </div>
            </div>

            <div className="text-sm space-y-3">
              <div>
                <label className="block font-semibold mb-1">Tiêu đề thông báo</label>
                <input
                  value={editingEvent.announcement_title || ''}
                  onChange={(e) => setEditingEvent({ ...editingEvent, announcement_title: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Nội dung thông báo & ghi chú</label>
                <textarea
                  rows={2}
                  value={editingEvent.announcement_content || ''}
                  onChange={(e) => setEditingEvent({ ...editingEvent, announcement_content: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Quy định tham gia</label>
                <textarea
                  rows={2}
                  value={editingEvent.rules || ''}
                  onChange={(e) => setEditingEvent({ ...editingEvent, rules: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Thông tin liên hệ BTC</label>
                <input
                  value={editingEvent.contact_info || ''}
                  onChange={(e) => setEditingEvent({ ...editingEvent, contact_info: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setShowEventModal(false)} className="px-4 py-2 rounded-xl bg-slate-100 font-semibold text-sm">
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingEvent}
                className="px-5 py-2 rounded-xl afc-gradient text-white font-bold text-sm inline-flex items-center gap-1.5"
              >
                <Save className="w-4 h-4" /> {savingEvent ? 'Đang lưu...' : 'Lưu sự kiện'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL ĐỊA ĐIỂM */}
      {showLocModal && editingLoc && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleSaveLocation} className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl text-sm">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-black text-slate-900">
                {editingLoc.id ? 'Chỉnh sửa địa điểm' : 'Thêm địa điểm mới'}
              </h3>
              <button type="button" onClick={() => setShowLocModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block font-semibold mb-1">Tên địa điểm *</label>
              <input
                required
                value={editingLoc.name || ''}
                onChange={(e) => setEditingLoc({ ...editingLoc, name: e.target.value })}
                placeholder="VD: Quán Cafe Bóng Đá AFC - Quận 1"
                className="w-full border border-slate-300 rounded-xl px-3 py-2"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1">Địa chỉ *</label>
              <input
                required
                value={editingLoc.address || ''}
                onChange={(e) => setEditingLoc({ ...editingLoc, address: e.target.value })}
                className="w-full border border-slate-300 rounded-xl px-3 py-2"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1">Link Google Maps</label>
              <input
                value={editingLoc.google_maps_url || ''}
                onChange={(e) => setEditingLoc({ ...editingLoc, google_maps_url: e.target.value })}
                placeholder="https://maps.google.com/..."
                className="w-full border border-slate-300 rounded-xl px-3 py-2"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold mb-1">Giá vé (VNĐ) *</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={editingLoc.ticket_price ?? 0}
                  onChange={(e) => setEditingLoc({ ...editingLoc, ticket_price: Number(e.target.value) })}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Tổng số vé *</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={editingLoc.total_tickets ?? 0}
                  onChange={(e) => setEditingLoc({ ...editingLoc, total_tickets: Number(e.target.value) })}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Max/đơn (1-10)</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  required
                  value={editingLoc.max_tickets_per_order ?? 10}
                  onChange={(e) => setEditingLoc({ ...editingLoc, max_tickets_per_order: Number(e.target.value) })}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold mb-1">Ghi chú riêng</label>
              <input
                value={editingLoc.note || ''}
                onChange={(e) => setEditingLoc({ ...editingLoc, note: e.target.value })}
                className="w-full border border-slate-300 rounded-xl px-3 py-2"
              />
            </div>

            <label className="flex items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={Boolean(editingLoc.is_open)}
                onChange={(e) => setEditingLoc({ ...editingLoc, is_open: e.target.checked })}
              />
              <span>Mở bán vé tại địa điểm này</span>
            </label>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setShowLocModal(false)} className="px-4 py-2 rounded-xl bg-slate-100 font-semibold">
                Hủy
              </button>
              <button type="submit" disabled={savingLoc} className="px-5 py-2 rounded-xl afc-gradient text-white font-bold">
                {savingLoc ? 'Đang lưu...' : 'Lưu địa điểm'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
