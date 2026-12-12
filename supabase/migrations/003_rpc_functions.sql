-- ============================================================================
-- AFC OFFLINE TICKETING SYSTEM - 003_rpc_functions.sql
-- Các hàm PostgreSQL nguyên tử (Atomic RPC) & Báo cáo
-- ============================================================================

-- 1. CHUẨN HÓA SỐ ĐIỆN THOẠI VIỆT NAM
CREATE OR REPLACE FUNCTION public.normalize_vn_phone(p_raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_clean text;
BEGIN
  v_clean := regexp_replace(coalesce(p_raw, ''), '[^0-9+]', '', 'g');
  IF v_clean LIKE '+84%' THEN
    v_clean := '0' || substr(v_clean, 4);
  ELSIF v_clean LIKE '84%' AND length(v_clean) >= 10 THEN
    v_clean := '0' || substr(v_clean, 3);
  END IF;
  RETURN v_clean;
END;
$$;

-- 2. HÀM HỖ TRỢ ĐẨY HÀNG ĐỢI GOOGLE SHEETS CHO ĐƠN HÀNG
CREATE OR REPLACE FUNCTION public.enqueue_order_sync(p_order_id uuid, p_event_type text DEFAULT 'order_upsert')
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payload jsonb;
BEGIN
  SELECT jsonb_build_object(
    'order_id', o.id,
    'order_code', o.order_code,
    'created_at_vn', to_char(o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY'),
    'created_time_vn', to_char(o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'HH24:MI:SS'),
    'event_id', e.id,
    'event_name', e.name,
    'match_name', e.match_name,
    'event_date_vn', to_char(e.event_date, 'DD/MM/YYYY'),
    'location_id', l.id,
    'location_name', l.name,
    'customer_id', c.id,
    'customer_code', c.customer_code,
    'customer_name', o.customer_name,
    'customer_phone', o.customer_phone,
    'quantity', o.quantity,
    'unit_price', o.unit_price,
    'total_amount', o.total_amount,
    'transfer_content', o.transfer_content,
    'proof_status', CASE
      WHEN o.proof_deleted_at IS NOT NULL THEN 'Đã xóa ảnh'
      WHEN o.proof_storage_path IS NOT NULL THEN 'protected://' || o.proof_storage_path
      ELSE 'Không có'
    END,
    'reconcile_status', o.reconcile_status,
    'ticket_status', o.ticket_status,
    'qr_code_hash', o.qr_code_hash,
    'checked_in_count', o.checked_in_count,
    'remaining_checkins', (o.quantity - o.checked_in_count),
    'checkin_status', CASE
      WHEN o.ticket_status = 'cancelled' OR o.reconcile_status = 'cancelled' THEN 'Đã hủy'
      WHEN o.ticket_status = 'locked' THEN 'Đang khóa'
      WHEN o.checked_in_count = 0 THEN 'Chưa check-in'
      WHEN o.checked_in_count < o.quantity THEN 'Check-in một phần'
      ELSE 'Đã check-in đủ'
    END,
    'last_checked_in_at_vn', CASE
      WHEN o.last_checked_in_at IS NOT NULL
      THEN to_char(o.last_checked_in_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI:SS')
      ELSE ''
    END,
    'last_checked_in_by_name', coalesce(p.full_name, ''),
    'customer_note', coalesce(o.customer_note, ''),
    'reconcile_note', coalesce(o.reconcile_note, '')
  )
  INTO v_payload
  FROM public.orders o
  JOIN public.events e ON e.id = o.event_id
  JOIN public.event_locations l ON l.id = o.location_id
  JOIN public.customers c ON c.id = o.customer_id
  LEFT JOIN public.profiles p ON p.id = o.last_checked_in_by
  WHERE o.id = p_order_id;

  IF v_payload IS NOT NULL THEN
    INSERT INTO public.sheets_sync_queue(entity_type, entity_id, payload)
    VALUES (p_event_type, p_order_id, v_payload);
  END IF;
END;
$$;

-- 3. ĐĂNG KÝ ĐƠN HÀNG NGUYÊN TỬ (CHỐNG BÁN VƯỢT VÉ & CHỐNG TRÙNG ĐƠN)
CREATE OR REPLACE FUNCTION public.register_ticket_order(
  p_idempotency_key text,
  p_event_id uuid,
  p_location_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_customer_note text,
  p_quantity smallint,
  p_transfer_content text,
  p_proof_storage_path text,
  p_proof_size_bytes integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.orders%ROWTYPE;
  v_event public.events%ROWTYPE;
  v_loc public.event_locations%ROWTYPE;
  v_phone_norm text;
  v_customer_id uuid;
  v_is_first_order_for_event boolean;
  v_order_id uuid;
  v_order_code text;
  v_qr_hash text;
  v_lookup_token text;
  v_total_amount bigint;
  v_remaining_event_tickets integer;
BEGIN
  -- Chống trùng lặp đơn khi bấm gửi nhiều lần
  SELECT * INTO v_existing
  FROM public.orders
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'ok', true,
      'duplicate', true,
      'order_id', v_existing.id,
      'order_code', v_existing.order_code,
      'lookup_token', v_existing.lookup_token
    );
  END IF;

  -- Kiểm tra đầu vào cơ bản
  v_phone_norm := public.normalize_vn_phone(p_customer_phone);
  IF length(trim(coalesce(p_customer_name, ''))) < 2 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_NAME', 'message', 'Vui lòng nhập họ và tên hợp lệ.');
  END IF;
  IF length(v_phone_norm) < 9 OR length(v_phone_norm) > 12 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PHONE', 'message', 'Số điện thoại không hợp lệ.');
  END IF;
  IF p_quantity IS NULL OR p_quantity < 1 OR p_quantity > 10 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_QUANTITY', 'message', 'Số lượng vé phải từ 1 đến 10.');
  END IF;

  -- Khóa sự kiện & địa điểm theo thứ tự cố định tránh deadlock
  SELECT * INTO v_event FROM public.events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'EVENT_NOT_FOUND', 'message', 'Không tìm thấy sự kiện.');
  END IF;

  IF v_event.status <> 'open' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'EVENT_CLOSED', 'message', 'Sự kiện hiện không mở đăng ký. Nếu bạn đã chuyển khoản, vui lòng liên hệ QTV để được hỗ trợ.');
  END IF;

  IF v_event.reg_open_at IS NOT NULL AND now() < v_event.reg_open_at THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_OPEN_YET', 'message', 'Sự kiện chưa đến thời gian mở đăng ký.');
  END IF;

  IF v_event.reg_close_at IS NOT NULL AND now() > v_event.reg_close_at THEN
    UPDATE public.events SET status = 'closed' WHERE id = p_event_id;
    RETURN jsonb_build_object('ok', false, 'code', 'EVENT_CLOSED', 'message', 'Đã hết thời gian đăng ký sự kiện. Nếu bạn đã chuyển khoản, vui lòng liên hệ QTV.');
  END IF;

  SELECT * INTO v_loc
  FROM public.event_locations
  WHERE id = p_location_id AND event_id = p_event_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'LOCATION_NOT_FOUND', 'message', 'Không tìm thấy địa điểm tổ chức.');
  END IF;

  IF NOT v_loc.is_open THEN
    RETURN jsonb_build_object('ok', false, 'code', 'LOCATION_CLOSED', 'message', 'Địa điểm này đã đóng đăng ký hoặc hết vé. Nếu bạn đã chuyển khoản, vui lòng liên hệ QTV.');
  END IF;

  IF p_quantity > v_loc.max_tickets_per_order THEN
    RETURN jsonb_build_object('ok', false, 'code', 'EXCEEDS_MAX_PER_ORDER', 'message', format('Mỗi đơn tại địa điểm này chỉ được mua tối đa %s vé.', v_loc.max_tickets_per_order));
  END IF;

  IF v_loc.remaining_tickets < p_quantity THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'SOLD_OUT',
      'remaining', v_loc.remaining_tickets,
      'message', format('Rất tiếc, địa điểm chỉ còn %s vé. Nếu bạn đã chuyển khoản, vui lòng liên hệ QTV để được hoàn tiền hoặc xử lý.', v_loc.remaining_tickets)
    );
  END IF;

  -- Trừ vé nguyên tử
  UPDATE public.event_locations
  SET
    remaining_tickets = remaining_tickets - p_quantity,
    is_open = CASE WHEN remaining_tickets - p_quantity <= 0 THEN false ELSE is_open END
  WHERE id = p_location_id;

  -- Nếu tất cả địa điểm của sự kiện hết vé -> chuyển trạng thái sự kiện sang sold_out
  SELECT coalesce(sum(remaining_tickets), 0) INTO v_remaining_event_tickets
  FROM public.event_locations
  WHERE event_id = p_event_id;

  IF v_remaining_event_tickets <= 0 THEN
    UPDATE public.events SET status = 'sold_out' WHERE id = p_event_id;
  END IF;

  -- Upsert khách hàng theo số điện thoại chuẩn hóa
  INSERT INTO public.customers (full_name, phone_raw, phone_normalized, first_registered_at, last_registered_at)
  VALUES (trim(p_customer_name), trim(p_customer_phone), v_phone_norm, now(), now())
  ON CONFLICT (phone_normalized) DO UPDATE
    SET full_name = EXCLUDED.full_name,
        phone_raw = EXCLUDED.phone_raw,
        last_registered_at = now(),
        is_anonymized = false
  RETURNING id INTO v_customer_id;

  SELECT NOT EXISTS (
    SELECT 1 FROM public.orders
    WHERE customer_id = v_customer_id AND event_id = p_event_id AND reconcile_status <> 'cancelled'
  ) INTO v_is_first_order_for_event;

  v_total_amount := p_quantity::bigint * v_loc.ticket_price::bigint;

  UPDATE public.customers
  SET
    total_registered_events = total_registered_events + CASE WHEN v_is_first_order_for_event THEN 1 ELSE 0 END,
    total_tickets_bought = total_tickets_bought + p_quantity,
    total_registered_amount = total_registered_amount + v_total_amount
  WHERE id = v_customer_id;

  -- Sinh mã đơn hàng, mã QR bí mật và token tra cứu an toàn
  v_order_code := 'AFC' || to_char(now() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4));
  v_qr_hash := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_lookup_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

  INSERT INTO public.orders (
    order_code, idempotency_key, event_id, location_id, customer_id,
    customer_name, customer_phone, customer_note,
    quantity, unit_price, total_amount, transfer_content,
    proof_storage_path, proof_size_bytes,
    qr_code_hash, lookup_token
  )
  VALUES (
    v_order_code, p_idempotency_key, p_event_id, p_location_id, v_customer_id,
    trim(p_customer_name), v_phone_norm, coalesce(trim(p_customer_note), ''),
    p_quantity, v_loc.ticket_price, v_total_amount,
    coalesce(nullif(trim(p_transfer_content), ''), v_order_code),
    p_proof_storage_path, coalesce(p_proof_size_bytes, 0),
    v_qr_hash, v_lookup_token
  )
  RETURNING id INTO v_order_id;

  -- Đẩy hàng đợi đồng bộ Google Sheets
  PERFORM public.enqueue_order_sync(v_order_id, 'order_upsert');

  RETURN jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'order_id', v_order_id,
    'order_code', v_order_code,
    'lookup_token', v_lookup_token
  );
