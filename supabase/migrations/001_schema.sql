-- ============================================================================
-- AFC OFFLINE TICKETING SYSTEM - 001_schema.sql
-- Thiết kế cơ sở dữ liệu tối ưu cho Supabase PostgreSQL Free Tier (500 MB)
-- Múi giờ mặc định hiển thị: Asia/Ho_Chi_Minh (UTC+7)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- 1. CẤU HÌNH HỆ THỐNG (1 dòng duy nhất id = 1)
CREATE TABLE IF NOT EXISTS public.system_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  site_name text NOT NULL DEFAULT 'AFC OFFLINE VIETNAM',
  site_subtitle text NOT NULL DEFAULT 'Hệ thống đăng ký vé Offline chính thức',
  logo_url text,
  default_banner_url text,
  primary_color text NOT NULL DEFAULT '#D71920',
  secondary_color text NOT NULL DEFAULT '#0F172A',
  contact_phone text NOT NULL DEFAULT '',
  contact_zalo text NOT NULL DEFAULT '',
  contact_facebook text NOT NULL DEFAULT '',
  contact_email text NOT NULL DEFAULT '',
  bank_name text NOT NULL DEFAULT '',
  bank_account_name text NOT NULL DEFAULT '',
  bank_account_number text NOT NULL DEFAULT '',
  bank_qr_url text,
  auto_delete_proof_days integer NOT NULL DEFAULT 7 CHECK (auto_delete_proof_days >= 0),
  data_retention_days integer NOT NULL DEFAULT 1095 CHECK (data_retention_days >= 30),
  google_sheet_id text NOT NULL DEFAULT '',
  google_sheets_enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.system_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Bảng lưu bí mật (Google Service Account JSON) - KHÔNG BAO GIỜ expose qua RLS cho client
