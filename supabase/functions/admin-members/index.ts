import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.1";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

const MEMBER_DOMAIN = "members.apumun.app";
const ROLES = ["admin_board", "dept_head", "member"];
const COLORS = ["blue", "gold", "teal", "navy", "crimson"];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" }
  });
}

function getSecretKey() {
  const rawSecrets = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (rawSecrets) {
    try {
      const parsed = JSON.parse(rawSecrets);
      if (parsed?.default) return String(parsed.default);
    } catch {}
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}

function normalizeEmail(raw: string) {
  const v = String(raw || "").trim().toLowerCase();
  if (!v) return "";
  return v.includes("@") ? v : `${v}@${MEMBER_DOMAIN}`;
}

function shownId(email: string) {
  const suffix = `@${MEMBER_DOMAIN}`;
  return email.endsWith(suffix) ? email.slice(0, -suffix.length) : email;
}

function makeMemberId() {
  return `APUMUN-${crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return json({ error: "Missing authorization token." }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const secretKey = getSecretKey();
  if (!supabaseUrl || !secretKey) return json({ error: "Server auth configuration incomplete." }, 500);

  const admin = createClient(supabaseUrl, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  const { data: userRes, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !userRes?.user) return json({ error: "Invalid or expired session." }, 401);

  const { data: caller, error: callerErr } = await admin
    .from("club_users")
    .select("auth_uid, member_id, email, name, role, department_id, active")
    .eq("auth_uid", userRes.user.id)
    .maybeSingle();

  if (callerErr || !caller || !caller.active || caller.role !== "admin_board") {
    return json({ error: "Only active Admin / Board members can manage member accounts." }, 403);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body." }, 400);
  }

  const action = String(body.action || "");

  if (action === "create") {
    const name = String(body.name || "").trim();
    const title = String(body.title || "Member").trim();
    const role = String(body.role || "member");
    const departmentId = String(body.departmentId || "").trim();
    const color = COLORS.includes(String(body.color)) ? String(body.color) : "blue";
    const active = body.active === undefined ? true : Boolean(body.active);
    const password = String(body.password || "").trim();
    const memberId = makeMemberId();
    const rawLogin = String(body.email || "").trim() || memberId.toLowerCase();
    const email = normalizeEmail(rawLogin);

    if (!name || name.length > 100) return json({ error: "Enter a member name (up to 100 characters)." }, 400);
    if (!title || title.length > 80) return json({ error: "Enter a position title (up to 80 characters)." }, 400);
    if (!ROLES.includes(role)) return json({ error: "Choose a valid club role." }, 400);
    if (password.length < 8 || password.length > 64) return json({ error: "Set a password between 8 and 64 characters." }, 400);
    if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)) return json({ error: "Enter a valid username or email address." }, 400);

    const { data: dept } = await admin.from("departments").select("id, head_member_id").eq("id", departmentId).maybeSingle();
    if (!dept) return json({ error: "Selected department not found." }, 400);

    const { data: dup } = await admin.from("members").select("id").ilike("email", email).maybeSingle();
    if (dup) return json({ error: "A club member with this username or email already exists." }, 409);

    const { data: createdAuth, error: createAuthErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: name }
    });
    if (createAuthErr || !createdAuth?.user?.id) {
      return json({ error: createAuthErr?.message || "Could not create login account." }, 400);
    }

    const newUid = createdAuth.user.id;
    const now = new Date().toISOString();

    const { error: memErr } = await admin.from("members").insert({
      id: memberId,
      name,
      email,
      role,
      title,
      department_id: departmentId,
      color,
      active,
      points: 0,
      strikes: 0,
      created_at: now,
      updated_at: now
    });
    if (memErr) {
      await admin.auth.admin.deleteUser(newUid).catch(() => {});
      return json({ error: memErr.message }, 400);
    }

    const { error: cuErr } = await admin.from("club_users").insert({
      auth_uid: newUid,
      member_id: memberId,
      email,
      name,
      role,
      department_id: departmentId,
      active,
      created_at: now
    });
    if (cuErr) {
      await admin.from("members").delete().eq("id", memberId);
      await admin.auth.admin.deleteUser(newUid).catch(() => {});
      return json({ error: cuErr.message }, 400);
    }

    if (role === "dept_head" && !dept.head_member_id) {
      await admin.from("departments").update({ head_member_id: memberId, updated_at: now }).eq("id", departmentId);
    }
    if (!active) {
      await admin.auth.admin.updateUserById(newUid, { ban_duration: "876000h" }).catch(() => {});
    }

    return json({ id: memberId, email, loginId: shownId(email), authUid: newUid }, 201);
  }

  if (action === "update_member") {
    const memberId = String(body.memberId || "").trim();
    const name = String(body.name || "").trim();
    const title = String(body.title || "Member").trim();
    const role = String(body.role || "member");
    const departmentId = String(body.departmentId || "").trim();
    const color = COLORS.includes(String(body.color)) ? String(body.color) : "blue";
    const active = body.active === undefined ? true : Boolean(body.active);

    if (!memberId || !name || !ROLES.includes(role)) return json({ error: "Invalid member update input." }, 400);

    const { data: existing } = await admin.from("members").select("*").eq("id", memberId).maybeSingle();
    if (!existing) return json({ error: "Member not found." }, 404);

    if (existing.id === caller.member_id && (!active || role !== "admin_board")) {
      return json({ error: "You cannot deactivate or demote your own Admin / Board account." }, 400);
    }

    const { data: dept } = await admin.from("departments").select("id, name, head_member_id").eq("id", departmentId).maybeSingle();
    if (!dept) return json({ error: "Choose a valid department." }, 400);

    const now = new Date().toISOString();
    const { error: memErr } = await admin.from("members").update({
      name,
      title,
      role,
      department_id: departmentId,
      color,
      active,
      updated_at: now
    }).eq("id", memberId);
    if (memErr) return json({ error: memErr.message }, 400);

    await admin.from("club_users").update({
      name,
      role,
      department_id: departmentId,
      active
    }).eq("member_id", memberId);

    if (existing.department_id !== departmentId || role === "member" || !active) {
      await admin.from("departments")
        .update({ head_member_id: "", updated_at: now })
        .eq("head_member_id", memberId);
    }
    if (role === "dept_head" && active && !dept.head_member_id) {
      await admin.from("departments").update({ head_member_id: memberId, updated_at: now }).eq("id", departmentId);
    }

    const taskPatch: Record<string, unknown> = { assignee_name: name, updated_at: now };
    if (existing.department_id !== departmentId) {
      taskPatch.department_id = departmentId;
      taskPatch.department_name = dept.name;
    }
    await admin.from("tasks").update(taskPatch).eq("assignee_id", memberId);

    const scorePatch: Record<string, unknown> = { member_name: name };
    if (existing.department_id !== departmentId) scorePatch.department_id = departmentId;
    await admin.from("score_records").update(scorePatch).eq("member_id", memberId);

    const { data: cu } = await admin.from("club_users").select("auth_uid").eq("member_id", memberId).maybeSingle();
    if (cu?.auth_uid) {
      await admin.auth.admin.updateUserById(cu.auth_uid, {
        ban_duration: active ? "none" : "876000h"
      }).catch(() => {});
    }

    return json({ ok: true, id: memberId });
  }

  if (action === "reset_password") {
    const memberId = String(body.memberId || "").trim();
    const password = String(body.password || "").trim();
    if (!memberId) return json({ error: "Member ID is required." }, 400);
    if (password.length < 8 || password.length > 64) return json({ error: "Password must be between 8 and 64 characters." }, 400);

    const { data: cu } = await admin.from("club_users").select("auth_uid, email, name").eq("member_id", memberId).maybeSingle();
    if (!cu?.auth_uid) return json({ error: "No linked login account found for this member." }, 404);

    const { error: updErr } = await admin.auth.admin.updateUserById(cu.auth_uid, {
      password,
      email_confirm: true
    });
    if (updErr) return json({ error: updErr.message }, 400);

    return json({ ok: true, memberId, email: cu.email, loginId: shownId(cu.email) });
  }

  return json({ error: "Unsupported action." }, 400);
});
