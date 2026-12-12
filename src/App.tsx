import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { SettingsProvider } from './contexts/SettingsContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { HomePage } from './pages/HomePage';
import { TicketPage } from './pages/TicketPage';
import { LookupPage } from './pages/LookupPage';
import { LoginPage } from './pages/LoginPage';
import { StaffCheckInPage } from './pages/StaffCheckInPage';
import { AdminLayout } from './pages/admin/AdminLayout';
import { AdminOverviewPage } from './pages/admin/AdminOverviewPage';
import { AdminEventsPage } from './pages/admin/AdminEventsPage';
import { AdminOrdersPage } from './pages/admin/AdminOrdersPage';
import { AdminCustomersPage } from './pages/admin/AdminCustomersPage';
import { AdminRevenuePage } from './pages/admin/AdminRevenuePage';
import { AdminStaffPage } from './pages/admin/AdminStaffPage';
import { AdminStoragePage } from './pages/admin/AdminStoragePage';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage';

export default function App() {
  return (
    <BrowserRouter>
      <SettingsProvider>
        <AuthProvider>
          <Routes>
            {/* Khách hàng */}
            <Route path="/" element={<HomePage />} />
            <Route path="/ticket/:lookupToken" element={<TicketPage />} />
            <Route path="/lookup" element={<LookupPage />} />
            <Route path="/login" element={<LoginPage />} />

            {/* Nhân viên Check-in */}
            <Route
              path="/staff/checkin"
              element={
                <ProtectedRoute allowedRoles={['staff', 'admin']}>
                  <StaffCheckInPage />
                </ProtectedRoute>
              }
            />

            {/* Admin Dashboard */}
            <Route
              path="/admin"
              element={
                <ProtectedRoute allowedRoles={['admin']}>
                  <AdminLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<AdminOverviewPage />} />
              <Route path="events" element={<AdminEventsPage />} />
              <Route path="orders" element={<AdminOrdersPage />} />
              <Route path="customers" element={<AdminCustomersPage />} />
              <Route path="revenue" element={<AdminRevenuePage />} />
              <Route path="staff" element={<AdminStaffPage />} />
              <Route path="storage" element={<AdminStoragePage />} />
              <Route path="settings" element={<AdminSettingsPage />} />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AuthProvider>
      </SettingsProvider>
    </BrowserRouter>
  );
}