CREATE TABLE IF NOT EXISTS public.system_secrets (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. HỒ SƠ NGƯỜI DÙNG (Admin & Staff)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username text UNIQUE NOT NULL,
  email text NOT NULL,
  full_name text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin', 'staff')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. SỰ KIỆN & TRẬN ĐẤU
CREATE TABLE IF NOT EXISTS public.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  match_name text NOT NULL,
  banner_url text,
  event_date date NOT NULL,
  event_time time NOT NULL,
  announcement_title text DEFAULT '',
  announcement_content text DEFAULT '',
  contact_info text DEFAULT '',
  rules text DEFAULT '',
  reg_open_at timestamptz,
  reg_close_at timestamptz,
  status text NOT NULL DEFAULT 'upcoming' CHECK (
    status IN ('upcoming', 'open', 'sold_out', 'closed', 'ended', 'archived')
  ),
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_events_status_date ON public.events(status, event_date DESC);

-- 4. ĐỊA ĐIỂM TỔ CHỨC THEO TỪNG SỰ KIỆN
CREATE TABLE IF NOT EXISTS public.event_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  name text NOT NULL,
  address text NOT NULL,
  google_maps_url text DEFAULT '',
  image_url text,
  note text DEFAULT '',
  ticket_price integer NOT NULL DEFAULT 0 CHECK (ticket_price >= 0),
  total_tickets integer NOT NULL DEFAULT 0 CHECK (total_tickets >= 0),
  remaining_tickets integer NOT NULL DEFAULT 0 CHECK (remaining_tickets >= 0),
  max_tickets_per_order smallint NOT NULL DEFAULT 10 CHECK (max_tickets_per_order BETWEEN 1 AND 10),
  is_open boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_event_locations_event_id ON public.event_locations(event_id);

-- 5. PHÂN QUYỀN NHÂN VIÊN THEO SỰ KIỆN & ĐỊA ĐIỂM
CREATE TABLE IF NOT EXISTS public.staff_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  location_id uuid REFERENCES public.event_locations(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (staff_id, event_id, location_id)
);

-- Tránh trùng lặp khi location_id IS NULL (toàn bộ địa điểm của sự kiện)
CREATE UNIQUE INDEX IF NOT EXISTS idx_staff_assign_all_loc
  ON public.staff_assignments(staff_id, event_id)
  WHERE location_id IS NULL;

-- 6. KHO DỮ LIỆU KHÁCH HÀNG LÂU DÀI
CREATE SEQUENCE IF NOT EXISTS public.customer_code_seq START 1;

CREATE TABLE IF NOT EXISTS public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_code text UNIQUE NOT NULL DEFAULT ('KH-' || lpad(nextval('public.customer_code_seq')::text, 6, '0')),
  full_name text NOT NULL,
  phone_raw text NOT NULL,
  phone_normalized text UNIQUE NOT NULL,
  first_registered_at timestamptz NOT NULL DEFAULT now(),
  last_registered_at timestamptz NOT NULL DEFAULT now(),
  total_registered_events integer NOT NULL DEFAULT 0,
  total_attended_events integer NOT NULL DEFAULT 0,
  total_tickets_bought integer NOT NULL DEFAULT 0,
  total_registered_amount bigint NOT NULL DEFAULT 0,
  total_reconciled_amount bigint NOT NULL DEFAULT 0,
  notes text DEFAULT '',
  is_anonymized boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_customers_phone ON public.customers(phone_normalized);
CREATE INDEX IF NOT EXISTS idx_customers_name ON public.customers USING gin (to_tsvector('simple', full_name));

-- 7. ĐƠN ĐĂNG KÝ & VÉ ĐIỆN TỬ
CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_code text UNIQUE NOT NULL,
  idempotency_key text UNIQUE NOT NULL,
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  location_id uuid NOT NULL REFERENCES public.event_locations(id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  customer_name text NOT NULL,
  customer_phone text NOT NULL,
  customer_note text DEFAULT '',
  quantity smallint NOT NULL CHECK (quantity BETWEEN 1 AND 10),
  unit_price integer NOT NULL CHECK (unit_price >= 0),
  total_amount bigint NOT NULL CHECK (total_amount >= 0),
  transfer_content text NOT NULL,
  proof_storage_path text,
  proof_size_bytes integer NOT NULL DEFAULT 0,
  proof_deleted_at timestamptz,
  keep_proof boolean NOT NULL DEFAULT false,
  reconcile_status text NOT NULL DEFAULT 'pending' CHECK (
    reconcile_status IN ('pending', 'paid', 'need_check', 'cancelled')
  ),
  reconcile_note text DEFAULT '',
  reconciled_at timestamptz,
  reconciled_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  qr_code_hash text UNIQUE NOT NULL,
  lookup_token text UNIQUE NOT NULL,
  checked_in_count smallint NOT NULL DEFAULT 0 CHECK (checked_in_count >= 0),
  ticket_status text NOT NULL DEFAULT 'active' CHECK (
    ticket_status IN ('active', 'locked', 'cancelled')
  ),
  tickets_restored boolean NOT NULL DEFAULT false,
  last_checked_in_at timestamptz,
  last_checked_in_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  sheets_row_index integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_checked_in_le_qty CHECK (checked_in_count <= quantity)
);

CREATE INDEX IF NOT EXISTS idx_orders_event_loc ON public.orders(event_id, location_id);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON public.orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON public.orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_qr_hash ON public.orders(qr_code_hash);
CREATE INDEX IF NOT EXISTS idx_orders_lookup_token ON public.orders(lookup_token);
CREATE INDEX IF NOT EXISTS idx_orders_reconcile ON public.orders(reconcile_status);

-- 8. LỊCH SỬ CHECK-IN TỪNG LƯỢT
CREATE TABLE IF NOT EXISTS public.check_in_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  location_id uuid NOT NULL REFERENCES public.event_locations(id) ON DELETE CASCADE,
  staff_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL DEFAULT 'check_in' CHECK (action IN ('check_in', 'admin_adjust')),
  delta smallint NOT NULL DEFAULT 1,
  reason text DEFAULT '',
  scanned_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_checkin_logs_order ON public.check_in_logs(order_id);
CREATE INDEX IF NOT EXISTS idx_checkin_logs_event ON public.check_in_logs(event_id, scanned_at DESC);
CREATE INDEX IF NOT EXISTS idx_checkin_logs_staff ON public.check_in_logs(staff_id, scanned_at DESC);

-- 9. HÀNG ĐỢI ĐỒNG BỘ GOOGLE SHEETS
CREATE TABLE IF NOT EXISTS public.sheets_sync_queue (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entity_type text NOT NULL CHECK (
    entity_type IN ('order_upsert', 'checkin_append', 'event_sync', 'customer_sync', 'proof_cleared')
  ),
  entity_id uuid NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'done', 'failed')),
  retry_count smallint NOT NULL DEFAULT 0,
  last_error text,
  next_retry_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_sheets_queue_pending
  ON public.sheets_sync_queue(status, next_retry_at)
  WHERE status IN ('pending', 'failed');

-- 10. NHẬT KÝ THAO TÁC QUẢN TRỊ (AUDIT LOGS)
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role text NOT NULL DEFAULT 'system',
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs(created_at DESC);

-- ============================================================================
-- TRIGGER TỰ ĐỘNG CẬP NHẬT updated_at
-- ============================================================================
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['system_settings', 'profiles', 'events', 'event_locations', 'customers', 'orders']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_updated_at ON public.%s;', t, t);
    EXECUTE format('CREATE TRIGGER trg_%s_updated_at BEFORE UPDATE ON public.%s FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();', t, t);
  END LOOP;
END $$;

-- ============================================================================
-- STORAGE BUCKETS
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('public-assets', 'public-assets', true, 5242880, ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']),
  ('payment-proofs', 'payment-proofs', false, 2097152, ARRAY['image/png', 'image/jpeg', 'image/webp'])
ON CONFLICT (id) DO NOTHING;
