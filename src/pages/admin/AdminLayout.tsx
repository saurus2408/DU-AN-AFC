import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import {
  BarChart3,
  CalendarDays,
  ExternalLink,
  HardDrive,
  LayoutDashboard,
  LogOut,
  Menu,
  QrCode,
  ReceiptText,
  Settings,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useSettings } from '../../contexts/SettingsContext';

const MENU_ITEMS = [
  { to: '/admin', label: 'Tổng quan', icon: LayoutDashboard, end: true },
  { to: '/admin/events', label: 'Sự kiện & Địa điểm', icon: CalendarDays },
  { to: '/admin/orders', label: 'Đơn hàng & Đối soát', icon: ReceiptText },
  { to: '/admin/customers', label: 'Khách hàng', icon: Users },
  { to: '/admin/revenue', label: 'Doanh thu', icon: BarChart3 },
  { to: '/admin/staff', label: 'Nhân viên', icon: UserCog },
  { to: '/admin/storage', label: 'Lưu trữ & Sao lưu', icon: HardDrive },
  { to: '/admin/settings', label: 'Cài đặt hệ thống', icon: Settings },
];

export function AdminLayout() {
  const { profile, signOut } = useAuth();
  const { settings } = useSettings();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Backdrop mobile */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-50 w-64 bg-slate-900 text-slate-100 flex flex-col transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg afc-gradient flex items-center justify-center font-black text-xs text-white shrink-0">
              AFC
            </div>
            <div className="min-w-0">
              <div className="font-extrabold text-sm truncate">{settings.site_name}</div>
              <div className="text-[11px] text-slate-400">Admin Dashboard</div>
            </div>
          </div>
          <button onClick={() => setSidebarOpen(false)} className="lg:hidden text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {MENU_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition ${
                    isActive
                      ? 'bg-afc-red text-white shadow'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}

          <div className="pt-4 mt-4 border-t border-slate-800 space-y-1">
            <Link
              to="/staff/checkin"
              className="flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold text-emerald-400 hover:bg-slate-800"
            >
              <QrCode className="w-4 h-4" /> Mở trang Check-in QR
            </Link>
            <Link
              to="/"
              target="_blank"
              className="flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <ExternalLink className="w-4 h-4" /> Xem Website Khách hàng
            </Link>
          </div>
        </nav>

        <div className="p-3 border-t border-slate-800 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-bold truncate">{profile?.full_name}</div>
            <div className="text-[11px] text-slate-400 truncate">@{profile?.username}</div>
          </div>
          <button
            onClick={signOut}
            title="Đăng xuất"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between sticky top-0 z-30">
          <button
            onClick={() => setSidebarOpen(true)}
            className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="text-sm font-semibold text-slate-500 hidden sm:block">
            Hệ thống quản lý vé Offline AFC — Múi giờ Việt Nam (UTC+7)
          </div>
          <div className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700">
            Hoạt động
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
