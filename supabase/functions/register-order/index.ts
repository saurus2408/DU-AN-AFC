import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { createServiceClient } from '../_shared/supabase.ts';

const ALLOWED_MIME = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const MAX_BYTES = 2 * 1024 * 1024; // 2MB

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const formData = await req.formData();
    const idempotencyKey = String(formData.get('idempotency_key') || '');
    const eventId = String(formData.get('event_id') || '');
    const locationId = String(formData.get('location_id') || '');
    const customerName = String(formData.get('customer_name') || '');
    const customerPhone = String(formData.get('customer_phone') || '');
    const customerNote = String(formData.get('customer_note') || '');
    const quantity = parseInt(String(formData.get('quantity') || '0'), 10);
    const transferContent = String(formData.get('transfer_content') || '');
    const proofFile = formData.get('proof_file') as File | null;

    if (!idempotencyKey || !eventId || !locationId || !customerName || !customerPhone || !quantity) {
      return jsonResponse({ ok: false, message: 'Thiếu thông tin bắt buộc.' }, 400);
    }

    if (!proofFile || proofFile.size === 0) {
      return jsonResponse({ ok: false, message: 'Vui lòng tải lên ảnh minh chứng chuyển khoản.' }, 400);
    }

    if (!ALLOWED_MIME.has(proofFile.type.toLowerCase())) {
      return jsonResponse({ ok: false, message: 'Định dạng ảnh không hợp lệ (chỉ hỗ trợ JPG, PNG, WEBP).' }, 400);
    }

    if (proofFile.size > MAX_BYTES) {
      return jsonResponse({ ok: false, message: 'Ảnh minh chứng vượt quá dung lượng tối đa 2MB.' }, 400);
    }

    const supabase = createServiceClient();

    // Kiểm tra trùng idempotency trước khi upload ảnh
    const { data: existingOrder } = await supabase
      .from('orders')
      .select('id, order_code, lookup_token')
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle();

    if (existingOrder) {
      return jsonResponse({
        ok: true,
        duplicate: true,
        order_id: existingOrder.id,
        order_code: existingOrder.order_code,
        lookup_token: existingOrder.lookup_token,
      });
    }

    const ext = proofFile.type === 'image/png' ? 'png' : proofFile.type === 'image/webp' ? 'webp' : 'jpg';
    const storagePath = `${eventId}/${crypto.randomUUID()}.${ext}`;
    const fileBuffer = await proofFile.arrayBuffer();

    const { error: uploadErr } = await supabase.storage
      .from('payment-proofs')
      .upload(storagePath, fileBuffer, {
        contentType: proofFile.type,
        upsert: false,
      });

    if (uploadErr) {
      return jsonResponse({ ok: false, message: 'Không thể lưu ảnh minh chứng: ' + uploadErr.message }, 500);
    }

    const { data: rpcRes, error: rpcErr } = await supabase.rpc('register_ticket_order', {
      p_idempotency_key: idempotencyKey,
      p_event_id: eventId,
      p_location_id: locationId,
      p_customer_name: customerName,
      p_customer_phone: customerPhone,
      p_customer_note: customerNote,
      p_quantity: quantity,
      p_transfer_content: transferContent,
      p_proof_storage_path: storagePath,
      p_proof_size_bytes: proofFile.size,
    });

    if (rpcErr || !rpcRes?.ok) {
      // Xóa ảnh vừa upload nếu tạo đơn thất bại
      await supabase.storage.from('payment-proofs').remove([storagePath]);
      return jsonResponse(
        {
          ok: false,
          code: rpcRes?.code || 'REGISTER_FAILED',
          message: rpcRes?.message || rpcErr?.message || 'Đăng ký thất bại.',
        },
        400
      );
    }

    // Kích hoạt đồng bộ Google Sheets bất đồng bộ (không chặn khách hàng)
    const fnUrl = `${Deno.env.get('SUPABASE_URL')}/functions/v1/sync-google-sheets`;
    const syncPromise = fetch(fnUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
      },
      body: JSON.stringify({ action: 'process_queue' }),
    }).catch((e) => console.error('Background sheet sync error:', e));

    // @ts-ignore EdgeRuntime có sẵn trên Supabase
    if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime.waitUntil) {
      // @ts-ignore
      EdgeRuntime.waitUntil(syncPromise);
    }

    return jsonResponse(rpcRes, 200);
  } catch (err) {
    console.error(err);
    return jsonResponse({ ok: false, message: 'Lỗi hệ thống: ' + (err as Error).message }, 500);
  }
});
