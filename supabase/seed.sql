-- ============================================================================
-- AFC OFFLINE TICKETING SYSTEM - seed.sql
-- Dữ liệu kiểm thử ban đầu (chạy sau 001_schema.sql, 002_rls.sql, 003_rpc_functions.sql)
-- ============================================================================

-- 1. Cập nhật thông tin ngân hàng mẫu
UPDATE public.system_settings
SET
  site_name = 'AFC OFFLINE VIETNAM',
  site_subtitle = 'Hệ thống đăng ký vé Offline chính thức',
  contact_phone = '0901234567',
  bank_name = 'MB Bank (Ngân hàng Quân Đội)',
  bank_account_name = 'HOI CDV BONG DA AFC',
  bank_account_number = '090123456789'
WHERE id = 1;

-- 2. Tạo 1 sự kiện đang mở đăng ký & 2 địa điểm tổ chức
DO $$
DECLARE
  v_event_id uuid := gen_random_uuid();
  v_loc_hcm uuid := gen_random_uuid();
  v_loc_hn uuid := gen_random_uuid();
BEGIN
  INSERT INTO public.events (
    id, name, match_name, event_date, event_time,
    announcement_title, announcement_content, contact_info, rules, status
  ) VALUES (
    v_event_id,
    'OFFLINE CỔ VŨ ĐỘI TUYỂN VIỆT NAM',
    'Việt Nam vs Thái Lan — Chung kết AFC',
    (current_date + interval '7 days')::date,
    '19:30:00',
    'Lưu ý quan trọng khi tham gia Offline',
    'Quý cổ động viên vui lòng có mặt trước giờ bóng lăn 30 phút để làm thủ tục check-in QR và ổn định chỗ ngồi.',
    'Hotline BTC: 0901.234.567 (Zalo)',
    E'1. Không mang vật sắc nhọn, pháo sáng vào khu vực tổ chức.\n2. Giữ gìn vệ sinh chung và cổ vũ văn minh.\n3. Mỗi mã QR tương ứng số lượng vé đã đăng ký, check-in từng người một.',
    'open'
  );

  INSERT INTO public.event_locations (
    id, event_id, name, address, google_maps_url, note,
    ticket_price, total_tickets, remaining_tickets, max_tickets_per_order, is_open
  ) VALUES
  (
    v_loc_hcm, v_event_id,
    'TP.HCM — Sân khấu CĐV Quận 1',
    'Số 12 Nguyễn Huệ, Phường Bến Nghé, Quận 1, TP.HCM',
    'https://maps.google.com/?q=10.7731,106.7037',
    'Giá vé đã bao gồm 01 nước uống + băng rôn cổ vũ',
    70000, 150, 150, 10, true
  ),
  (
    v_loc_hn, v_event_id,
    'Hà Nội — Stadium Cafe Đống Đa',
    'Số 88 Chùa Láng, Quận Đống Đa, Hà Nội',
    'https://maps.google.com/?q=21.0235,105.8045',
    'Màn hình LED 300 inch, âm thanh vòm sống động',
    60000, 120, 120, 5, true
  );
END $$;
