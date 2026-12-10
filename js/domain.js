export const CLUB_NAME = 'Asia Pacific University MUN Club';
export const CLUB_SHORT = 'APU MUN';

export const ROLES = ['admin_board', 'dept_head', 'member'];
export const ROLE_LABELS = {
  admin_board: 'Admin / Board',
  dept_head: 'Department Head',
  member: 'Member'
};

export const TASK_STATUSES = ['not_started', 'in_progress', 'submitted', 'approved', 'rejected'];
export const TASK_STATUS_LABELS = {
  not_started: 'Not Started',
  in_progress: 'In Progress',
  submitted: 'Submitted',
  approved: 'Approved',
  rejected: 'Rejected'
};

export const PRIORITIES = ['low', 'medium', 'high'];
export const STRIKE_SEVERITIES = ['warning', 'minor', 'major'];
export const DEPT_COLORS = ['blue', 'gold', 'teal', 'navy', 'crimson'];

export const MEMBER_DOMAIN = 'members.apumun.app';

export const uid = () => crypto.randomUUID();
export const localDate = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
export const today = () => localDate(new Date());
export const offsetDate = days => { const d = new Date(); d.setDate(d.getDate() + days); return localDate(d); };

export const isManagedLogin = email => String(email || '').toLowerCase().endsWith('@' + MEMBER_DOMAIN);
export const toLoginEmail = input => {
  const v = String(input || '').trim().toLowerCase();
  if (!v) return '';
  return v.includes('@') ? v : `${v}@${MEMBER_DOMAIN}`;
};
export const shownId = email => {
  const s = String(email || '');
  return isManagedLogin(s) ? s.slice(0, -(MEMBER_DOMAIN.length + 1)) : s;
};
export const validUsername = v => /^[a-z0-9][a-z0-9._-]{1,39}$/.test(String(v || ''));
export const validEmailAddress = v => /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(String(v || ''));
export function makePassword() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return [...crypto.getRandomValues(new Uint8Array(12))].map(b => alphabet[b % alphabet.length]).join('');
}

export function safeURL(value) {
  try {
    const u = new URL(value);
    return ['https:', 'http:'].includes(u.protocol) ? u.href : '';
  } catch {
    return '';
  }
}

export function isValidDateStr(value) {
  return typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(`${value}T12:00:00Z`));
}

