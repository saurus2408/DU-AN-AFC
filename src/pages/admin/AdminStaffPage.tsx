import React, { useEffect, useState } from 'react';
import { History, KeyRound, Plus, ShieldCheck, UserCheck, UserX, X } from 'lucide-react';
import { invokeEdgeFunction, supabase } from '../../lib/supabase';
import { AFCEvent, CheckInLog, Profile, StaffAssignment } from '../../types/database';
import { formatDateTimeVN } from '../../lib/format';

export function AdminStaffPage() {
  const [staffList, setStaffList] = useState<Profile[]>([]);
  const [events, setEvents] = useState<AFCEvent[]>([]);
  const [assignments, setAssignments] = useState<StaffAssignment[]>([]);
  const [loading, setLoading] = useState(true);

  const [showCreate, setShowCreate] = useState(false);
  const [newForm, setNewForm] = useState({ username: '', full_name: '', password: '', role: 'staff' });
  const [creating, setCreating] = useState(false);

  const [assignModalStaff, setAssignModalStaff] = useState<Profile | null>(null);
  const [selectedEventIds, setSelectedEventIds] = useState<string[]>([]);

  const [logsStaff, setLogsStaff] = useState<Profile | null>(null);
  const [staffLogs, setStaffLogs] = useState<CheckInLog[]>([]);

  const loadData = async () => {
    setLoading(true);
    const [pRes, eRes, aRes] = await Promise.all([
      supabase.from('profiles').select('*').order('created_at', { ascending: false }),
      supabase.from('events').select('*, event_locations(*)').order('event_date', { ascending: false }),
      supabase.from('staff_assignments').select('*'),
    ]);
    setStaffList((pRes.data as Profile[]) || []);
    setEvents((eRes.data as AFCEvent[]) || []);
    setAssignments((aRes.data as StaffAssignment[]) || []);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await invokeEdgeFunction<{ ok: boolean; message?: string }>('manage-staff', {
        action: 'create_staff',
        ...newForm,
      });
      if (!res.ok) alert(res.message || 'Lỗi tạo tài khoản');
      else {
        setShowCreate(false);
        setNewForm({ username: '', full_name: '', password: '', role: 'staff' });
        loadData();
      }
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const handleResetPassword = async (p: Profile) => {
    const newPass = window.prompt(`Nhập mật khẩu mới (tối thiểu 6 ký tự) cho ${p.full_name}:`);
    if (!newPass) return;
    const res = await invokeEdgeFunction<{ ok: boolean; message?: string }>('manage-staff', {
      action: 'reset_password',
      user_id: p.id,
      new_password: newPass,
    });
    if (!res.ok) alert(res.message);
    else alert('Đã đặt lại mật khẩu thành công.');
  };

  const handleToggleActive = async (p: Profile) => {
    const res = await invokeEdgeFunction<{ ok: boolean; message?: string }>('manage-staff', {
      action: 'toggle_active',
      user_id: p.id,
      is_active: !p.is_active,
    });
    if (!res.ok) alert(res.message);
    else loadData();
  };

  const openAssignModal = (p: Profile) => {
    setAssignModalStaff(p);
    const cur = assignments.filter((a) => a.staff_id === p.id).map((a) => `${a.event_id}|${a.location_id || 'ALL'}`);
    setSelectedEventIds(cur);
  };

  const toggleAssignKey = (key: string) => {
    setSelectedEventIds((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const saveAssignments = async () => {
    if (!assignModalStaff) return;
    const payload = selectedEventIds.map((k) => {
      const [event_id, loc] = k.split('|');
      return { event_id, location_id: loc === 'ALL' ? null : loc };
    });
    const res = await invokeEdgeFunction<{ ok: boolean; message?: string }>('manage-staff', {
      action: 'update_assignments',
      user_id: assignModalStaff.id,
      assignments: payload,
    });
    if (!res.ok) alert(res.message);
    else {
      setAssignModalStaff(null);
      loadData();
    }
  };

  const openStaffLogs = async (p: Profile) => {
    setLogsStaff(p);
    const { data } = await supabase
      .from('check_in_logs')
      .select('*, orders(order_code, customer_name), events(name), event_locations(name)')
      .eq('staff_id', p.id)
      .order('scanned_at', { ascending: false })
      .limit(100);
    setStaffLogs((data as CheckInLog[]) || []);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-2xl font-black text-slate-900">Quản lý Nhân viên & Phân quyền</h1>
        <button
          onClick={() => setShowCreate(true)}
          className="px-4 py-2.5 rounded-xl afc-gradient text-white font-bold text-sm inline-flex items-center gap-2 shadow"
        >
          <Plus className="w-4 h-4" /> Tạo tài khoản nhân viên
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left text-xs sm:text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-600">
            <tr>
              <th className="p-3.5">Nhân sự</th>
              <th className="p-3.5">Vai trò</th>
              <th className="p-3.5">Phân quyền sự kiện</th>
              <th className="p-3.5">Trạng thái</th>
              <th className="p-3.5 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr><td colSpan={5} className="p-8 text-center text-slate-500">Đang tải nhân sự...</td></tr>
            ) : (
              staffList.map((p) => {
                const countAssign = assignments.filter((a) => a.staff_id === p.id).length;
                return (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="p-3.5">
                      <div className="font-bold text-slate-900">{p.full_name}</div>
                      <div className="text-xs text-slate-500 font-mono">@{p.username}</div>
                    </td>
                    <td className="p-3.5">
                      <span className={`text-xs px-2.5 py-0.5 rounded-full font-bold ${
                        p.role === 'admin' ? 'bg-red-100 text-afc-red' : 'bg-blue-100 text-blue-800'
                      }`}>
                        {p.role === 'admin' ? 'Quản trị viên' : 'Nhân viên Check-in'}
                      </span>
                    </td>
                    <td className="p-3.5 text-xs text-slate-600">
                      {p.role === 'admin' ? 'Toàn quyền hệ thống' : `${countAssign} phân quyền`}
                    </td>
                    <td className="p-3.5">
                      <span className={`text-xs px-2.5 py-0.5 rounded-full font-bold ${
                        p.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                      }`}>
                        {p.is_active ? 'Đang hoạt động' : 'Đã khóa'}
                      </span>
                    </td>
                    <td className="p-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        {p.role === 'staff' && (
                          <button
                            onClick={() => openAssignModal(p)}
                            className="p-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100"
                            title="Phân quyền sự kiện & địa điểm"
                          >
                            <ShieldCheck className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          onClick={() => openStaffLogs(p)}
                          className="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
                          title="Lịch sử check-in"
                        >
                          <History className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleResetPassword(p)}
                          className="p-1.5 rounded-lg bg-amber-50 text-amber-700 hover:bg-amber-100"
                          title="Đặt lại mật khẩu"
                        >
                          <KeyRound className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleToggleActive(p)}
                          className={`p-1.5 rounded-lg ${
                            p.is_active ? 'bg-rose-50 text-rose-700 hover:bg-rose-100' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          }`}
                          title={p.is_active ? 'Khóa tài khoản' : 'Mở tài khoản'}
                        >
                          {p.is_active ? <UserX className="w-4 h-4" /> : <UserCheck className="w-4 h-4" />}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Modal tạo nhân viên */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl text-sm">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-black">Tạo tài khoản nhân sự</h3>
              <button type="button" onClick={() => setShowCreate(false)}><X className="w-5 h-5" /></button>
            </div>
            <div>
              <label className="block font-semibold mb-1">Họ và tên *</label>
              <input required value={newForm.full_name} onChange={(e) => setNewForm({ ...newForm, full_name: e.target.value })} className="w-full border border-slate-300 rounded-xl px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Tên đăng nhập *</label>
              <input required value={newForm.username} onChange={(e) => setNewForm({ ...newForm, username: e.target.value })} placeholder="staff_q1" className="w-full border border-slate-300 rounded-xl px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Mật khẩu *</label>
              <input type="password" required minLength={6} value={newForm.password} onChange={(e) => setNewForm({ ...newForm, password: e.target.value })} className="w-full border border-slate-300 rounded-xl px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Vai trò</label>
              <select value={newForm.role} onChange={(e) => setNewForm({ ...newForm, role: e.target.value })} className="w-full border border-slate-300 rounded-xl px-3 py-2 bg-white">
                <option value="staff">Nhân viên Check-in</option>
                <option value="admin">Quản trị viên (Admin)</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-xl bg-slate-100 font-semibold">Hủy</button>
              <button type="submit" disabled={creating} className="px-5 py-2 rounded-xl afc-gradient text-white font-bold">
                {creating ? 'Đang tạo...' : 'Tạo tài khoản'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal phân quyền */}
      {assignModalStaff && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[85vh] overflow-y-auto p-6 space-y-4 shadow-xl text-sm">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-black">Phân quyền: {assignModalStaff.full_name}</h3>
              <button onClick={() => setAssignModalStaff(null)}><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-3">
              {events.map((ev) => (
                <div key={ev.id} className="border border-slate-200 rounded-xl p-3 space-y-2">
                  <label className="flex items-center gap-2 font-bold text-slate-900">
                    <input
                      type="checkbox"
                      checked={selectedEventIds.includes(`${ev.id}|ALL`)}
                      onChange={() => toggleAssignKey(`${ev.id}|ALL`)}
                    />
                    <span>{ev.name} (Tất cả địa điểm)</span>
                  </label>
                  <div className="pl-6 space-y-1">
                    {(ev.event_locations || []).map((loc) => (
                      <label key={loc.id} className="flex items-center gap-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={selectedEventIds.includes(`${ev.id}|${loc.id}`)}
                          onChange={() => toggleAssignKey(`${ev.id}|${loc.id}`)}
                        />
                        <span>{loc.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setAssignModalStaff(null)} className="px-4 py-2 rounded-xl bg-slate-100 font-semibold">Hủy</button>
              <button onClick={saveAssignments} className="px-5 py-2 rounded-xl afc-gradient text-white font-bold">Lưu phân quyền</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal lịch sử check-in của nhân viên */}
      {logsStaff && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-4 shadow-xl text-sm">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-black">Lịch sử check-in: {logsStaff.full_name}</h3>
              <button onClick={() => setLogsStaff(null)}><X className="w-5 h-5" /></button>
            </div>
            {staffLogs.length === 0 ? (
              <div className="py-6 text-center text-slate-500">Nhân viên chưa thực hiện lượt check-in nào.</div>
            ) : (
              <div className="space-y-2">
                {staffLogs.map((l) => (
                  <div key={l.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex justify-between items-center text-xs">
                    <div>
                      <div className="font-bold text-slate-900">
                        {l.orders?.order_code} — {l.orders?.customer_name}
                      </div>
                      <div className="text-slate-500">{l.events?.name} • {l.event_locations?.name}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-bold text-emerald-700">{l.delta > 0 ? `+${l.delta}` : l.delta} lượt</div>
                      <div className="text-slate-400">{formatDateTimeVN(l.scanned_at)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