END;
$$;

-- 4. CHECK-IN BẰNG QR CODE NGUYÊN TỬ (MỖI LẦN QUÉT TRỪ ĐÚNG 1 VÉ)
CREATE OR REPLACE FUNCTION public.process_check_in(
  p_qr_hash text,
  p_event_id uuid,
  p_location_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_event_name text;
  v_loc_name text;
  v_first_checkin_for_event boolean;
  v_staff_name text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_staff_access(p_event_id, p_location_id) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'UNAUTHORIZED',
      'message', 'Bạn không có quyền check-in tại sự kiện hoặc địa điểm này.'
    );
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE qr_code_hash = trim(p_qr_hash)
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'NOT_FOUND',
      'message', 'Mã QR không tồn tại trong hệ thống.'
    );
  END IF;

  IF v_order.event_id <> p_event_id THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'WRONG_EVENT',
      'message', 'Vé không thuộc sự kiện đang chọn.'
    );
  END IF;

  IF v_order.location_id <> p_location_id THEN
    SELECT name INTO v_loc_name FROM public.event_locations WHERE id = v_order.location_id;
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'WRONG_LOCATION',
      'message', format('Vé thuộc địa điểm khác (%s).', coalesce(v_loc_name, 'Không xác định'))
    );
  END IF;

  IF v_order.reconcile_status = 'cancelled' OR v_order.ticket_status = 'cancelled' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'CANCELLED',
      'message', 'Vé đã bị hủy, không được phép check-in.',
      'customer_name', v_order.customer_name,
      'order_code', v_order.order_code
    );
  END IF;

  IF v_order.ticket_status = 'locked' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'LOCKED',
      'message', 'Vé đang bị tạm khóa bởi QTV. Vui lòng liên hệ QTV.',
      'customer_name', v_order.customer_name,
      'order_code', v_order.order_code
    );
  END IF;

  IF v_order.checked_in_count >= v_order.quantity THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'ALL_USED',
      'message', format('Vé đã sử dụng hết %s/%s lượt check-in!', v_order.checked_in_count, v_order.quantity),
      'customer_name', v_order.customer_name,
      'order_code', v_order.order_code,
      'quantity', v_order.quantity,
      'checked_in_count', v_order.checked_in_count,
      'remaining', 0
    );
  END IF;

  -- Kiểm tra đây có phải lần đầu khách tham dự sự kiện này không
  SELECT NOT EXISTS (
    SELECT 1 FROM public.check_in_logs
    WHERE customer_id = v_order.customer_id AND event_id = v_order.event_id AND delta > 0
  ) INTO v_first_checkin_for_event;

  -- Trừ đúng 1 lượt check-in
  UPDATE public.orders
  SET
    checked_in_count = checked_in_count + 1,
    last_checked_in_at = now(),
    last_checked_in_by = auth.uid()
  WHERE id = v_order.id
  RETURNING * INTO v_order;

  INSERT INTO public.check_in_logs(order_id, customer_id, event_id, location_id, staff_id, action, delta)
  VALUES (v_order.id, v_order.customer_id, v_order.event_id, v_order.location_id, auth.uid(), 'check_in', 1);

  IF v_first_checkin_for_event THEN
    UPDATE public.customers
    SET total_attended_events = total_attended_events + 1
    WHERE id = v_order.customer_id;
  END IF;

  SELECT full_name INTO v_staff_name FROM public.profiles WHERE id = auth.uid();
  SELECT name INTO v_event_name FROM public.events WHERE id = v_order.event_id;
  SELECT name INTO v_loc_name FROM public.event_locations WHERE id = v_order.location_id;

  -- Đẩy cập nhật đơn hàng & thêm dòng lịch sử check-in vào Google Sheets
  PERFORM public.enqueue_order_sync(v_order.id, 'order_upsert');
  INSERT INTO public.sheets_sync_queue(entity_type, entity_id, payload)
  VALUES (
    'checkin_append',
    v_order.id,
    jsonb_build_object(
      'order_code', v_order.order_code,
      'customer_code', (SELECT customer_code FROM public.customers WHERE id = v_order.customer_id),
      'customer_name', v_order.customer_name,
      'event_name', v_event_name,
      'location_name', v_loc_name,
      'scanned_at_vn', to_char(now() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI:SS'),
      'staff_name', coalesce(v_staff_name, ''),
      'checked_in_count', v_order.checked_in_count,
      'quantity', v_order.quantity,
      'remaining', v_order.quantity - v_order.checked_in_count
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'code', 'SUCCESS',
    'message', 'Check-in thành công!',
    'order_code', v_order.order_code,
    'customer_name', v_order.customer_name,
    'quantity', v_order.quantity,
    'checked_in_count', v_order.checked_in_count,
    'remaining', v_order.quantity - v_order.checked_in_count,
    'reconcile_status', v_order.reconcile_status
  );
END;
$$;

-- 5. QTV ĐIỀU CHỈNH LƯỢT CHECK-IN BỊ NHẦM
CREATE OR REPLACE FUNCTION public.admin_adjust_check_in(
  p_order_id uuid,
  p_new_count smallint,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_delta smallint;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Không tìm thấy đơn hàng.');
  END IF;

  IF p_new_count < 0 OR p_new_count > v_order.quantity THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Số lượt check-in không hợp lệ.');
  END IF;

  v_delta := p_new_count - v_order.checked_in_count;
  IF v_delta = 0 THEN
    RETURN jsonb_build_object('ok', true, 'message', 'Không có thay đổi.');
  END IF;

  UPDATE public.orders
  SET checked_in_count = p_new_count
  WHERE id = p_order_id;

  INSERT INTO public.check_in_logs(order_id, customer_id, event_id, location_id, staff_id, action, delta, reason)
  VALUES (v_order.id, v_order.customer_id, v_order.event_id, v_order.location_id, auth.uid(), 'admin_adjust', v_delta, coalesce(p_reason, 'QTV điều chỉnh'));

  INSERT INTO public.audit_logs(actor_id, actor_role, action, target_type, target_id, details)
  VALUES (
    auth.uid(), 'admin', 'adjust_checkin', 'order', p_order_id::text,
    jsonb_build_object('old_count', v_order.checked_in_count, 'new_count', p_new_count, 'reason', p_reason)
  );

  PERFORM public.enqueue_order_sync(p_order_id, 'order_upsert');

  RETURN jsonb_build_object('ok', true, 'message', 'Đã điều chỉnh lượt check-in.');
END;
$$;

-- 6. QTV ĐỐI SOÁT THANH TOÁN & HỦY ĐƠN (HOÀN VÉ CHƯA SỬ DỤNG)
CREATE OR REPLACE FUNCTION public.admin_update_reconcile_status(
  p_order_id uuid,
  p_status text,
  p_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_unused integer;
  v_reconciled_sum bigint;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF p_status NOT IN ('pending', 'paid', 'need_check', 'cancelled') THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Trạng thái đối soát không hợp lệ.');
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Không tìm thấy đơn hàng.');
  END IF;

  UPDATE public.orders
  SET
    reconcile_status = p_status,
    reconcile_note = coalesce(p_note, reconcile_note),
    reconciled_at = now(),
    reconciled_by = auth.uid(),
    ticket_status = CASE WHEN p_status = 'cancelled' THEN 'cancelled' ELSE ticket_status END
  WHERE id = p_order_id;

  -- Nếu hủy đơn & chưa từng hoàn vé: chỉ hoàn phần vé chưa sử dụng
  IF p_status = 'cancelled' AND NOT v_order.tickets_restored THEN
    v_unused := greatest(0, v_order.quantity - v_order.checked_in_count);
    UPDATE public.event_locations
    SET remaining_tickets = remaining_tickets + v_unused
    WHERE id = v_order.location_id;

    UPDATE public.orders SET tickets_restored = true WHERE id = p_order_id;
  END IF;

  -- Tính lại tổng tiền thực thu đã đối soát của khách hàng
  SELECT coalesce(sum(total_amount), 0) INTO v_reconciled_sum
  FROM public.orders
  WHERE customer_id = v_order.customer_id AND reconcile_status = 'paid';

  UPDATE public.customers
  SET total_reconciled_amount = v_reconciled_sum
  WHERE id = v_order.customer_id;

  INSERT INTO public.audit_logs(actor_id, actor_role, action, target_type, target_id, details)
  VALUES (
    auth.uid(), 'admin', 'update_reconcile', 'order', p_order_id::text,
    jsonb_build_object('old_status', v_order.reconcile_status, 'new_status', p_status, 'note', p_note)
  );

  PERFORM public.enqueue_order_sync(p_order_id, 'order_upsert');

  RETURN jsonb_build_object('ok', true, 'message', 'Đã cập nhật trạng thái đối soát.');
END;
$$;

-- 7. QTV KHÓA / MỞ KHÓA / HỦY VÉ
CREATE OR REPLACE FUNCTION public.admin_set_ticket_status(
  p_order_id uuid,
  p_ticket_status text,
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_unused integer;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF p_ticket_status NOT IN ('active', 'locked', 'cancelled') THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Trạng thái vé không hợp lệ.');
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Không tìm thấy đơn hàng.');
  END IF;

  UPDATE public.orders
  SET
    ticket_status = p_ticket_status,
    reconcile_status = CASE WHEN p_ticket_status = 'cancelled' THEN 'cancelled' ELSE reconcile_status END
  WHERE id = p_order_id;

  IF p_ticket_status = 'cancelled' AND NOT v_order.tickets_restored THEN
    v_unused := greatest(0, v_order.quantity - v_order.checked_in_count);
    UPDATE public.event_locations
    SET remaining_tickets = remaining_tickets + v_unused
    WHERE id = v_order.location_id;

    UPDATE public.orders SET tickets_restored = true WHERE id = p_order_id;
  END IF;

  INSERT INTO public.audit_logs(actor_id, actor_role, action, target_type, target_id, details)
  VALUES (
    auth.uid(), 'admin', 'set_ticket_status', 'order', p_order_id::text,
    jsonb_build_object('old_status', v_order.ticket_status, 'new_status', p_ticket_status, 'reason', p_reason)
  );

  PERFORM public.enqueue_order_sync(p_order_id, 'order_upsert');

  RETURN jsonb_build_object('ok', true, 'message', 'Đã cập nhật trạng thái vé.');
END;
$$;

-- 8. SAO CHÉP SỰ KIỆN CŨ (KHÔNG SAO CHÉP ĐƠN HÀNG HOẶC LỊCH SỬ CHECK-IN)
CREATE OR REPLACE FUNCTION public.admin_clone_event(
  p_source_event_id uuid,
  p_new_name text,
  p_new_match_name text,
  p_new_date date,
  p_new_time time
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_src public.events%ROWTYPE;
  v_new_event_id uuid;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT * INTO v_src FROM public.events WHERE id = p_source_event_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Source event not found';
  END IF;

  INSERT INTO public.events(
    name, match_name, banner_url, event_date, event_time,
    announcement_title, announcement_content, contact_info, rules, status
  )
  VALUES (
    coalesce(nullif(trim(p_new_name), ''), v_src.name || ' (Bản sao)'),
    coalesce(nullif(trim(p_new_match_name), ''), v_src.match_name),
    v_src.banner_url,
    coalesce(p_new_date, v_src.event_date),
    coalesce(p_new_time, v_src.event_time),
    v_src.announcement_title, v_src.announcement_content, v_src.contact_info, v_src.rules,
    'upcoming'
  )
  RETURNING id INTO v_new_event_id;

  INSERT INTO public.event_locations(
    event_id, name, address, google_maps_url, image_url, note,
    ticket_price, total_tickets, remaining_tickets, max_tickets_per_order, is_open
  )
  SELECT
    v_new_event_id, name, address, google_maps_url, image_url, note,
    ticket_price, total_tickets, total_tickets, max_tickets_per_order, true
  FROM public.event_locations
  WHERE event_id = p_source_event_id;

  INSERT INTO public.audit_logs(actor_id, actor_role, action, target_type, target_id, details)
  VALUES (auth.uid(), 'admin', 'clone_event', 'event', v_new_event_id::text, jsonb_build_object('source_id', p_source_event_id));

  RETURN v_new_event_id;
END;
$$;

-- 9. TRA CỨU VÉ AN TOÀN CHO KHÁCH HÀNG
CREATE OR REPLACE FUNCTION public.lookup_ticket_safe(
  p_lookup_token text DEFAULT NULL,
  p_order_code text DEFAULT NULL,
  p_phone_last4 text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res jsonb;
BEGIN
  IF p_lookup_token IS NOT NULL AND length(trim(p_lookup_token)) >= 16 THEN
    SELECT jsonb_build_object(
      'ok', true,
      'order_code', o.order_code,
      'lookup_token', o.lookup_token,
      'qr_code_hash', o.qr_code_hash,
      'customer_name', o.customer_name,
      'quantity', o.quantity,
      'unit_price', o.unit_price,
      'total_amount', o.total_amount,
      'checked_in_count', o.checked_in_count,
      'remaining_checkins', o.quantity - o.checked_in_count,
      'ticket_status', o.ticket_status,
      'reconcile_status', o.reconcile_status,
      'created_at', o.created_at,
      'event_name', e.name,
      'match_name', e.match_name,
      'banner_url', e.banner_url,
      'event_date', e.event_date,
      'event_time', e.event_time,
      'location_name', l.name,
      'location_address', l.address,
      'google_maps_url', l.google_maps_url
    ) INTO v_res
    FROM public.orders o
    JOIN public.events e ON e.id = o.event_id
    JOIN public.event_locations l ON l.id = o.location_id
    WHERE o.lookup_token = trim(p_lookup_token);
  ELSIF p_order_code IS NOT NULL AND p_phone_last4 IS NOT NULL AND length(trim(p_phone_last4)) = 4 THEN
    SELECT jsonb_build_object(
      'ok', true,
      'order_code', o.order_code,
      'lookup_token', o.lookup_token,
      'qr_code_hash', o.qr_code_hash,
      'customer_name', o.customer_name,
      'quantity', o.quantity,
      'unit_price', o.unit_price,
      'total_amount', o.total_amount,
      'checked_in_count', o.checked_in_count,
      'remaining_checkins', o.quantity - o.checked_in_count,
      'ticket_status', o.ticket_status,
      'reconcile_status', o.reconcile_status,
      'created_at', o.created_at,
      'event_name', e.name,
      'match_name', e.match_name,
      'banner_url', e.banner_url,
      'event_date', e.event_date,
      'event_time', e.event_time,
      'location_name', l.name,
      'location_address', l.address,
      'google_maps_url', l.google_maps_url
    ) INTO v_res
    FROM public.orders o
    JOIN public.events e ON e.id = o.event_id
    JOIN public.event_locations l ON l.id = o.location_id
    WHERE upper(o.order_code) = upper(trim(p_order_code))
      AND right(o.customer_phone, 4) = trim(p_phone_last4);
  END IF;

  IF v_res IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Không tìm thấy vé hoặc thông tin xác thực không khớp.');
  END IF;

  RETURN v_res;
END;
$$;

-- 10. GIÁM SÁT DUNG LƯỢNG DATABASE (500 MB) & STORAGE (1 GB)
CREATE OR REPLACE FUNCTION public.get_storage_and_db_usage()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage
AS $$
DECLARE
  v_db_bytes bigint;
  v_storage_bytes bigint;
  v_proofs_bytes bigint;
  v_proofs_count integer;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT pg_database_size(current_database()) INTO v_db_bytes;

  SELECT coalesce(sum((metadata->>'size')::bigint), 0)
  INTO v_storage_bytes
  FROM storage.objects;

  SELECT coalesce(sum(proof_size_bytes), 0), count(*)
  INTO v_proofs_bytes, v_proofs_count
  FROM public.orders
  WHERE proof_storage_path IS NOT NULL AND proof_deleted_at IS NULL;

  RETURN jsonb_build_object(
    'db_bytes', v_db_bytes,
    'db_limit_bytes', 524288000,
    'storage_bytes', v_storage_bytes,
    'storage_limit_bytes', 1073741824,
    'proofs_bytes', v_proofs_bytes,
    'proofs_count', v_proofs_count
  );
END;
$$;

-- 11. ẨN DANH HÓA DỮ LIỆU KHÁCH HÀNG KHI HẾT HẠN LƯU TRỮ
CREATE OR REPLACE FUNCTION public.admin_anonymize_customer(p_customer_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_anon_phone text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  v_anon_phone := 'ANON-' || substr(replace(p_customer_id::text, '-', ''), 1, 10);

  UPDATE public.customers
  SET
    full_name = 'Khách hàng đã ẩn danh',
    phone_raw = v_anon_phone,
    phone_normalized = v_anon_phone,
    notes = '',
    is_anonymized = true
  WHERE id = p_customer_id;

  UPDATE public.orders
  SET
    customer_name = 'Khách hàng đã ẩn danh',
    customer_phone = v_anon_phone,
    customer_note = ''
  WHERE customer_id = p_customer_id;

  INSERT INTO public.audit_logs(actor_id, actor_role, action, target_type, target_id)
  VALUES (auth.uid(), 'admin', 'anonymize_customer', 'customer', p_customer_id::text);

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- 12. GỘP KHÁCH HÀNG TRÙNG SĐT / ĐIỀU CHỈNH
CREATE OR REPLACE FUNCTION public.admin_merge_customers(
  p_source_customer_id uuid,
  p_target_customer_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF p_source_customer_id = p_target_customer_id THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Không thể gộp cùng một khách hàng.');
  END IF;

  UPDATE public.orders SET customer_id = p_target_customer_id WHERE customer_id = p_source_customer_id;
  UPDATE public.check_in_logs SET customer_id = p_target_customer_id WHERE customer_id = p_source_customer_id;

  -- Tính lại toàn bộ thống kê cho target_customer
  UPDATE public.customers c
  SET
    total_registered_events = (SELECT count(DISTINCT event_id) FROM public.orders WHERE customer_id = c.id AND reconcile_status <> 'cancelled'),
    total_attended_events = (SELECT count(DISTINCT event_id) FROM public.check_in_logs WHERE customer_id = c.id AND delta > 0),
    total_tickets_bought = (SELECT coalesce(sum(quantity), 0) FROM public.orders WHERE customer_id = c.id AND reconcile_status <> 'cancelled'),
    total_registered_amount = (SELECT coalesce(sum(total_amount), 0) FROM public.orders WHERE customer_id = c.id AND reconcile_status <> 'cancelled'),
    total_reconciled_amount = (SELECT coalesce(sum(total_amount), 0) FROM public.orders WHERE customer_id = c.id AND reconcile_status = 'paid')
  WHERE c.id = p_target_customer_id;

  DELETE FROM public.customers WHERE id = p_source_customer_id;

  INSERT INTO public.audit_logs(actor_id, actor_role, action, target_type, target_id, details)
  VALUES (auth.uid(), 'admin', 'merge_customers', 'customer', p_target_customer_id::text, jsonb_build_object('source_id', p_source_customer_id));

  RETURN jsonb_build_object('ok', true);
END;
$$;
