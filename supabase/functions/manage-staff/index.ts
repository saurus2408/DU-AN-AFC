import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { createServiceClient, requireAdminUser } from '../_shared/supabase.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const admin = await requireAdminUser(req);
    if (!admin) {
      return jsonResponse({ ok: false, message: 'Không có quyền quản trị viên.' }, 401);
    }

    const body = await req.json();
    const { action } = body;
    const supabase = createServiceClient();

    if (action === 'create_staff') {
      const { username, password, full_name, role = 'staff', assignments = [] } = body;
      if (!username || !password || !full_name) {
        return jsonResponse({ ok: false, message: 'Thiếu tên đăng nhập, mật khẩu hoặc họ tên.' }, 400);
      }

      const cleanUser = String(username).trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
      const email = cleanUser.includes('@') ? cleanUser : `${cleanUser}@afc-offline.local`;

      const { data: created, error: createErr } = await supabase.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name, username: cleanUser },
      });

      if (createErr || !created.user) {
        return jsonResponse({ ok: false, message: createErr?.message || 'Không thể tạo tài khoản.' }, 400);
      }

      const { error: profErr } = await supabase.from('profiles').insert({
        id: created.user.id,
        username: cleanUser,
        email,
        full_name: String(full_name).trim(),
        role: role === 'admin' ? 'admin' : 'staff',
        is_active: true,
      });

      if (profErr) {
        await supabase.auth.admin.deleteUser(created.user.id);
        return jsonResponse({ ok: false, message: profErr.message }, 400);
      }

      if (Array.isArray(assignments) && assignments.length > 0) {
        await supabase.from('staff_assignments').insert(
          assignments.map((a: { event_id: string; location_id?: string | null }) => ({
            staff_id: created.user.id,
            event_id: a.event_id,
            location_id: a.location_id || null,
          }))
        );
      }

      await supabase.from('audit_logs').insert({
        actor_id: admin.id,
        actor_role: 'admin',
        action: 'create_staff',
        target_type: 'profile',
        target_id: created.user.id,
        details: { username: cleanUser, role },
      });

      return jsonResponse({ ok: true, user_id: created.user.id, email });
    }

    if (action === 'reset_password') {
      const { user_id, new_password } = body;
      if (!user_id || !new_password || String(new_password).length < 6) {
        return jsonResponse({ ok: false, message: 'Mật khẩu mới tối thiểu 6 ký tự.' }, 400);
      }
      const { error } = await supabase.auth.admin.updateUserById(user_id, { password: new_password });
      if (error) return jsonResponse({ ok: false, message: error.message }, 400);

      await supabase.from('audit_logs').insert({
        actor_id: admin.id,
        actor_role: 'admin',
        action: 'reset_staff_password',
        target_type: 'profile',
        target_id: user_id,
      });

      return jsonResponse({ ok: true });
    }

    if (action === 'toggle_active') {
      const { user_id, is_active } = body;
      if (user_id === admin.id && !is_active) {
        return jsonResponse({ ok: false, message: 'Không thể tự khóa tài khoản đang đăng nhập.' }, 400);
      }
      const { error } = await supabase.from('profiles').update({ is_active: !!is_active }).eq('id', user_id);
      if (error) return jsonResponse({ ok: false, message: error.message }, 400);

      await supabase.from('audit_logs').insert({
        actor_id: admin.id,
        actor_role: 'admin',
        action: 'toggle_staff_active',
        target_type: 'profile',
        target_id: user_id,
        details: { is_active: !!is_active },
      });

      return jsonResponse({ ok: true });
    }

    if (action === 'update_assignments') {
      const { user_id, assignments = [] } = body;
      await supabase.from('staff_assignments').delete().eq('staff_id', user_id);
      if (Array.isArray(assignments) && assignments.length > 0) {
        const { error } = await supabase.from('staff_assignments').insert(
          assignments.map((a: { event_id: string; location_id?: string | null }) => ({
            staff_id: user_id,
            event_id: a.event_id,
            location_id: a.location_id || null,
          }))
        );
        if (error) return jsonResponse({ ok: false, message: error.message }, 400);
      }
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ ok: false, message: 'Action không hợp lệ.' }, 400);
  } catch (err) {
    return jsonResponse({ ok: false, message: (err as Error).message }, 500);
  }
});
