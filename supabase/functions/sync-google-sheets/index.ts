import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { createServiceClient, requireAdminUser } from '../_shared/supabase.ts';
import {
  SHEET_NAMES,
  ServiceAccountCredentials,
  appendSheetRow,
  ensureSheetsInitialized,
  getGoogleAccessToken,
  replaceSheetContent,
  upsertOrderRow,
} from '../_shared/googleSheets.ts';

const RECONCILE_LABELS: Record<string, string> = {
  pending: 'Chưa đối soát',
  paid: 'Đã nhận tiền',
  need_check: 'Cần kiểm tra lại',
  cancelled: 'Đã hủy đơn',
};

function formatOrderRow(p: Record<string, unknown>, stt = 0): (string | number)[] {
  return [
    stt,
    String(p.order_code || ''),
    String(p.created_at_vn || ''),
    String(p.created_time_vn || ''),
    String(p.event_name || ''),
    String(p.match_name || ''),
    String(p.event_date_vn || ''),
    String(p.location_name || ''),
    String(p.customer_name || ''),
    `'${String(p.customer_phone || '')}`, // Giữ số 0 đầu trên Google Sheets
    Number(p.quantity || 0),
    Number(p.unit_price || 0),
    Number(p.total_amount || 0),
    String(p.transfer_content || ''),
    String(p.proof_status || ''),
    RECONCILE_LABELS[String(p.reconcile_status || 'pending')] || String(p.reconcile_status || ''),
    String(p.qr_code_hash || ''),
    Number(p.checked_in_count || 0),
    Number(p.remaining_checkins || 0),
    String(p.checkin_status || ''),
    String(p.last_checked_in_at_vn || ''),
    String(p.last_checked_in_by_name || ''),
    [p.customer_note, p.reconcile_note].filter(Boolean).join(' | '),
  ];
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const action = body.action || 'process_queue';
    const supabase = createServiceClient();

    // Lưu Service Account JSON (chỉ Admin)
    if (action === 'save_credentials') {
      const admin = await requireAdminUser(req);
      if (!admin) return jsonResponse({ ok: false, message: 'Unauthorized' }, 401);

      const { service_account_json } = body;
      if (!service_account_json) {
        return jsonResponse({ ok: false, message: 'Thiếu JSON Service Account.' }, 400);
      }

      let parsed: ServiceAccountCredentials;
      try {
        parsed = typeof service_account_json === 'string'
          ? JSON.parse(service_account_json)
          : service_account_json;
        if (!parsed.client_email || !parsed.private_key) {
          throw new Error('Thiếu client_email hoặc private_key');
        }
      } catch (e) {
        return jsonResponse({ ok: false, message: 'JSON không hợp lệ: ' + (e as Error).message }, 400);
      }

      await supabase.from('system_secrets').upsert({
        key: 'google_service_account_json',
        value: JSON.stringify(parsed),
      });

      return jsonResponse({ ok: true, client_email: parsed.client_email });
    }

    // Kiểm tra cấu hình Google Sheets
    const { data: settings } = await supabase
      .from('system_settings')
      .select('google_sheet_id, google_sheets_enabled')
      .eq('id', 1)
      .single();

    if (!settings?.google_sheets_enabled || !settings?.google_sheet_id) {
      return jsonResponse({ ok: true, skipped: true, reason: 'Google Sheets chưa được bật hoặc thiếu Sheet ID.' });
    }

    const { data: secretRow } = await supabase
      .from('system_secrets')
      .select('value')
      .eq('key', 'google_service_account_json')
      .maybeSingle();

    if (!secretRow?.value) {
      return jsonResponse({ ok: false, message: 'Chưa cấu hình Google Service Account JSON.' }, 400);
    }

    const creds: ServiceAccountCredentials = JSON.parse(secretRow.value);
    const accessToken = await getGoogleAccessToken(creds);
    const sheetId = settings.google_sheet_id;

    await ensureSheetsInitialized(sheetId, accessToken);

    // Đồng bộ toàn bộ 5 sheets theo yêu cầu Admin
    if (action === 'full_sync') {
      const admin = await requireAdminUser(req);
      if (!admin) return jsonResponse({ ok: false, message: 'Unauthorized' }, 401);

      // 1. DANH SÁCH KHÁCH HÀNG
      const { data: customers } = await supabase
        .from('customers')
        .select('*')
        .order('first_registered_at', { ascending: true });

      const customerRows = (customers || []).map((c) => [
        c.customer_code,
        c.full_name,
        `'${c.phone_normalized}`,
        new Date(c.first_registered_at).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
        new Date(c.last_registered_at).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
        c.total_registered_events,
        c.total_attended_events,
        c.total_tickets_bought,
        c.total_registered_amount,
        c.total_reconciled_amount,
        c.notes || '',
      ]);
      await replaceSheetContent(sheetId, accessToken, SHEET_NAMES.CUSTOMERS, customerRows);

      // 2. LỊCH SỬ SỰ KIỆN & THỐNG KÊ DOANH THU
      const { data: events } = await supabase.from('events').select('*, event_locations(*)').order('event_date', { ascending: false });
      const { data: allOrders } = await supabase.from('orders').select('*');

      const eventRows: (string | number)[][] = [];
      const revenueRows: (string | number)[][] = [];

      for (const ev of events || []) {
        const evOrders = (allOrders || []).filter((o) => o.event_id === ev.id);
        const totalCap = (ev.event_locations || []).reduce((s: number, l: { total_tickets: number }) => s + l.total_tickets, 0);
        const validOrders = evOrders.filter((o) => o.reconcile_status !== 'cancelled');
        const cancelledOrders = evOrders.filter((o) => o.reconcile_status === 'cancelled');
        const validTickets = validOrders.reduce((s, o) => s + o.quantity, 0);
        const cancelledTickets = cancelledOrders.reduce((s, o) => s + o.quantity, 0);
        const checkedIn = validOrders.reduce((s, o) => s + o.checked_in_count, 0);
        const regRev = validOrders.reduce((s, o) => s + Number(o.total_amount), 0);
        const paidRev = evOrders.filter((o) => o.reconcile_status === 'paid').reduce((s, o) => s + Number(o.total_amount), 0);

        eventRows.push([
          ev.name,
          ev.match_name,
          ev.event_date,
          ev.status,
          totalCap,
          validTickets,
          cancelledTickets,
          checkedIn,
          Math.max(0, validTickets - checkedIn),
          regRev,
          paidRev,
        ]);

        for (const loc of ev.event_locations || []) {
          const locOrders = evOrders.filter((o) => o.location_id === loc.id);
          const lValid = locOrders.filter((o) => o.reconcile_status !== 'cancelled');
          revenueRows.push([
            ev.name,
            loc.name,
            lValid.length,
            lValid.reduce((s, o) => s + o.quantity, 0),
            lValid.reduce((s, o) => s + Number(o.total_amount), 0),
            locOrders.filter((o) => o.reconcile_status === 'paid').reduce((s, o) => s + Number(o.total_amount), 0),
            locOrders.filter((o) => o.reconcile_status === 'need_check').reduce((s, o) => s + Number(o.total_amount), 0),
            locOrders.filter((o) => o.reconcile_status === 'cancelled').reduce((s, o) => s + Number(o.total_amount), 0),
          ]);
        }
      }

      await replaceSheetContent(sheetId, accessToken, SHEET_NAMES.EVENTS, eventRows);
      await replaceSheetContent(sheetId, accessToken, SHEET_NAMES.REVENUE, revenueRows);
    }

    // Xử lý hàng đợi pending/failed
    const { data: queueItems } = await supabase
      .from('sheets_sync_queue')
      .select('*')
      .in('status', ['pending', 'failed'])
      .lte('next_retry_at', new Date().toISOString())
      .lt('retry_count', 8)
      .order('id', { ascending: true })
      .limit(25);

    let processed = 0;
    let failed = 0;

    for (const item of queueItems || []) {
      await supabase.from('sheets_sync_queue').update({ status: 'processing' }).eq('id', item.id);
      try {
        if (item.entity_type === 'order_upsert' || item.entity_type === 'proof_cleared') {
          const { data: ord } = await supabase
            .from('orders')
            .select('sheets_row_index')
            .eq('id', item.entity_id)
            .maybeSingle();

          const rowValues = formatOrderRow(item.payload);
          const rowIndex = await upsertOrderRow(
            sheetId,
            accessToken,
            rowValues,
            String(item.payload.order_code || ''),
            ord?.sheets_row_index
          );

          if (ord && ord.sheets_row_index !== rowIndex) {
            await supabase.from('orders').update({ sheets_row_index: rowIndex }).eq('id', item.entity_id);
          }
        } else if (item.entity_type === 'checkin_append') {
          const p = item.payload;
          await appendSheetRow(sheetId, accessToken, SHEET_NAMES.CHECKINS, [
            String(p.scanned_at_vn || ''),
            String(p.order_code || ''),
            String(p.customer_code || ''),
            String(p.customer_name || ''),
            String(p.event_name || ''),
            String(p.location_name || ''),
            String(p.staff_name || ''),
            Number(p.checked_in_count || 0),
            Number(p.quantity || 0),
            Number(p.remaining || 0),
          ]);
        }

        await supabase
          .from('sheets_sync_queue')
          .update({ status: 'done', processed_at: new Date().toISOString(), last_error: null })
          .eq('id', item.id);
        processed++;
      } catch (err) {
        const nextRetry = new Date(Date.now() + Math.pow(2, item.retry_count + 1) * 30 * 1000).toISOString();
        await supabase
          .from('sheets_sync_queue')
          .update({
            status: 'failed',
            retry_count: item.retry_count + 1,
            last_error: (err as Error).message,
            next_retry_at: nextRetry,
          })
          .eq('id', item.id);
        failed++;
      }
    }

    return jsonResponse({ ok: true, processed, failed });
  } catch (err) {
    console.error(err);
    return jsonResponse({ ok: false, message: (err as Error).message }, 500);
  }
});
