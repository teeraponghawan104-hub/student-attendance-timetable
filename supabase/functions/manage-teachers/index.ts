import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function generateAccessCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let raw = "";
  for (let i = 0; i < 8; i++) {
    raw += chars[bytes[i] % chars.length];
  }
  return `TC-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      return new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const { data: callerData, error: callerErr } = await supabaseAdmin.auth.getUser(token);
    const caller = callerData?.user;
    if (callerErr || !caller || caller.app_metadata?.role !== "admin") {
      return new Response(JSON.stringify({ ok: false, error: "Forbidden: admin only" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const action = String(body.action || "");

    if (action === "issue") {
      const email = String(body.email || "").trim().toLowerCase();
      const displayName = String(body.displayName || "").trim();
      if (!email || !email.includes("@")) {
        return new Response(JSON.stringify({ ok: false, error: "กรุณากรอกอีเมลให้ถูกต้อง" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const code = generateAccessCode();
      const role = email === "teeraponghawan104@gmail.com" ? "admin" : "teacher";

      const { data: existingRow } = await supabaseAdmin
        .from("teacher_accounts")
        .select("id")
        .eq("email", email)
        .maybeSingle();

      let userId = existingRow?.id || null;

      if (!userId) {
        const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
          email,
          password: code,
          email_confirm: true,
          app_metadata: { role },
        });
        if (createErr) {
          // If user exists in auth.users without teacher_accounts row, look up via listUsers
          const { data: listData } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
          const found = listData?.users?.find((u) => (u.email || "").toLowerCase() === email);
          if (!found) throw new Error(createErr.message);
          userId = found.id;
          await supabaseAdmin.auth.admin.updateUserById(userId, {
            password: code,
            email_confirm: true,
            ban_duration: "none",
            app_metadata: { role },
          });
        } else {
          userId = created.user.id;
        }
      } else {
        const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
          password: code,
          email_confirm: true,
          ban_duration: "none",
          app_metadata: { role },
        });
        if (updErr) throw new Error(updErr.message);
      }

      const { error: upsertErr } = await supabaseAdmin
        .from("teacher_accounts")
        .upsert(
          {
            id: userId,
            email,
            display_name: displayName,
            role,
            is_active: true,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "id" }
        );
      if (upsertErr) throw new Error(upsertErr.message);

      return new Response(JSON.stringify({ ok: true, id: userId, email, code }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "toggle_active") {
      const teacherId = String(body.teacherId || "");
      const isActive = Boolean(body.isActive);
      if (!teacherId) {
        return new Response(JSON.stringify({ ok: false, error: "Missing teacherId" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (teacherId === caller.id && !isActive) {
        return new Response(JSON.stringify({ ok: false, error: "ไม่สามารถระงับบัญชีผู้ดูแลระบบของตนเองได้" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { error: banErr } = await supabaseAdmin.auth.admin.updateUserById(teacherId, {
        ban_duration: isActive ? "none" : "876000h",
      });
      if (banErr) throw new Error(banErr.message);

      const { error: updErr } = await supabaseAdmin
        .from("teacher_accounts")
        .update({ is_active: isActive, updated_at: new Date().toISOString() })
        .eq("id", teacherId);
      if (updErr) throw new Error(updErr.message);

      return new Response(JSON.stringify({ ok: true, teacherId, isActive }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ ok: false, error: "Unknown action" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: String(err?.message || err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
