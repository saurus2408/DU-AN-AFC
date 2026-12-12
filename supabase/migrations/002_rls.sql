-- ============================================================================
-- AFC OFFLINE TICKETING SYSTEM - 002_rls.sql
-- Row Level Security (RLS) & Storage Policies
-- ============================================================================

-- Helper functions kiểm tra vai trò
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin' AND is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('admin', 'staff') AND is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.has_staff_access(p_event_id uuid, p_location_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_admin() OR EXISTS (
    SELECT 1
    FROM public.staff_assignments sa
    JOIN public.profiles p ON p.id = sa.staff_id
    WHERE sa.staff_id = auth.uid()
      AND p.is_active = true
      AND sa.event_id = p_event_id
      AND (sa.location_id IS NULL OR sa.location_id = p_location_id)
  );
$$;

-- Bật RLS cho tất cả các bảng
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.check_in_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sheets_sync_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- 1. system_settings: Public read, Admin write
CREATE POLICY "Public can read system_settings"
  ON public.system_settings FOR SELECT
  USING (true);

CREATE POLICY "Admin can update system_settings"
  ON public.system_settings FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 2. system_secrets: Không cho phép bất kỳ client nào truy cập trực tiếp (chỉ Service Role)
CREATE POLICY "Deny all client access to system_secrets"
  ON public.system_secrets FOR ALL
  USING (false)
  WITH CHECK (false);

-- 3. profiles: User đọc của mình, Admin quản lý toàn bộ
CREATE POLICY "Users can read own profile"
  ON public.profiles FOR SELECT
  USING (auth.uid() = id OR public.is_admin());

CREATE POLICY "Admin can manage profiles"
  ON public.profiles FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 4. events: Public đọc sự kiện chưa lưu trữ, Admin toàn quyền
CREATE POLICY "Public can read active events"
  ON public.events FOR SELECT
  USING (status <> 'archived' OR public.is_admin());

CREATE POLICY "Admin can manage events"
  ON public.events FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 5. event_locations: Public đọc địa điểm thuộc sự kiện không archived, Admin toàn quyền
CREATE POLICY "Public can read event_locations"
  ON public.event_locations FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_id AND (e.status <> 'archived' OR public.is_admin())
    )
  );

CREATE POLICY "Admin can manage event_locations"
  ON public.event_locations FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 6. staff_assignments: Staff xem phân quyền của mình, Admin toàn quyền
CREATE POLICY "Staff can read own assignments"
  ON public.staff_assignments FOR SELECT
  USING (staff_id = auth.uid() OR public.is_admin());

CREATE POLICY "Admin can manage staff_assignments"
  ON public.staff_assignments FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 7. customers: Chỉ Admin xem và sửa
CREATE POLICY "Admin can manage customers"
  ON public.customers FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 8. orders: Admin toàn quyền; Staff chỉ SELECT đơn thuộc sự kiện/địa điểm được phân quyền
CREATE POLICY "Admin can manage orders"
  ON public.orders FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Staff can view assigned orders for lookup"
  ON public.orders FOR SELECT
  USING (public.has_staff_access(event_id, location_id));

-- 9. check_in_logs: Admin toàn quyền; Staff xem log của sự kiện/địa điểm được phân quyền
CREATE POLICY "Admin can manage check_in_logs"
  ON public.check_in_logs FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Staff can view assigned check_in_logs"
  ON public.check_in_logs FOR SELECT
  USING (public.has_staff_access(event_id, location_id));

-- 10. sheets_sync_queue: Chỉ Admin xem/quản lý
CREATE POLICY "Admin can manage sheets_sync_queue"
  ON public.sheets_sync_queue FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 11. audit_logs: Chỉ Admin xem
CREATE POLICY "Admin can read audit_logs"
  ON public.audit_logs FOR SELECT
  USING (public.is_admin());

CREATE POLICY "Admin can insert audit_logs"
  ON public.audit_logs FOR INSERT
  WITH CHECK (public.is_admin());

-- ============================================================================
-- STORAGE POLICIES
-- ============================================================================

-- public-assets: Ai cũng xem được, chỉ Admin upload/sửa/xóa
CREATE POLICY "Public read public-assets"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'public-assets');

CREATE POLICY "Admin write public-assets"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'public-assets' AND public.is_admin());

CREATE POLICY "Admin update public-assets"
  ON storage.objects FOR UPDATE
  USING (bucket_id = 'public-assets' AND public.is_admin());

CREATE POLICY "Admin delete public-assets"
  ON storage.objects FOR DELETE
  USING (bucket_id = 'public-assets' AND public.is_admin());

-- payment-proofs: PRIVATE! Chỉ Admin đọc và xóa. Upload từ khách hàng đi qua Edge Function (Service Role).
CREATE POLICY "Admin read payment-proofs"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'payment-proofs' AND public.is_admin());

CREATE POLICY "Admin delete payment-proofs"
  ON storage.objects FOR DELETE
  USING (bucket_id = 'payment-proofs' AND public.is_admin());
