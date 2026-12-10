import {
  ROLES, uid, shownId,
  validateDepartmentInput, validateDepartmentRemove,
  validateMemberInput, validateTaskCreate, validateTaskEdit, validateTaskDelete,
  memberTaskTransition, verifyTaskTransition,
  validateScoreRecordInput, validateEvidenceFile
} from './domain.js';

const SUPABASE_ESM_FALLBACK = 'https://esm.sh/@supabase/supabase-js@2.49.1';

export function makeUniqueMemberId() {
  return `APUMUN-${uid().replace(/-/g, '').slice(0, 6).toUpperCase()}`;
}

export const mapDepartmentFromDb = row => ({
  id: row.id,
  name: row.name,
  code: row.code,
  description: row.description || '',
  color: row.color || 'blue',
  headMemberId: row.head_member_id || '',
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

export const mapMemberFromDb = row => ({
  id: row.id,
  name: row.name,
  email: row.email,
  role: row.role,
  title: row.title || 'Member',
  departmentId: row.department_id,
  color: row.color || 'blue',
  active: row.active !== false,
  points: Number(row.points || 0),
  strikes: Number(row.strikes || 0),
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

export const mapTaskFromDb = row => ({
  id: row.id,
  departmentId: row.department_id,
  departmentName: row.department_name,
  assigneeId: row.assignee_id,
  assigneeName: row.assignee_name,
  assigneeEmail: row.assignee_email,
  title: row.title,
  description: row.description,
  deadline: String(row.deadline || '').slice(0, 10),
  priority: row.priority || 'medium',
  status: row.status,
  evidenceLinks: Array.isArray(row.evidence_links) ? row.evidence_links : [],
  submissionFiles: Array.isArray(row.submission_files) ? row.submission_files : [],
  submissionNotes: row.submission_notes || '',
  submittedByUid: row.submitted_by_uid || null,
  submittedByEmail: row.submitted_by_email || null,
  submittedByName: row.submitted_by_name || '',
  submittedAt: row.submitted_at || null,
  verifiedByUid: row.verified_by_uid || null,
  verifiedByName: row.verified_by_name || '',
  verifiedAt: row.verified_at || null,
  verificationComment: row.verification_comment || '',
  weekKey: row.week_key || '',
  verifiedWeekKey: row.verified_week_key || null,
  createdByUid: row.created_by_uid || '',
  createdByName: row.created_by_name || '',
  createdByRole: row.created_by_role || '',
  history: Array.isArray(row.history) ? row.history : [],
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

export const mapTaskToDb = (task, id) => ({
  id: id || task.id,
  department_id: task.departmentId,
  department_name: task.departmentName,
  assignee_id: task.assigneeId,
  assignee_name: task.assigneeName,
  assignee_email: task.assigneeEmail,
  title: task.title,
  description: task.description,
  deadline: task.deadline,
  priority: task.priority,
  status: task.status,
  evidence_links: task.evidenceLinks || [],
  submission_files: task.submissionFiles || [],
  submission_notes: task.submissionNotes || '',
  submitted_by_uid: task.submittedByUid || null,
  submitted_by_email: task.submittedByEmail || null,
  submitted_by_name: task.submittedByName || '',
  submitted_at: task.submittedAt || null,
  verified_by_uid: task.verifiedByUid || null,
  verified_by_name: task.verifiedByName || '',
  verified_at: task.verifiedAt || null,
  verification_comment: task.verificationComment || '',
  week_key: task.weekKey,
  verified_week_key: task.verifiedWeekKey || null,
  created_by_uid: task.createdByUid || '',
  created_by_name: task.createdByName || '',
  created_by_role: task.createdByRole || '',
  history: task.history || [],
  created_at: task.createdAt,
  updated_at: task.updatedAt
});

export const mapScoreRecordFromDb = row => ({
  id: row.id,
  memberId: row.member_id,
  memberName: row.member_name,
  memberEmail: row.member_email,
  departmentId: row.department_id,
  type: row.type,
  delta: Number(row.delta || 0),
  severity: row.severity || '',
  category: row.category || '',
  reason: row.reason || '',
  relatedTaskId: row.related_task_id || '',
  date: String(row.date || '').slice(0, 10),
  weekKey: row.week_key || '',
  recordedByUid: row.recorded_by_uid || '',
  recordedByName: row.recorded_by_name || '',
  recordedByRole: row.recorded_by_role || '',
  recordedByEmail: row.recorded_by_email || '',
  createdAt: row.created_at
});

export function isSupabaseConfigured(config) {
  const url = String(config?.supabaseUrl || '').trim();
  const key = String(config?.supabaseKey || '').trim();
  return Boolean(
    config?.supabaseEnabled
    && url.startsWith('https://')
    && !url.includes('YOUR_')
    && key.length >= 20
    && !key.includes('YOUR_')
  );
}

async function resolveCreateClient() {
  if (typeof globalThis.supabase?.createClient === 'function') {
    return globalThis.supabase.createClient;
  }
  const mod = await import(SUPABASE_ESM_FALLBACK);
  if (typeof mod?.createClient !== 'function') {
    throw new Error('Could not load Supabase JavaScript SDK. Check your internet connection.');
  }
  return mod.createClient;
}

export async function fetchSupabaseAuthCapabilities(config) {
  try {
    const res = await fetch(`${config.supabaseUrl}/auth/v1/settings`, {
      headers: { apikey: config.supabaseKey }
    });
    if (!res.ok) return { reachable: false, googleEnabled: false };
    const data = await res.json();
    return {
      reachable: true,
      googleEnabled: Boolean(config.googleAuthEnabled && data?.external?.google === true),
      emailEnabled: data?.external?.email !== false
    };
  } catch {
    return { reachable: false, googleEnabled: false };
  }
}

export async function createSupabaseStore(config, onAuth, onError) {
  if (!isSupabaseConfigured(config)) {
    throw new Error('Complete supabase-config.js with your Supabase Project URL and Publishable key first.');
  }

  const [createClient, capabilities] = await Promise.all([
    resolveCreateClient(),
    fetchSupabaseAuthCapabilities(config)
  ]);

  const client = createClient(config.supabaseUrl, config.supabaseKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  });

  let activeUser = null;
  let lastAuthKey = '__init__';
  let authGeneration = 0;
  let realtimeChannel = null;
  let activeCallback = null;
  let activeError = null;

  function stopRealtime() {
    if (realtimeChannel) {
      client.removeChannel(realtimeChannel).catch(() => {});
      realtimeChannel = null;
    }
    activeCallback = null;
    activeError = null;
  }

  async function identify(sessionUser, { force = false } = {}) {
    const key = sessionUser?.id || '';
    if (!force && key === lastAuthKey) return;
    lastAuthKey = key;

    const generation = ++authGeneration;
    stopRealtime();
    activeUser = null;
    if (!sessionUser) { onAuth(null, api); return; }

    try {
      const { data: clubRow, error } = await client
        .from('club_users')
        .select('member_id, email, name, role, department_id, active')
        .eq('auth_uid', sessionUser.id)
        .maybeSingle();

      if (generation !== authGeneration) return;
      if (error) throw error;

      if (!clubRow || clubRow.active !== true || !ROLES.includes(clubRow.role)) {
        activeUser = {
          uid: sessionUser.id,
          email: (sessionUser.email || '').toLowerCase(),
          role: 'unassigned',
          name: sessionUser.user_metadata?.full_name || sessionUser.email || 'User'
        };
        onAuth(activeUser, api);
        return;
      }

      activeUser = {
        uid: sessionUser.id,
        email: clubRow.email.toLowerCase(),
        name: clubRow.name || 'Club Member',
        role: clubRow.role,
        departmentId: clubRow.department_id || '',
        memberId: clubRow.member_id || ''
      };
      onAuth(activeUser, api);
    } catch (err) {
      if (generation === authGeneration) onError(err);
    }
  }

  function requireActor() {
    if (!activeUser || !ROLES.includes(activeUser.role)) {
      throw new Error('Active APU MUN Club account required.');
    }
    return activeUser;
  }

  async function invokeAdminMembers(payload) {
    const { data: sessData } = await client.auth.getSession();
    const token = sessData?.session?.access_token;
    if (!token) throw new Error('Your session expired. Please sign in again.');

    const res = await fetch(`${config.supabaseUrl}/functions/v1/admin-members`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: config.supabaseKey,
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify(payload)
    });

    let body = null;
    try { body = await res.json(); } catch {}
    if (!res.ok) {
      throw new Error(body?.error || `Member management request failed (HTTP ${res.status}).`);
    }
    return body;
  }

  async function fetchScopedSnapshot() {
    const [deptRes, memRes, taskRes, scoreRes] = await Promise.all([
      client.from('departments').select('*').order('created_at', { ascending: true }),
      client.from('members').select('*').order('name', { ascending: true }),
      client.from('tasks').select('*').order('deadline', { ascending: true }),
      client.from('score_records').select('*').order('created_at', { ascending: false })
    ]);
    if (deptRes.error) throw deptRes.error;
    if (memRes.error) throw memRes.error;
    if (taskRes.error) throw taskRes.error;
    if (scoreRes.error) throw scoreRes.error;
    return {
      departments: (deptRes.data || []).map(mapDepartmentFromDb),
      members: (memRes.data || []).map(mapMemberFromDb),
      tasks: (taskRes.data || []).map(mapTaskFromDb),
      scoreRecords: (scoreRes.data || []).map(mapScoreRecordFromDb)
    };
  }

  async function refreshNow() {
    if (!activeCallback) return;
    try {
      const snap = await fetchScopedSnapshot();
      activeCallback(snap);
    } catch (err) {
      if (activeError) activeError(err);
    }
  }

  async function uploadEvidence(taskId, departmentId, file) {
    validateEvidenceFile(file);
    const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-100);
    const path = `${departmentId}/${taskId}/${uid()}-${cleanName}`;
    const { error } = await client.storage.from('mun-evidence').upload(path, file, {
      contentType: file.type || 'application/octet-stream',
      upsert: false
    });
    if (error) throw error;
    return { id: path, name: file.name, size: file.size, type: file.type || 'application/octet-stream', path };
  }

  const api = {
    mode: 'supabase',
    capabilities,
    isGoogleEnabled() {
      return Boolean(capabilities.googleEnabled);
    },
    async login(email, password) {
      const { error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
    },
    async loginWithGoogle() {
      if (!capabilities.googleEnabled) {
        throw new Error('Google Sign-In is not enabled for this club workspace. Sign in with your club email/username and password.');
      }
      const { error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin + window.location.pathname }
      });
      if (error) throw error;
    },
    async logout() {
      stopRealtime();
      activeUser = null;
      lastAuthKey = '';
      await client.auth.signOut();
    },
    async setOwnPassword(password) {
      if (!activeUser) throw new Error('Sign in required.');
      const clean = String(password || '');
      if (clean.length < 8) throw new Error('Password must be at least 8 characters.');
      if (clean.length > 64) throw new Error('Password must be 64 characters or fewer.');
      const { error } = await client.auth.updateUser({ password: clean });
      if (error) throw error;
    },
    async bootstrapFirstAdmin(name) {
      const { data, error } = await client.rpc('bootstrap_first_admin', { p_name: name || 'Secretary-General' });
      if (error) throw error;
      const { data: sess } = await client.auth.getSession();
      await identify(sess?.session?.user || null, { force: true });
      return data;
    },

    subscribe(user, callback, error) {
      stopRealtime();
      if (user?.role) activeUser = { ...activeUser, ...user };
      activeCallback = callback;
      activeError = error;

      refreshNow();

      realtimeChannel = client
        .channel(`apu-mun-${user.uid || Date.now()}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'departments' }, () => refreshNow())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'members' }, () => refreshNow())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => refreshNow())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'score_records' }, () => refreshNow())
        .subscribe();

      return () => stopRealtime();
    },

    async createDepartment(input) {
      const act = requireActor();
      const { data: deptRows } = await client.from('departments').select('*');
      const allDepts = (deptRows || []).map(mapDepartmentFromDb);
      const dept = validateDepartmentInput(input, act, null, allDepts);
      const { data: newId, error } = await client.rpc('save_department_safe', {
        p_id: '',
        p_name: dept.name,
        p_code: dept.code,
        p_description: dept.description,
        p_color: dept.color,
        p_head_member_id: dept.headMemberId || ''
      });
      if (error) throw error;
      await refreshNow();
      return newId;
    },
    async updateDepartment(id, input) {
      const act = requireActor();
      const { data: deptRows } = await client.from('departments').select('*');
      const allDepts = (deptRows || []).map(mapDepartmentFromDb);
      const existing = allDepts.find(d => d.id === id);
      if (!existing) throw new Error('Department not found.');
      const updated = validateDepartmentInput(input, act, existing, allDepts);
      const { error } = await client.rpc('save_department_safe', {
        p_id: id,
        p_name: updated.name,
        p_code: updated.code,
        p_description: updated.description,
        p_color: updated.color,
        p_head_member_id: updated.headMemberId || ''
      });
      if (error) throw error;
      await refreshNow();
    },
    async removeDepartment(id, { reassignToId = '' } = {}) {
      const act = requireActor();
      const snap = await fetchScopedSnapshot();
      validateDepartmentRemove(id, snap, act, { reassignToId });
      const { error } = await client.rpc('remove_department_safe', {
        p_department_id: id,
        p_reassign_to_id: reassignToId || ''
      });
      if (error) throw error;
      await refreshNow();
    },
    async createMember(input, { password = '' } = {}) {
      const act = requireActor();
      const snap = await fetchScopedSnapshot();
      const cleanPwd = String(password || '').trim();
      if (cleanPwd.length < 8 || cleanPwd.length > 64) {
        throw new Error('Set a password between 8 and 64 characters.');
      }
      const member = validateMemberInput(input, snap.departments, act, null, snap.members);
      if (snap.members.some(m => m.email.toLowerCase() === member.email.toLowerCase())) {
        throw new Error('A club member with this username or email already exists.');
      }
      const result = await invokeAdminMembers({
        action: 'create',
        name: member.name,
        title: member.title,
        email: member.email,
        password: cleanPwd,
        role: member.role,
        departmentId: member.departmentId,
        color: member.color,
        active: member.active
      });
      await refreshNow();
      return {
        id: result.id,
        email: result.email,
        loginId: result.loginId || shownId(result.email),
        password: cleanPwd
      };
    },
    async updateMember(id, input) {
      const act = requireActor();
      const snap = await fetchScopedSnapshot();
      const existing = snap.members.find(m => m.id === id);
      if (!existing) throw new Error('Member not found.');
      const updated = validateMemberInput({ ...existing, ...input, email: existing.email }, snap.departments, act, existing, snap.members);
      await invokeAdminMembers({
        action: 'update_member',
        memberId: id,
        name: updated.name,
        title: updated.title,
        role: updated.role,
        departmentId: updated.departmentId,
        color: updated.color,
        active: updated.active
      });
      await refreshNow();
    },
    async resetMemberPassword(memberId, password) {
      const act = requireActor();
      if (act.role !== 'admin_board') throw new Error('Only Admin / Board members can reset member passwords.');
      const cleanPwd = String(password || '').trim();
      if (cleanPwd.length < 8 || cleanPwd.length > 64) {
        throw new Error('Password must be between 8 and 64 characters.');
      }
      const result = await invokeAdminMembers({
        action: 'reset_password',
        memberId,
        password: cleanPwd
      });
      return { ...result, password: cleanPwd };
    },
    async createTasks(input, { departments = [], members = [] } = {}) {
      const act = requireActor();
      const tasks = validateTaskCreate(input, departments, members, act);
      const rows = tasks.map(t => mapTaskToDb(t, `mun-task-${uid().slice(0, 8)}`));
      const { error } = await client.from('tasks').insert(rows);
      if (error) throw error;
      await refreshNow();
      return rows.map(r => r.id);
    },
    async updateTask(id, changes) {
      const act = requireActor();
      const { data: row, error: getErr } = await client.from('tasks').select('*').eq('id', id).single();
      if (getErr || !row) throw new Error('Task not found.');
      const patch = validateTaskEdit(mapTaskFromDb(row), changes, act);
      const dbPatch = { updated_at: patch.updatedAt };
      if ('title' in patch) dbPatch.title = patch.title;
      if ('description' in patch) dbPatch.description = patch.description;
      if ('deadline' in patch) dbPatch.deadline = patch.deadline;
      if ('priority' in patch) dbPatch.priority = patch.priority;
      if ('weekKey' in patch) dbPatch.week_key = patch.weekKey;
      const { error } = await client.from('tasks').update(dbPatch).eq('id', id);
      if (error) throw error;
      await refreshNow();
    },
    async deleteTask(id) {
      const act = requireActor();
      const { data: row, error: getErr } = await client.from('tasks').select('*').eq('id', id).single();
      if (getErr || !row) throw new Error('Task not found.');
      validateTaskDelete(mapTaskFromDb(row), act);
      const { error } = await client.from('tasks').delete().eq('id', id);
      if (error) throw error;
      await refreshNow();
    },
    async updateMemberTaskStatus(id, nextStatus, submission = {}, filesInput = []) {
      const act = requireActor();
      const { data: row, error: getErr } = await client.from('tasks').select('*').eq('id', id).single();
      if (getErr || !row) throw new Error('Task not found.');
      const current = mapTaskFromDb(row);

      const fileList = Array.isArray(filesInput) ? filesInput : (filesInput ? [filesInput] : []);
      const uploaded = [];
      for (const file of fileList) {
        if (!file?.size) continue;
        uploaded.push(await uploadEvidence(id, current.departmentId, file));
      }

      const existingFiles = current.submissionFiles || [];
      const keptExisting = Array.isArray(submission.keepFileKeys)
        ? existingFiles.filter((f, i) => submission.keepFileKeys.includes(f.path || f.id || String(i)))
        : (Array.isArray(submission.keepExistingFiles) ? submission.keepExistingFiles : existingFiles);

      const updated = memberTaskTransition(current, act, nextStatus, {
        ...submission,
        submissionFiles: [...keptExisting, ...uploaded]
      });

      const { error } = await client.from('tasks').update({
        status: updated.status,
        evidence_links: updated.evidenceLinks,
        submission_files: updated.submissionFiles,
        submission_notes: updated.submissionNotes,
        submitted_by_uid: updated.submittedByUid,
        submitted_by_email: updated.submittedByEmail,
        submitted_by_name: updated.submittedByName,
        submitted_at: updated.submittedAt,
        week_key: updated.weekKey,
        updated_at: updated.updatedAt,
        history: updated.history
      }).eq('id', id);
      if (error) throw error;
      await refreshNow();
    },
    async verifyTask(id, decision, comment = '') {
      const act = requireActor();
      const { data: row, error: getErr } = await client.from('tasks').select('*').eq('id', id).single();
      if (getErr || !row) throw new Error('Task not found.');
      const updated = verifyTaskTransition(mapTaskFromDb(row), act, decision, comment);
      const { error } = await client.from('tasks').update({
        status: updated.status,
        verification_comment: updated.verificationComment,
        verified_by_uid: updated.verifiedByUid,
        verified_by_name: updated.verifiedByName,
        verified_at: updated.verifiedAt,
        verified_week_key: updated.verifiedWeekKey,
        updated_at: updated.updatedAt,
        history: updated.history
      }).eq('id', id);
      if (error) throw error;
      await refreshNow();
    },
    async addScoreRecord(input) {
      const act = requireActor();
      const { data: memRow, error: memErr } = await client.from('members').select('*').eq('id', input?.memberId).single();
      if (memErr || !memRow) throw new Error('Member not found.');
      const target = mapMemberFromDb(memRow);
      const { record } = validateScoreRecordInput(input, target, act);
      const recordId = `scr-${uid().slice(0, 8)}`;
      const { error } = await client.rpc('record_manual_score', {
        p_record_id: recordId,
        p_member_id: record.memberId,
        p_type: record.type,
        p_delta: record.delta,
        p_severity: record.severity,
        p_category: record.category,
        p_reason: record.reason,
        p_related_task_id: record.relatedTaskId,
        p_date: record.date,
        p_week_key: record.weekKey
      });
      if (error) throw error;
      await refreshNow();
      return recordId;
    },
    async quarterlyReset({ clearTasks = true, resetPoints = true, resetStrikes = true } = {}) {
      const act = requireActor();
      if (act.role !== 'admin_board') throw new Error('Only Admin / Board members can run a quarterly reset.');
      const { data, error } = await client.rpc('quarterly_reset_club', {
        p_clear_tasks: Boolean(clearTasks),
        p_reset_points: Boolean(resetPoints),
        p_reset_strikes: Boolean(resetStrikes)
      });
      if (error) throw error;
      await refreshNow();
      return data;
    },
    async download(file) {
      if (!file?.path) throw new Error('Evidence file path is missing.');
      const { data, error } = await client.storage.from('mun-evidence').download(file.path);
      if (error) throw error;
      return data;
    }
  };

  // Defer DB queries outside Supabase's onAuthStateChange callback to prevent v2 auth-lock deadlocks
  client.auth.onAuthStateChange((event, session) => {
    if ((event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') && session?.user?.id === activeUser?.uid) return;
    const force = event === 'SIGNED_IN' || event === 'SIGNED_OUT';
    setTimeout(() => { identify(session?.user || null, { force }); }, 0);
  });

  const { data: initialSession } = await client.auth.getSession();
  await identify(initialSession?.session?.user || null, { force: true });

  return api;
}
