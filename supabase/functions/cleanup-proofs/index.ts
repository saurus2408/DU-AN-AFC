import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { createServiceClient, requireAdminUser } from '../_shared/supabase.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabase = createServiceClient();
    const authHeader = req.headers.get('Authorization') || '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const isCronService = authHeader === `Bearer ${serviceRoleKey}`;

    let actorId: string | null = null;
    if (!isCronService) {
      const admin = await requireAdminUser(req);
      if (!admin) return jsonResponse({ ok: false, message: 'Unauthorized' }, 401);
      actorId = admin.id;
    }

    const body = await req.json().catch(() => ({}));
    const action = body.action || 'auto_cleanup';

    let targetOrders: { id: string; proof_storage_path: string }[] = [];

    if (action === 'delete_single') {
      const { order_id } = body;
      const { data } = await supabase
        .from('orders')
        .select('id, proof_storage_path')
        .eq('id', order_id)
        .not('proof_storage_path', 'is', null)
        .is('proof_deleted_at', null);
      targetOrders = data || [];
    } else if (action === 'delete_by_event') {
      const { event_id, include_kept = false } = body;
      let query = supabase
        .from('orders')
        .select('id, proof_storage_path')
        .eq('event_id', event_id)
        .not('proof_storage_path', 'is', null)
        .is('proof_deleted_at', null);
      if (!include_kept) {
        query = query.eq('keep_proof', false);
      }
      const { data } = await query;
      targetOrders = data || [];
    } else if (action === 'auto_cleanup') {
      const { data: settings } = await supabase
        .from('system_settings')
        .select('auto_delete_proof_days')
        .eq('id', 1)
        .single();

      const days = settings?.auto_delete_proof_days ?? 7;
      const cutoff = new Date(Date.now() - days * 86400 * 1000).toISOString();

      const { data: endedEvents } = await supabase
        .from('events')
        .select('id')
        .in('status', ['ended', 'archived'])
        .lte('ended_at', cutoff);

      const eventIds = (endedEvents || []).map((e) => e.id);
      if (eventIds.length > 0) {
        const { data } = await supabase
          .from('orders')
          .select('id, proof_storage_path')
          .in('event_id', eventIds)
          .eq('keep_proof', false)
          .not('proof_storage_path', 'is', null)
          .is('proof_deleted_at', null);
        targetOrders = data || [];
      }
    }

    if (targetOrders.length === 0) {
      return jsonResponse({ ok: true, deleted_count: 0 });
    }

    const paths = targetOrders.map((o) => o.proof_storage_path);
    const { error: removeErr } = await supabase.storage.from('payment-proofs').remove(paths);
    if (removeErr) {
      return jsonResponse({ ok: false, message: removeErr.message }, 500);
    }

    const nowIso = new Date().toISOString();
    const ids = targetOrders.map((o) => o.id);
    await supabase
      .from('orders')
      .update({
        proof_storage_path: null,
        proof_size_bytes: 0,
        proof_deleted_at: nowIso,
      })
      .in('id', ids);

    // Đẩy hàng đợi cập nhật Google Sheets cho các đơn đã xóa ảnh
    for (const id of ids) {
      await supabase.rpc('enqueue_order_sync', { p_order_id: id, p_event_type: 'proof_cleared' });
    }

    await supabase.from('audit_logs').insert({
      actor_id: actorId,
      actor_role: actorId ? 'admin' : 'system',
      action: `proof_cleanup_${action}`,
      target_type: 'orders',
      target_id: `${ids.length} orders`,
      details: { order_ids: ids },
    });

    return jsonResponse({ ok: true, deleted_count: ids.length });
  } catch (err) {
    return jsonResponse({ ok: false, message: (err as Error).message }, 500);
  }
});
