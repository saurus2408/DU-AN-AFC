import { Link, useLocation } from 'react-router-dom';
import { Search, ShieldCheck, Ticket } from 'lucide-react';
import { useSettings } from '../contexts/SettingsContext';
import { useAuth } from '../contexts/AuthContext';

export function Navbar() {
  const { settings } = useSettings();
  const { profile } = useAuth();
  const location = useLocation();

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200 shadow-sm">
      <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
        <Link to="/" className="flex items-center gap-3 min-w-0">
          {settings.logo_url ? (
            <img src={settings.logo_url} alt={settings.site_name} className="h-10 w-10 rounded-full object-cover border border-slate-200 shrink-0" />
          ) : (
            <div className="h-10 w-10 rounded-full afc-gradient text-white flex items-center justify-center font-black text-sm shrink-0 shadow">
              AFC
            </div>
          )}
          <div className="min-w-0">
            <div className="font-extrabold text-slate-900 text-sm sm:text-base truncate">
              {settings.site_name}
            </div>
            <div className="text-xs text-slate-500 truncate hidden sm:block">
              {settings.site_subtitle}
            </div>
          </div>
        </Link>

        <nav className="flex items-center gap-2 shrink-0">
          <Link
            to="/lookup"
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold transition ${
              location.pathname === '/lookup'
                ? 'bg-red-50 text-afc-red'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Search className="w-4 h-4" />
            <span>Tra cứu vé</span>
          </Link>

          {profile ? (
            <Link
              to={profile.role === 'admin' ? '/admin' : '/staff/checkin'}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold bg-slate-900 text-white hover:bg-slate-800 transition"
            >
              <ShieldCheck className="w-4 h-4" />
              <span className="hidden sm:inline">{profile.role === 'admin' ? 'Quản trị' : 'Check-in'}</span>
            </Link>
          ) : (
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs sm:text-sm font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition"
              title="Đăng nhập QTV / Nhân viên"
            >
              <Ticket className="w-4 h-4" />
              <span className="hidden sm:inline">Nhân sự</span>
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