export function isoWeekKey(dateInput = today()) {
  const str = String(dateInput || '').slice(0, 10);
  if (!isValidDateStr(str)) return isoWeekKey(today());
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((dt - yearStart) / 86400000) + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function weekBounds(weekKey) {
  const match = String(weekKey || '').match(/^(\d{4})-W(\d{2})$/);
  if (!match) return weekBounds(isoWeekKey(today()));
  const year = Number(match[1]);
  const week = Number(match[2]);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - (jan4Day - 1) + (week - 1) * 7);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  const fmt = d => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  const labelFmt = new Intl.DateTimeFormat('en-GB', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return {
    weekKey: `${year}-W${String(week).padStart(2, '0')}`,
    start: fmt(monday),
    end: fmt(sunday),
    label: `${labelFmt.format(monday)} – ${labelFmt.format(sunday)}`
  };
}

export function recentWeekKeys(count = 6, refDate = today()) {
  const seen = new Set();
  const keys = [];
  const [y, m, d] = refDate.split('-').map(Number);
  for (let i = 0; i < count; i++) {
    const dt = new Date(Date.UTC(y, m - 1, d - i * 7));
    const key = isoWeekKey(dt.toISOString().slice(0, 10));
    if (!seen.has(key)) { seen.add(key); keys.push(key); }
  }
  return keys;
}

export function listAvailableWeeks(tasks = [], scoreRecords = [], refDate = today()) {
  const set = new Set([isoWeekKey(refDate), ...recentWeekKeys(4, refDate)]);
  for (const t of tasks) {
    if (t.weekKey) set.add(t.weekKey);
    if (t.verifiedWeekKey) set.add(t.verifiedWeekKey);
    if (isValidDateStr(t.deadline)) set.add(isoWeekKey(t.deadline));
    if (t.submittedAt) set.add(isoWeekKey(t.submittedAt.slice(0, 10)));
  }
  for (const r of scoreRecords) {
    if (r.weekKey) set.add(r.weekKey);
    if (isValidDateStr(r.date)) set.add(isoWeekKey(r.date));
  }
  return [...set].sort((a, b) => b.localeCompare(a));
}

export function isTaskOverdue(task, date = today()) {
  return Boolean(task) && task.status !== 'approved' && isValidDateStr(task.deadline) && task.deadline < date;
}

const ALLOWED_EVIDENCE_MIME = new Set([
  'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel', 'text/csv',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation'
]);
const ALLOWED_EVIDENCE_EXT = /\.(pdf|jpe?g|png|webp|txt|docx|xlsx|csv|pptx)$/i;

export function normalizeEvidenceUrl(rawValue) {
  const trimmed = String(rawValue || '').trim();
  if (!trimmed) return '';
  // Auto-prepend https:// only when no scheme is present and it looks like a hostname
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && /^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+([/?#].*)?$/.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

export function validateEvidenceLinks(links = []) {
  if (!Array.isArray(links)) throw new Error('Evidence links must be a list.');
  const cleaned = [];
  for (const entry of links) {
    const label = String(entry?.label || '').trim();
    const rawUrl = normalizeEvidenceUrl(entry?.url);
    if (!label && !rawUrl) continue;
    const valid = safeURL(rawUrl);
    if (!valid || rawUrl.length > 2000) throw new Error('Each evidence link must use a valid http or https URL.');
    if (label.length > 120) throw new Error('Evidence link label is too long.');
    cleaned.push({ label: label || valid, url: valid });
  }
  if (cleaned.length > 10) throw new Error('Attach at most 10 evidence links per task.');
  return cleaned;
}

export function validateEvidenceFile(file) {
  if (!file || !file.size) throw new Error('Choose a non-empty file.');
  if (file.size > 10 * 1024 * 1024) throw new Error('Please choose a file smaller than 10 MB.');
  const typeOk = ALLOWED_EVIDENCE_MIME.has(file.type);
  const genericMime = !file.type || file.type === 'application/octet-stream';
  const extOk = ALLOWED_EVIDENCE_EXT.test(String(file.name || ''));
  if (!typeOk && !(genericMime && extOk)) {
    throw new Error('Use a PDF, JPG, PNG, WebP, TXT, DOCX, XLSX, CSV, or PPTX file.');
  }
}

export function validateDepartmentInput(input, actor, existing = null, allDepartments = []) {
  if (actor?.role !== 'admin_board') {
    throw new Error('Only Admin / Board members can create or edit departments.');
  }
  const name = String(input?.name || '').trim();
  const code = String(input?.code || name.slice(0, 4)).trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12) || 'DEPT';
  const description = String(input?.description || '').trim();
  const color = DEPT_COLORS.includes(input?.color) ? input.color : (existing?.color || 'blue');
  const headMemberId = String(input?.headMemberId || '').trim();
  if (!name || name.length > 80) throw new Error('Enter a department name (up to 80 characters).');
  if (description.length > 300) throw new Error('Department description is too long.');
  const duplicate = (allDepartments || []).find(d =>
    d.id !== existing?.id && (d.name.toLowerCase() === name.toLowerCase() || (d.code || '').toUpperCase() === code)
  );
  if (duplicate) {
    throw new Error(`A department with that name or code (${duplicate.code}) already exists.`);
  }
  const now = new Date().toISOString();
  return {
    name,
    code,
    description,
    color,
    headMemberId,
    createdAt: existing?.createdAt || now,
    updatedAt: now
  };
}

export function validateDepartmentRemove(departmentId, { departments = [], members = [], tasks = [] }, actor, { reassignToId = '' } = {}) {
  if (actor?.role !== 'admin_board') {
    throw new Error('Only Admin / Board members can remove departments.');
  }
  const dept = departments.find(d => d.id === departmentId);
  if (!dept) throw new Error('Department not found.');
  if (departments.length <= 1) {
    throw new Error('At least one department must remain in the club.');
  }
  const deptMembers = members.filter(m => m.departmentId === departmentId);
  const deptTasks = tasks.filter(t => t.departmentId === departmentId);
  if ((deptMembers.length > 0 || deptTasks.length > 0) && !reassignToId) {
    throw new Error(`${dept.name} still has ${deptMembers.length} member(s) and ${deptTasks.length} task(s). Select a destination department to reassign them before removing.`);
  }
  let targetDept = null;
  if (reassignToId) {
    if (reassignToId === departmentId) throw new Error('Choose a different destination department.');
    targetDept = departments.find(d => d.id === reassignToId);
    if (!targetDept) throw new Error('Destination department not found.');
  }
  return { dept, targetDept, movedMembers: deptMembers.length, movedTasks: deptTasks.length };
}

export function validateMemberInput(input, departments, actor, existing = null, allMembers = []) {
  if (actor?.role !== 'admin_board') {
    throw new Error('Only Admin / Board members can create or edit member accounts.');
  }
  const name = String(input?.name || '').trim();
  const rawLogin = existing ? existing.email : String(input?.email || '').trim().toLowerCase();
  const email = toLoginEmail(rawLogin);
  const role = String(input?.role || 'member');
  const title = String(input?.title || ROLE_LABELS[role] || 'Member').trim();
  const departmentId = String(input?.departmentId || '');
  const color = DEPT_COLORS.includes(input?.color) ? input.color : (existing?.color || 'blue');
  const active = input?.active === undefined ? true : Boolean(input.active);
  if (!name || name.length > 100) throw new Error('Enter a member name (up to 100 characters).');
  if (!email || email.length > 254) throw new Error('Enter a valid club username or email.');
  if (isManagedLogin(email)) {
    const uname = shownId(email);
    if (!validUsername(uname)) {
      throw new Error('Username must be 2–40 characters using lowercase letters, numbers, dots, underscores, or hyphens.');
    }
  } else if (!validEmailAddress(email)) {
    throw new Error('Enter a valid email address (e.g. member@apu.edu.my).');
  }
  if (!ROLES.includes(role)) throw new Error('Choose a valid club role.');
  if (!title || title.length > 80) throw new Error('Enter a position title (up to 80 characters).');
  if (!departments.some(d => d.id === departmentId)) throw new Error('Choose a valid department.');

  if (existing) {
    const isEditingSelf = (actor.memberId && existing.id === actor.memberId)
      || (actor.email && existing.email === actor.email.toLowerCase());
    if (isEditingSelf && !active) {
      throw new Error('You cannot deactivate your own Admin / Board account.');
    }
    if (isEditingSelf && role !== 'admin_board') {
      throw new Error('You cannot remove Admin / Board privileges from your own active session.');
    }
    if (existing.role === 'admin_board' && (!active || role !== 'admin_board') && allMembers.length) {
      const remainingAdmins = allMembers.filter(m =>
        m.id !== existing.id && m.role === 'admin_board' && m.active !== false
      );
      if (!remainingAdmins.length) {
        throw new Error('At least one active Admin / Board member must remain in the club.');
      }
    }
  }

  const now = new Date().toISOString();
  return {
    name,
    email,
    role,
    title,
    departmentId,
    color,
    active,
    // Points and strikes are NEVER edited via member profile forms
    points: existing ? Number(existing.points || 0) : 0,
    strikes: existing ? Number(existing.strikes || 0) : 0,
    createdAt: existing?.createdAt || now,
    updatedAt: now
  };
}

export function validateTaskCreate(input, departments, members, actor) {
  if (!['admin_board', 'dept_head'].includes(actor?.role)) {
    throw new Error('Only Admin / Board or Department Heads can assign tasks.');
  }
  const departmentId = String(input?.departmentId || '');
  const dept = departments.find(d => d.id === departmentId);
  if (!dept) throw new Error('Choose a valid department.');
  if (actor.role === 'dept_head' && actor.departmentId !== departmentId) {
    throw new Error('Department Heads can only assign tasks within their own department.');
  }
  const title = String(input?.title || '').trim();
  const description = String(input?.description || '').trim();
  const deadline = String(input?.deadline || '');
  const priority = PRIORITIES.includes(input?.priority) ? input.priority : 'medium';
  if (!title || title.length > 160) throw new Error('Enter a task title (up to 160 characters).');
  if (!description || description.length > 10000) throw new Error('Enter a clear task description.');
  if (!isValidDateStr(deadline)) throw new Error('Choose a valid deadline.');

  const assigneeIds = [...new Set(Array.isArray(input?.assigneeIds) ? input.assigneeIds.filter(Boolean) : [])];
  if (!assigneeIds.length) throw new Error('Select at least one responsible member.');
  if (assigneeIds.length > 8) throw new Error('Assign to up to 8 members at a time.');

  const now = new Date().toISOString();
  const weekKey = isoWeekKey(deadline);
  return assigneeIds.map(memberId => {
    const member = members.find(m => m.id === memberId);
    if (!member || member.active === false) throw new Error('Selected member was not found or is inactive.');
    if (member.departmentId !== departmentId) {
      throw new Error(`${member.name} does not belong to ${dept.name}.`);
    }
    return {
      departmentId,
      departmentName: dept.name,
      assigneeId: member.id,
      assigneeName: member.name,
      assigneeEmail: member.email.toLowerCase(),
      title,
      description,
      deadline,
      priority,
      status: 'not_started',
      evidenceLinks: [],
      submissionFiles: [],
      submissionNotes: '',
      submittedByUid: null,
      submittedByEmail: null,
      submittedByName: '',
      submittedAt: null,
      verifiedByUid: null,
      verifiedByName: '',
      verifiedAt: null,
      verificationComment: '',
      weekKey,
      verifiedWeekKey: null,
      createdByUid: actor.uid || actor.memberId || '',
      createdByName: actor.name || ROLE_LABELS[actor.role],
      createdByRole: actor.role,
      createdAt: now,
      updatedAt: now,
      history: [{
        at: now,
        actorName: actor.name || ROLE_LABELS[actor.role],
        actorRole: actor.role,
        action: 'assigned',
        status: 'not_started',
        note: `Assigned to ${member.name}`
      }]
    };
  });
}

const EDITABLE_TASK_KEYS = ['title', 'description', 'deadline', 'priority'];

export function validateTaskEdit(task, changes, actor) {
  if (!task) throw new Error('Task not found.');
  const allowed = actor?.role === 'admin_board'
    || (actor?.role === 'dept_head' && actor.departmentId === task.departmentId);
  if (!allowed) throw new Error('You do not have permission to edit this task.');

  const keys = Object.keys(changes || {});
  if (!keys.length || keys.some(k => !EDITABLE_TASK_KEYS.includes(k))) {
    throw new Error('These task fields cannot be edited.');
  }
  const patch = {};
  if ('title' in changes) {
    const title = String(changes.title || '').trim();
    if (!title || title.length > 160) throw new Error('Enter a task title (up to 160 characters).');
    patch.title = title;
  }
  if ('description' in changes) {
    const description = String(changes.description || '').trim();
    if (!description || description.length > 10000) throw new Error('Enter a clear task description.');
    patch.description = description;
  }
  if ('deadline' in changes) {
    const deadline = String(changes.deadline || '');
    if (!isValidDateStr(deadline)) throw new Error('Choose a valid deadline.');
    patch.deadline = deadline;
    patch.weekKey = isoWeekKey(deadline);
  }
  if ('priority' in changes) {
    if (!PRIORITIES.includes(changes.priority)) throw new Error('Choose a valid priority.');
    patch.priority = changes.priority;
  }
  patch.updatedAt = new Date().toISOString();
  return patch;
}

export function validateTaskDelete(task, actor) {
  if (!task) throw new Error('Task not found.');
  const allowed = actor?.role === 'admin_board'
    || (actor?.role === 'dept_head' && actor.departmentId === task.departmentId);
  if (!allowed) {
    throw new Error('Only Admin / Board or this department’s Head can delete tasks.');
  }
  return true;
}

export function memberTaskTransition(task, actor, nextStatus, submission = {}) {
  if (!task) throw new Error('Task not found.');
  const isAssignee = Boolean(actor)
    && ((actor.memberId && task.assigneeId === actor.memberId)
      || (actor.email && task.assigneeEmail === actor.email.toLowerCase()));
  if (!isAssignee) {
    throw new Error('You can only update your own assigned tasks.');
  }
  if (!['in_progress', 'submitted'].includes(nextStatus)) {
    throw new Error('Members can only update task status to In Progress or Submitted.');
  }

  const now = new Date().toISOString();
  const history = Array.isArray(task.history) ? [...task.history] : [];

  if (nextStatus === 'in_progress') {
    if (!['not_started', 'rejected'].includes(task.status)) {
      throw new Error('Only Not Started or Rejected tasks can move to In Progress.');
    }
    history.push({
      at: now,
      actorName: actor.name || task.assigneeName,
      actorRole: actor.role || 'member',
      action: 'started',
      status: 'in_progress',
      note: task.status === 'rejected' ? 'Reopened task for revision' : 'Started working on task'
    });
    return { ...task, status: 'in_progress', updatedAt: now, history };
  }

  if (!['not_started', 'in_progress', 'rejected'].includes(task.status)) {
    throw new Error('This task cannot be submitted in its current status.');
  }
  const links = validateEvidenceLinks(submission.evidenceLinks ?? task.evidenceLinks ?? []);
  const files = Array.isArray(submission.submissionFiles)
    ? submission.submissionFiles
    : (Array.isArray(task.submissionFiles) ? task.submissionFiles : []);
  if (files.length > 5) throw new Error('Attach up to 5 evidence files per task.');
  const notes = String(submission.submissionNotes ?? task.submissionNotes ?? '').trim();
  if (notes.length > 10000) throw new Error('Submission notes are too long.');
  if (!links.length && !files.length && !notes) {
    throw new Error('Provide an evidence link, file upload, or submission summary before submitting.');
  }

  history.push({
    at: now,
    actorName: actor.name || task.assigneeName,
    actorRole: actor.role || 'member',
    action: 'submitted',
    status: 'submitted',
    note: `Submitted ${links.length} link(s) and ${files.length} file(s)`
  });

  return {
    ...task,
    status: 'submitted',
    evidenceLinks: links,
    submissionFiles: files,
    submissionNotes: notes,
    submittedByUid: actor.uid || actor.memberId || task.assigneeId,
    submittedByEmail: (actor.email || task.assigneeEmail).toLowerCase(),
    submittedByName: actor.name || task.assigneeName,
    submittedAt: now,
    weekKey: task.weekKey || isoWeekKey(task.deadline),
    updatedAt: now,
    history
  };
}

// Verification updates status ONLY — never automatically awards points or strikes.
export function verifyTaskTransition(task, actor, decision, comment = '') {
  if (!task) throw new Error('Task not found.');
  if (!['approved', 'rejected'].includes(decision)) {
    throw new Error('Verification decision must be Approved or Rejected.');
  }
  const canVerify = actor?.role === 'admin_board'
    || (actor?.role === 'dept_head' && actor.departmentId === task.departmentId);
  if (!canVerify) {
    throw new Error('Only Admin / Board or this department’s Head can verify submissions.');
  }
  const isSelf = (actor.memberId && task.assigneeId === actor.memberId)
    || (actor.email && task.assigneeEmail === actor.email.toLowerCase());
  if (isSelf) {
    throw new Error('You cannot verify your own submission. Ask an Admin / Board member to review it.');
  }
  if (task.status !== 'submitted') {
    throw new Error('Only submitted tasks can be approved or rejected.');
  }
  const cleanComment = String(comment || '').trim();
  if (cleanComment.length > 5000) throw new Error('Verification comment is too long.');
  if (decision === 'rejected' && !cleanComment) {
    throw new Error('Add feedback explaining what needs to be revised before rejecting.');
  }

  const now = new Date().toISOString();
  const history = Array.isArray(task.history) ? [...task.history] : [];
  history.push({
    at: now,
    actorName: actor.name || ROLE_LABELS[actor.role],
    actorRole: actor.role,
    action: decision,
    status: decision,
    note: cleanComment || (decision === 'approved' ? 'Verified and approved (points awarded manually)' : 'Rejected')
  });

  return {
    ...task,
    status: decision,
    verificationComment: cleanComment,
    verifiedByUid: actor.uid || actor.memberId || '',
    verifiedByName: actor.name || ROLE_LABELS[actor.role],
    verifiedAt: now,
    verifiedWeekKey: isoWeekKey(now.slice(0, 10)),
    updatedAt: now,
    history
  };
}

// Manual-only points & strikes:
// - Admin / Board: can award/deduct points or issue/clear strikes for ANY other member
// - Department Head: can award/deduct points or issue/clear strikes ONLY for non-board members in THEIR OWN department
// - Normal Member: never allowed
export function validateScoreRecordInput(input, targetMember, actor) {
  if (!['admin_board', 'dept_head'].includes(actor?.role)) {
    throw new Error('Only Admin / Board or Department Heads can give points or strikes.');
  }
  if (!targetMember) throw new Error('Member not found.');

  const isSelf = (actor.memberId && targetMember.id === actor.memberId)
    || (actor.email && targetMember.email === actor.email.toLowerCase());
  if (isSelf) {
    throw new Error('You cannot modify your own points or strikes.');
  }

  if (actor.role === 'dept_head') {
    if (targetMember.departmentId !== actor.departmentId) {
      throw new Error('Department Heads can only give points or strikes to members within their own department.');
    }
    if (targetMember.role === 'admin_board') {
      throw new Error('Department Heads cannot modify Admin / Board member scores.');
    }
  }

  const type = String(input?.type || '');
  if (!['points', 'strike'].includes(type)) throw new Error('Record type must be points or strike.');
  const delta = Number(input?.delta);
  if (!Number.isInteger(delta) || delta === 0) throw new Error('Enter a non-zero whole number.');
  if (type === 'points' && (delta < -500 || delta > 500)) throw new Error('Points adjustment must be between -500 and +500.');
  if (type === 'strike' && ![-1, 1].includes(delta)) throw new Error('Strike adjustment must be +1 (issue) or -1 (clear).');

  const currentStrikes = Number(targetMember.strikes || 0);
  if (type === 'strike' && currentStrikes + delta < 0) {
    throw new Error('This member already has 0 active strikes.');
  }

  const severity = type === 'strike' ? String(input?.severity || 'minor') : '';
  if (type === 'strike' && !STRIKE_SEVERITIES.includes(severity)) throw new Error('Choose a valid strike severity.');
  const category = String(input?.category || (type === 'points' ? 'Task completion' : 'Failed to complete task')).trim();
  const reason = String(input?.reason || '').trim();
  const date = input?.date ? String(input.date) : today();
  const relatedTaskId = String(input?.relatedTaskId || '').trim();

  if (!category || category.length > 80) throw new Error('Enter a category (up to 80 characters).');
  if (!reason || reason.length > 1000) throw new Error('Provide a clear reason (up to 1,000 characters).');
  if (!isValidDateStr(date)) throw new Error('Choose a valid date.');

  const now = new Date().toISOString();
  const newPoints = Number(targetMember.points || 0) + (type === 'points' ? delta : 0);
  const newStrikes = currentStrikes + (type === 'strike' ? delta : 0);

  return {
    record: {
      memberId: targetMember.id,
      memberName: targetMember.name,
      memberEmail: targetMember.email.toLowerCase(),
      departmentId: targetMember.departmentId,
      type,
      delta,
      severity,
      category,
      reason,
      relatedTaskId,
      date,
      weekKey: isoWeekKey(date),
      recordedByUid: actor.uid || actor.memberId || '',
      recordedByName: actor.name || ROLE_LABELS[actor.role],
      recordedByRole: actor.role,
      recordedByEmail: (actor.email || '').toLowerCase(),
      createdAt: now
    },
    memberPatch: {
      points: newPoints,
      strikes: newStrikes,
      updatedAt: now
    }
  };
}

function taskBelongsToWeek(task, weekKey) {
  if (weekKey === 'all') return true;
  if (task.verifiedWeekKey === weekKey) return true;
  if (task.submittedAt && isoWeekKey(task.submittedAt.slice(0, 10)) === weekKey) return true;
  if (isValidDateStr(task.deadline) && isoWeekKey(task.deadline) === weekKey) return true;
  if (task.weekKey === weekKey) return true;
  return false;
}

export function computeScoreboard({ members = [], departments = [], tasks = [], refDate = today() }) {
  const deptMap = new Map(departments.map(d => [d.id, d.name]));
  const rows = members
    .filter(m => m.active !== false)
    .map(m => {
      const myTasks = tasks.filter(t => t.assigneeId === m.id);
      const tasksAssigned = myTasks.length;
      const tasksApproved = myTasks.filter(t => t.status === 'approved').length;
      const tasksSubmitted = myTasks.filter(t => t.status === 'submitted').length;
      const tasksOverdue = myTasks.filter(t => isTaskOverdue(t, refDate)).length;
      const points = Number(m.points || 0);
      const strikes = Number(m.strikes || 0);
      const standing = strikes >= 2 ? 'Watchlist' : (strikes === 1 ? 'Cautioned' : (points >= 40 ? 'Honours' : 'Good Standing'));
      return {
        memberId: m.id,
        name: m.name,
        email: m.email,
        role: m.role,
        title: m.title || ROLE_LABELS[m.role],
        departmentId: m.departmentId,
        departmentName: deptMap.get(m.departmentId) || 'Unassigned',
        points,
        strikes,
        tasksAssigned,
        tasksApproved,
        tasksSubmitted,
        tasksOverdue,
        standing
      };
    })
    .sort((a, b) => (b.points - a.points) || (a.strikes - b.strikes) || (b.tasksApproved - a.tasksApproved) || a.name.localeCompare(b.name));

  return rows.map((row, idx) => ({ rank: idx + 1, ...row }));
}

export function computeWeeklyContributions({ members = [], departments = [], tasks = [], scoreRecords = [], weekKey = isoWeekKey(today()), refDate = today() }) {
  const deptMap = new Map(departments.map(d => [d.id, d.name]));
  const bounds = weekKey === 'all' ? null : weekBounds(weekKey);
  const checkDate = bounds ? (refDate < bounds.end ? refDate : bounds.end) : refDate;

  return members.map(member => {
    const memberTasks = tasks.filter(t => t.assigneeId === member.id && taskBelongsToWeek(t, weekKey));
    const memberScores = scoreRecords.filter(r => r.memberId === member.id && (weekKey === 'all' || r.weekKey === weekKey || isoWeekKey(r.date) === weekKey));

    const tasksAssigned = memberTasks.length;
    const tasksInProgress = memberTasks.filter(t => t.status === 'in_progress').length;
    const tasksSubmitted = memberTasks.filter(t => t.status === 'submitted' || (t.submittedAt && (weekKey === 'all' || isoWeekKey(t.submittedAt.slice(0, 10)) === weekKey))).length;
    const tasksApproved = memberTasks.filter(t => t.status === 'approved').length;
    const tasksRejected = memberTasks.filter(t => t.status === 'rejected').length;
    const onTimeApproved = memberTasks.filter(t => {
      if (t.status !== 'approved') return false;
      const doneDate = (t.submittedAt || t.verifiedAt || t.updatedAt || '').slice(0, 10);
      return isValidDateStr(doneDate) && isValidDateStr(t.deadline) && doneDate <= t.deadline;
    }).length;
    const tasksOverdue = memberTasks.filter(t => isTaskOverdue(t, checkDate)).length;
    const pointsWeek = memberScores.filter(r => r.type === 'points').reduce((sum, r) => sum + Number(r.delta || 0), 0);
    const strikesWeek = memberScores.filter(r => r.type === 'strike').reduce((sum, r) => sum + Number(r.delta || 0), 0);

    let contributionStatus = 'No Activity';
    if (strikesWeek > 0 || tasksOverdue > 0 || (tasksRejected > 0 && tasksRejected > tasksApproved)) {
      contributionStatus = 'Needs Attention';
    } else if (tasksApproved >= 2 || (tasksApproved >= 1 && pointsWeek >= 15)) {
      contributionStatus = 'Strong';
    } else if (tasksApproved >= 1 || tasksSubmitted >= 1 || tasksInProgress >= 1 || pointsWeek > 0) {
      contributionStatus = 'Active';
    }

    return {
      memberId: member.id,
      memberName: member.name,
      memberEmail: member.email,
      role: member.role,
      departmentId: member.departmentId,
      departmentName: deptMap.get(member.departmentId) || 'Unassigned',
      weekKey,
      tasksAssigned,
      tasksInProgress,
      tasksSubmitted,
      tasksApproved,
      tasksRejected,
      onTimeApproved,
      tasksOverdue,
      pointsWeek,
      strikesWeek,
      totalPoints: Number(member.points || 0),
      totalStrikes: Number(member.strikes || 0),
      contributionStatus
    };
  });
}

export function computeDepartmentSummaries({ members = [], departments = [], tasks = [], scoreRecords = [], weekKey = isoWeekKey(today()), refDate = today() }) {
  return departments.map(dept => {
    const deptMembers = members.filter(m => m.departmentId === dept.id && m.active !== false);
    const deptTasks = tasks.filter(t => t.departmentId === dept.id && taskBelongsToWeek(t, weekKey));
    const counts = {
      not_started: deptTasks.filter(t => t.status === 'not_started').length,
      in_progress: deptTasks.filter(t => t.status === 'in_progress').length,
      submitted: deptTasks.filter(t => t.status === 'submitted').length,
      approved: deptTasks.filter(t => t.status === 'approved').length,
      rejected: deptTasks.filter(t => t.status === 'rejected').length
    };
    const overdueCount = deptTasks.filter(t => isTaskOverdue(t, refDate)).length;
    const decided = counts.approved + counts.rejected;
    const approvalRate = decided ? Math.round((counts.approved / decided) * 100) : (deptTasks.length ? Math.round((counts.approved / deptTasks.length) * 100) : 0);
    const totalPoints = deptMembers.reduce((n, m) => n + Number(m.points || 0), 0);
    const totalStrikes = deptMembers.reduce((n, m) => n + Number(m.strikes || 0), 0);
    const head = members.find(m => m.id === dept.headMemberId) || deptMembers.find(m => m.role === 'dept_head');
    return {
      departmentId: dept.id,
      name: dept.name,
      code: dept.code || 'DEPT',
      description: dept.description || '',
      color: dept.color || 'blue',
      headName: head?.name || 'Unassigned',
      memberCount: deptMembers.length,
      totalTasks: deptTasks.length,
      ...counts,
      overdueCount,
      approvalRate,
      totalPoints,
      avgPoints: deptMembers.length ? Math.round(totalPoints / deptMembers.length) : 0,
      totalStrikes
    };
  });
}

export function resolveHeadedDepartments(user, departments = []) {
  if (!user || user.role !== 'admin_board' || !Array.isArray(departments) || !departments.length) {
    return [];
  }
  const explicit = departments.filter(d => d.headMemberId && d.headMemberId === user.memberId);
  if (explicit.length) return explicit;
  const home = departments.find(d => d.id === user.departmentId);
  if (home) return [home];
  return [departments[0]];
}

export function scopeDataForView(user, data, viewMode = 'board', selectedDeptId = '') {
  const departments = data?.departments || [];
  const headedDepts = resolveHeadedDepartments(user, departments);
  const canSwitch = user?.role === 'admin_board' && headedDepts.length > 0;

  if (!canSwitch || viewMode !== 'dept_head' || !data) {
    return {
      effectiveUser: user,
      scopedData: data,
      activeDept: headedDepts.find(d => d.id === selectedDeptId) || headedDepts[0] || null,
      headedDepts,
      canSwitch,
      isDeptHeadView: false
    };
  }

  const activeDept = headedDepts.find(d => d.id === selectedDeptId) || headedDepts[0];
  return {
    effectiveUser: { ...user, role: 'dept_head', departmentId: activeDept.id },
    scopedData: {
      ...data,
      departments: [activeDept],
      members: (data.members || []).filter(m => m.departmentId === activeDept.id),
      tasks: (data.tasks || []).filter(t => t.departmentId === activeDept.id),
      scoreRecords: (data.scoreRecords || []).filter(r => r.departmentId === activeDept.id)
    },
    activeDept,
    headedDepts,
    canSwitch: true,
    isDeptHeadView: true
  };
}

