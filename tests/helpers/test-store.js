import { today, offsetDate, isoWeekKey } from '../../js/domain.js';
import {
  ROLES, uid, toLoginEmail, shownId,
  validateDepartmentInput, validateDepartmentRemove,
  validateMemberInput, validateTaskCreate, validateTaskEdit, validateTaskDelete,
  memberTaskTransition, verifyTaskTransition,
  validateScoreRecordInput, validateEvidenceFile
} from '../../js/domain.js';

const KEY = 'apu-mun-demo-v1';
const FILE_DB_NAME = 'apu-mun-files-v1';
const FILE_STORE_NAME = 'blobs';
const memoryFileStore = new Map();

function cleanRecord(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    out[k] = v;
  }
  return out;
}

function normalizeData(raw) {
  const seed = createMunSeed();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return seed;
  const departments = Array.isArray(raw.departments) ? raw.departments.map(cleanRecord).filter(d => d?.id && d?.name) : [];
  const members = Array.isArray(raw.members) ? raw.members.map(cleanRecord).filter(m => m?.id && m?.email && ROLES.includes(m?.role)) : [];
  const tasks = Array.isArray(raw.tasks) ? raw.tasks.map(cleanRecord).filter(t => t?.id && t?.departmentId).map(t => ({
    ...t,
    evidenceLinks: Array.isArray(t.evidenceLinks) ? t.evidenceLinks : [],
    submissionFiles: Array.isArray(t.submissionFiles) ? t.submissionFiles : [],
    history: Array.isArray(t.history) ? t.history : []
  })) : null;
  const scoreRecords = Array.isArray(raw.scoreRecords) ? raw.scoreRecords.map(cleanRecord).filter(r => r?.id && r?.memberId) : null;

  if (!departments.length || !members.length) return seed;
  return {
    departments,
    members,
    tasks: tasks ?? seed.tasks,
    scoreRecords: scoreRecords ?? seed.scoreRecords
  };
}

function openFileDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    try {
      const req = indexedDB.open(FILE_DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(FILE_STORE_NAME)) {
          req.result.createObjectStore(FILE_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } catch {
      resolve(null);
    }
  });
}

async function saveBlobRecord(blobKey, file) {
  const blob = file instanceof Blob
    ? file
    : new Blob([file.buffer || file.content || ''], { type: file.type || 'application/octet-stream' });
  memoryFileStore.set(blobKey, blob);
  const db = await openFileDb().catch(() => null);
  if (!db) return;
  await new Promise(resolve => {
    try {
      const tx = db.transaction(FILE_STORE_NAME, 'readwrite');
      tx.objectStore(FILE_STORE_NAME).put(blob, blobKey);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); resolve(); };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function loadBlobRecord(blobKey) {
  if (memoryFileStore.has(blobKey)) return memoryFileStore.get(blobKey);
  const db = await openFileDb().catch(() => null);
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(FILE_STORE_NAME, 'readonly');
      const req = tx.objectStore(FILE_STORE_NAME).get(blobKey);
      req.onsuccess = () => { db.close(); resolve(req.result || null); };
      req.onerror = () => { db.close(); resolve(null); };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

function decodeDataUrl(dataUrl) {
  const match = String(dataUrl || '').match(/^data:([^;,]+)?(;base64)?,(.*)$/);
  if (!match) throw new Error('Invalid file data URL.');
  const mime = match[1] || 'application/octet-stream';
  const isBase64 = Boolean(match[2]);
  const raw = isBase64 ? atob(match[3]) : decodeURIComponent(match[3]);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function readSmallDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (typeof FileReader === 'undefined') { resolve(''); return; }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the file.'));
    reader.readAsDataURL(file);
  });
}

export function createTestStore() {
  let data;
  try {
    data = normalizeData(JSON.parse(localStorage.getItem(KEY)));
  } catch {
    data = normalizeData(null);
  }

  let listener = null;
  let session = null;

  function resolveMember(user) {
    if (!user) return null;
    return data.members.find(m =>
      (user.memberId && m.id === user.memberId) ||
      (user.email && m.email === user.email.toLowerCase())
    ) || null;
  }

  function emit() {
    if (!listener || !session) return;
    const me = resolveMember(session);
    const myId = me?.id || session.memberId || '';
    const myEmail = (me?.email || session.email || '').toLowerCase();
    const myDept = me?.departmentId || session.departmentId || '';
    const effectiveRole = me?.role || session.role;

    let visible;
    if (effectiveRole === 'admin_board') {
      visible = {
        departments: data.departments,
        members: data.members,
        tasks: data.tasks,
        scoreRecords: data.scoreRecords
      };
    } else if (effectiveRole === 'dept_head') {
      visible = {
        departments: data.departments.filter(d => d.id === myDept),
        members: data.members.filter(m => m.departmentId === myDept),
        tasks: data.tasks.filter(t => t.departmentId === myDept),
        scoreRecords: data.scoreRecords.filter(r => r.departmentId === myDept)
      };
    } else if (effectiveRole === 'member') {
      visible = {
        departments: data.departments.filter(d => d.id === myDept),
        members: me ? [me] : [],
        tasks: data.tasks.filter(t => t.assigneeId === myId || t.assigneeEmail === myEmail),
        scoreRecords: data.scoreRecords.filter(r => r.memberId === myId || r.memberEmail === myEmail)
      };
    } else {
      visible = { departments: [], members: [], tasks: [], scoreRecords: [] };
    }
    listener(structuredClone(visible));
  }

  function save(next) {
    localStorage.setItem(KEY, JSON.stringify(next));
    data = next;
    emit();
  }

  function actor() {
    if (!session || !ROLES.includes(session.role)) throw new Error('Club account sign-in required.');
    const me = resolveMember(session);
    if (me && me.active === false) throw new Error('This member account is inactive.');
    return {
      ...session,
      role: me?.role || session.role,
      memberId: me?.id || session.memberId || '',
      departmentId: me?.departmentId || session.departmentId || '',
      name: me?.name || session.name || ''
    };
  }

  function syncDepartmentHeadLink(next, deptId, headMemberId, deptName) {
    if (!headMemberId) return;
    const headIdx = next.members.findIndex(m => m.id === headMemberId);
    if (headIdx === -1) return;
    const head = next.members[headIdx];
    const now = new Date().toISOString();
    // Clear headMemberId from any other department this member previously headed
    next.departments.forEach(d => {
      if (d.id !== deptId && d.headMemberId === headMemberId) d.headMemberId = '';
    });
    head.departmentId = deptId;
    if (head.role === 'member') head.role = 'dept_head';
    head.updatedAt = now;
    next.tasks.forEach(t => {
      if (t.assigneeId === headMemberId) {
        t.departmentId = deptId;
        t.departmentName = deptName;
      }
    });
    next.scoreRecords.forEach(r => {
      if (r.memberId === headMemberId) r.departmentId = deptId;
    });
  }

  return {
    mode: 'demo',
    subscribe(user, callback) {
      session = user;
      listener = callback;
      emit();
      return () => { listener = null; };
    },
    getDemoDirectory() {
      return {
        departments: structuredClone(data.departments),
        members: structuredClone(data.members)
      };
    },
    findDemoMemberByLogin(loginInput, passwordInput = '') {
      const q = String(loginInput || '').trim().toLowerCase();
      if (!q) return null;
      const asEmail = toLoginEmail(q);
      const match = data.members.find(m =>
        m.active !== false && (
          m.id.toLowerCase() === q ||
          m.email.toLowerCase() === asEmail ||
          m.email.toLowerCase() === q ||
          shownId(m.email).toLowerCase() === q ||
          m.name.toLowerCase() === q
        )
      ) || null;
      if (!match) return null;
      if (match.demoPassword && passwordInput && passwordInput !== match.demoPassword) {
        throw new Error('Wrong password for this member account.');
      }
      return match;
    },
    async createDepartment(input) {
      const act = actor();
      const dept = validateDepartmentInput(input, act, null, data.departments);
      const next = structuredClone(data);
      const id = `dept-${uid().slice(0, 8)}`;
      next.departments.push({ ...dept, id });
      syncDepartmentHeadLink(next, id, dept.headMemberId, dept.name);
      save(next);
      return id;
    },
    async updateDepartment(id, input) {
      const act = actor();
      const next = structuredClone(data);
      const idx = next.departments.findIndex(d => d.id === id);
      if (idx === -1) throw new Error('Department not found.');
      const updated = validateDepartmentInput(input, act, next.departments[idx], next.departments);
      next.departments[idx] = { ...next.departments[idx], ...updated };
      next.tasks.forEach(t => { if (t.departmentId === id) t.departmentName = updated.name; });
      syncDepartmentHeadLink(next, id, updated.headMemberId, updated.name);
      save(next);
    },
    async removeDepartment(id, { reassignToId = '' } = {}) {
      const act = actor();
      const next = structuredClone(data);
      const { targetDept } = validateDepartmentRemove(id, next, act, { reassignToId });
      if (targetDept) {
        const now = new Date().toISOString();
        next.members.forEach(m => {
          if (m.departmentId === id) {
            m.departmentId = targetDept.id;
            if (m.role === 'dept_head') m.role = 'member';
            m.updatedAt = now;
          }
        });
        next.tasks.forEach(t => {
          if (t.departmentId === id) {
            t.departmentId = targetDept.id;
            t.departmentName = targetDept.name;
            t.updatedAt = now;
          }
        });
        next.scoreRecords.forEach(r => {
          if (r.departmentId === id) r.departmentId = targetDept.id;
        });
      }
      next.departments = next.departments.filter(d => d.id !== id);
      save(next);
    },
    async createMember(input, { password = '' } = {}) {
      const act = actor();
      const next = structuredClone(data);
      const member = validateMemberInput(input, next.departments, act, null, next.members);
      if (next.members.some(m => m.email === member.email)) {
        throw new Error('A club member with this username or email already exists.');
      }
      const id = `APUMUN-${uid().replace(/-/g, '').slice(0, 6).toUpperCase()}`;
      const cleanPwd = String(password || '').trim();
      next.members.push({ ...member, id, ...(cleanPwd ? { demoPassword: cleanPwd } : {}) });
      if (member.role === 'dept_head') {
        const dept = next.departments.find(d => d.id === member.departmentId);
        if (dept && !dept.headMemberId) dept.headMemberId = id;
      }
      save(next);
      return { id, email: member.email, loginId: shownId(member.email), password: cleanPwd };
    },
    async updateMember(id, input) {
      const act = actor();
      const next = structuredClone(data);
      const idx = next.members.findIndex(m => m.id === id);
      if (idx === -1) throw new Error('Member not found.');
      const existing = next.members[idx];
      const updated = validateMemberInput({ ...existing, ...input, email: existing.email }, next.departments, act, existing, next.members);
      next.members[idx] = { ...existing, ...updated };

      const targetDept = next.departments.find(d => d.id === updated.departmentId);
      // Unlink old department head pointer if moved away or demoted to member
      next.departments.forEach(d => {
        if (d.headMemberId === id && (d.id !== updated.departmentId || updated.role === 'member' || !updated.active)) {
          d.headMemberId = '';
        }
      });
      if (updated.role === 'dept_head' && targetDept && !targetDept.headMemberId) {
        targetDept.headMemberId = id;
      }
      // Cascade name & department updates to tasks and scoreRecords
      next.tasks.forEach(t => {
        if (t.assigneeId === id) {
          t.assigneeName = updated.name;
          if (t.submittedByUid === id) t.submittedByName = updated.name;
          if (existing.departmentId !== updated.departmentId && targetDept) {
            t.departmentId = targetDept.id;
            t.departmentName = targetDept.name;
          }
        }
      });
      next.scoreRecords.forEach(r => {
        if (r.memberId === id) {
          r.memberName = updated.name;
          if (existing.departmentId !== updated.departmentId && targetDept) {
            r.departmentId = targetDept.id;
          }
        }
      });
      save(next);
    },
    async createTasks(input) {
      const act = actor();
      const next = structuredClone(data);
      const created = validateTaskCreate(input, next.departments, next.members, act);
      const ids = created.map(t => {
        const id = `mun-task-${uid().slice(0, 8)}`;
        next.tasks.push({ ...t, id });
        return id;
      });
      save(next);
      return ids;
    },
    async updateTask(id, changes) {
      const act = actor();
      const next = structuredClone(data);
      const idx = next.tasks.findIndex(t => t.id === id);
      if (idx === -1) throw new Error('Task not found.');
      const patch = validateTaskEdit(next.tasks[idx], changes, act);
      Object.assign(next.tasks[idx], patch);
      save(next);
    },
    async deleteTask(id) {
      const act = actor();
      const next = structuredClone(data);
      const idx = next.tasks.findIndex(t => t.id === id);
      if (idx === -1) throw new Error('Task not found.');
      validateTaskDelete(next.tasks[idx], act);
      next.tasks.splice(idx, 1);
      save(next);
    },
    async updateMemberTaskStatus(id, nextStatus, submission = {}, filesInput = []) {
      const act = actor();
      const next = structuredClone(data);
      const idx = next.tasks.findIndex(t => t.id === id);
      if (idx === -1) throw new Error('Task not found.');
      const fileList = Array.isArray(filesInput) ? filesInput : (filesInput ? [filesInput] : []);
      const uploaded = [];
      for (const file of fileList) {
        if (!file?.size) continue;
        validateEvidenceFile(file);
        const blobKey = `blob-${uid()}`;
        await saveBlobRecord(blobKey, file);
        // Only inline small previews (< 64 KB) into localStorage; large files up to 10 MB stay in IndexedDB
        const inlineData = (file.size <= 65536 && file instanceof Blob) ? await readSmallDataUrl(file) : '';
        uploaded.push({
          id: blobKey,
          name: file.name,
          size: file.size,
          type: file.type || 'application/octet-stream',
          blobKey,
          ...(inlineData ? { data: inlineData } : {})
        });
      }
      const existingFiles = next.tasks[idx].submissionFiles || [];
      const keptExisting = Array.isArray(submission.keepFileKeys)
        ? existingFiles.filter((f, i) => submission.keepFileKeys.includes(f.blobKey || f.id || String(i)))
        : (Array.isArray(submission.keepExistingFiles) ? submission.keepExistingFiles : existingFiles);

      next.tasks[idx] = memberTaskTransition(next.tasks[idx], act, nextStatus, {
        ...submission,
        submissionFiles: [...keptExisting, ...uploaded]
      });
      save(next);
    },
    async verifyTask(id, decision, comment = '') {
      const act = actor();
      const next = structuredClone(data);
      const idx = next.tasks.findIndex(t => t.id === id);
      if (idx === -1) throw new Error('Task not found.');
      next.tasks[idx] = verifyTaskTransition(next.tasks[idx], act, decision, comment);
      save(next);
    },
    async addScoreRecord(input) {
      const act = actor();
      const next = structuredClone(data);
      const mIdx = next.members.findIndex(m => m.id === input?.memberId);
      if (mIdx === -1) throw new Error('Member not found.');
      const { record, memberPatch } = validateScoreRecordInput(input, next.members[mIdx], act);
      const id = `scr-${uid().slice(0, 8)}`;
      next.scoreRecords.push({ ...record, id });
      Object.assign(next.members[mIdx], memberPatch);
      save(next);
      return id;
    },
    async download(file) {
      if (file?.blobKey) {
        const stored = await loadBlobRecord(file.blobKey);
        if (stored) return stored;
      }
      if (file?.data) {
        return decodeDataUrl(file.data);
      }
      throw new Error('File binary is unavailable in this browser session.');
    },
    async quarterlyReset({ clearTasks = true, resetPoints = true, resetStrikes = true } = {}) {
      if (session?.role !== 'admin_board') throw new Error('Only Admin / Board members can run a quarterly reset.');
      const next = structuredClone(data);
      let tasksRemoved = 0;
      let scoreRecordsRemoved = 0;
      if (clearTasks) {
        tasksRemoved = next.tasks.length;
        next.tasks = [];
      }
      if (resetPoints && resetStrikes) {
        scoreRecordsRemoved = next.scoreRecords.length;
        next.scoreRecords = [];
        next.members.forEach(m => { m.points = 0; m.strikes = 0; });
      } else if (resetPoints) {
        scoreRecordsRemoved = next.scoreRecords.filter(r => r.type === 'points').length;
        next.scoreRecords = next.scoreRecords.filter(r => r.type !== 'points');
        next.members.forEach(m => { m.points = 0; });
      } else if (resetStrikes) {
        scoreRecordsRemoved = next.scoreRecords.filter(r => r.type === 'strike').length;
        next.scoreRecords = next.scoreRecords.filter(r => r.type !== 'strike');
        next.members.forEach(m => { m.strikes = 0; });
      }
      save(next);
      return { tasksRemoved, scoreRecordsRemoved };
    },
    async reset() {
      if (session?.role !== 'admin_board') throw new Error('Admin / Board access required.');
      memoryFileStore.clear();
      save(createMunSeed());
    }
  };
}


export function createMunSeed() {
  const now = new Date().toISOString();
  const w0 = isoWeekKey(today());
  const wPrev1 = isoWeekKey(offsetDate(-7));
  const wPrev2 = isoWeekKey(offsetDate(-14));

  const departments = [
    { id: 'dept-admin', name: 'Admin & Secretariat', code: 'ADMIN', description: 'Executive board governance, APU club registration, and secretariat oversight.', color: 'navy', headMemberId: 'mem-inderbir', createdAt: now, updatedAt: now },
    { id: 'dept-finance', name: 'Finance', code: 'FIN', description: 'APU MUN conference budgets, delegate fees, sponsorships, and receipts.', color: 'gold', headMemberId: 'mem-marcus', createdAt: now, updatedAt: now },
    { id: 'dept-pr', name: 'PR & Marketing', code: 'PR', description: 'Delegate outreach, Instagram campaigns, recruitment posters, and press corps.', color: 'blue', headMemberId: 'mem-nadia', createdAt: now, updatedAt: now },
    { id: 'dept-academics', name: 'Academics & Research', code: 'ACAD', description: 'Study guides, Rules of Procedure (RoP) workshops, and chair training.', color: 'teal', headMemberId: 'mem-daniel', createdAt: now, updatedAt: now },
    { id: 'dept-logistics', name: 'Logistics & Events', code: 'LOG', description: 'APU campus auditorium booking, country placards, name tags, and AV setup.', color: 'crimson', headMemberId: 'mem-farah', createdAt: now, updatedAt: now }
  ];

  const members = [
    { id: 'mem-inderbir', name: 'Inderbir Singh', email: 'secgen@members.apumun.app', role: 'admin_board', title: 'Secretary-General', departmentId: 'dept-admin', color: 'navy', active: true, points: 50, strikes: 0 },
    { id: 'mem-alicia', name: 'Alicia Tan', email: 'deputy.sg@members.apumun.app', role: 'admin_board', title: 'Deputy Secretary-General', departmentId: 'dept-admin', color: 'navy', active: true, points: 40, strikes: 0 },
    { id: 'mem-marcus', name: 'Marcus Lim', email: 'head.finance@members.apumun.app', role: 'dept_head', title: 'Head of Finance', departmentId: 'dept-finance', color: 'gold', active: true, points: 45, strikes: 0 },
    { id: 'mem-nadia', name: 'Nadia Rahman', email: 'head.pr@members.apumun.app', role: 'dept_head', title: 'Head of PR & Marketing', departmentId: 'dept-pr', color: 'blue', active: true, points: 35, strikes: 0 },
    { id: 'mem-daniel', name: 'Daniel Wong', email: 'head.academics@members.apumun.app', role: 'dept_head', title: 'Head of Academics', departmentId: 'dept-academics', color: 'teal', active: true, points: 40, strikes: 0 },
    { id: 'mem-farah', name: 'Farah Aziz', email: 'head.logistics@members.apumun.app', role: 'dept_head', title: 'Head of Logistics', departmentId: 'dept-logistics', color: 'crimson', active: true, points: 30, strikes: 0 },
    { id: 'mem-chloe', name: 'Chloe Goh', email: 'chloe.fin@members.apumun.app', role: 'member', title: 'Finance Officer', departmentId: 'dept-finance', color: 'gold', active: true, points: 55, strikes: 0 },
    { id: 'mem-ryan', name: 'Ryan Kumar', email: 'ryan.fin@members.apumun.app', role: 'member', title: 'Sponsorship Coordinator', departmentId: 'dept-finance', color: 'gold', active: true, points: 20, strikes: 1 },
    { id: 'mem-priya', name: 'Priya Nair', email: 'priya.pr@members.apumun.app', role: 'member', title: 'Media Designer', departmentId: 'dept-pr', color: 'blue', active: true, points: 45, strikes: 0 },
    { id: 'mem-ethan', name: 'Ethan Chong', email: 'ethan.acad@members.apumun.app', role: 'member', title: 'Research Associate', departmentId: 'dept-academics', color: 'teal', active: true, points: 35, strikes: 0 },
    { id: 'mem-meiling', name: 'Mei Ling', email: 'meiling.log@members.apumun.app', role: 'member', title: 'Logistics Officer', departmentId: 'dept-logistics', color: 'crimson', active: true, points: 15, strikes: 1 }
  ].map(m => ({ ...m, createdAt: now, updatedAt: now }));

  const memberMap = new Map(members.map(m => [m.id, m]));
  const deptMap = new Map(departments.map(d => [d.id, d]));

  const makeTask = ({
    id, deptId, assigneeId, title, description, deadlineOffset, priority = 'medium',
    status = 'not_started', evidenceLinks = [], submissionNotes = '', submittedOffset = null,
    verifiedById = null, verifiedOffset = null, verificationComment = '', weekKey = null, createdById = 'mem-inderbir'
  }) => {
    const m = memberMap.get(assigneeId);
    const d = deptMap.get(deptId);
    const creator = memberMap.get(createdById) || memberMap.get('mem-inderbir');
    const deadline = offsetDate(deadlineOffset);
    const subAt = submittedOffset !== null ? new Date(Date.now() + submittedOffset * 86400000).toISOString() : null;
    const verAt = verifiedOffset !== null ? new Date(Date.now() + verifiedOffset * 86400000).toISOString() : null;
    const verifier = verifiedById ? memberMap.get(verifiedById) : null;
    const history = [{
      at: now,
      actorName: creator.name,
      actorRole: creator.role,
      action: 'assigned',
      status: 'not_started',
      note: `Assigned to ${m.name}`
    }];
    if (status !== 'not_started') {
      history.push({ at: subAt || now, actorName: m.name, actorRole: m.role, action: 'started', status: 'in_progress', note: 'Started working on task' });
    }
    if (['submitted', 'approved', 'rejected'].includes(status)) {
      history.push({ at: subAt || now, actorName: m.name, actorRole: m.role, action: 'submitted', status: 'submitted', note: `Submitted ${evidenceLinks.length} link(s)` });
    }
    if (['approved', 'rejected'].includes(status) && verifier) {
      history.push({ at: verAt || now, actorName: verifier.name, actorRole: verifier.role, action: status, status, note: verificationComment || status });
    }
    return {
      id,
      departmentId: deptId,
      departmentName: d.name,
      assigneeId: m.id,
      assigneeName: m.name,
      assigneeEmail: m.email,
      title,
      description,
      deadline,
      priority,
      status,
      evidenceLinks,
      submissionFiles: [],
      submissionNotes,
      submittedByUid: subAt ? m.id : null,
      submittedByEmail: subAt ? m.email : null,
      submittedByName: subAt ? m.name : '',
      submittedAt: subAt,
      verifiedByUid: verifier ? verifier.id : null,
      verifiedByName: verifier ? verifier.name : '',
      verifiedAt: verAt,
      verificationComment,
      weekKey: weekKey || isoWeekKey(deadline),
      verifiedWeekKey: verAt ? isoWeekKey(verAt.slice(0, 10)) : null,
      createdByUid: creator.id,
      createdByName: creator.name,
      createdByRole: creator.role,
      createdAt: now,
      updatedAt: verAt || subAt || now,
      history
    };
  };

  const tasks = [
    makeTask({
      id: 'mun-task-1', deptId: 'dept-finance', assigneeId: 'mem-chloe', createdById: 'mem-marcus',
      title: 'APUMUN 2026 Conference Budget Proposal',
      description: 'Prepare itemized delegate catering, printing, and auditorium fee forecast for APU Student Affairs approval.',
      deadlineOffset: 1, priority: 'high', status: 'submitted',
      evidenceLinks: [{ label: 'APUMUN Budget Sheet', url: 'https://docs.google.com/spreadsheets/d/apumun-2026-budget' }],
      submissionNotes: 'Updated vendor quotes from campus catering and placard printing suppliers.',
      submittedOffset: 0
    }),
    makeTask({
      id: 'mun-task-2', deptId: 'dept-finance', assigneeId: 'mem-ryan', createdById: 'mem-marcus',
      title: 'Corporate Sponsorship Pitch Deck & Contact List',
      description: 'Draft sponsorship tiers (Gold/Silver/Bronze) and list 15 Klang Valley partner contacts.',
      deadlineOffset: -2, priority: 'high', status: 'rejected',
      evidenceLinks: [{ label: 'Draft Deck v1', url: 'https://docs.google.com/presentation/d/apumun-sponsor-v1' }],
      submissionNotes: 'Shared initial 6 slides with bronze/silver options.',
      submittedOffset: -1, verifiedById: 'mem-marcus', verifiedOffset: 0,
      verificationComment: 'Missing deliverable benefits for Gold tier and APU branding footer. Revise and resubmit.'
    }),
    makeTask({
      id: 'mun-task-3', deptId: 'dept-finance', assigneeId: 'mem-chloe', createdById: 'mem-marcus',
      title: 'Delegate Registration Fee Reconciliation (Batch 1)',
      description: 'Cross-check bank transfer slips for the first 40 Early Bird delegates.',
      deadlineOffset: -6, priority: 'medium', status: 'approved',
      evidenceLinks: [{ label: 'Reconciled Ledger', url: 'https://docs.google.com/spreadsheets/d/apumun-earlybird' }],
      submissionNotes: 'All 40 receipts verified and matched to registration IDs.',
      submittedOffset: -7, verifiedById: 'mem-marcus', verifiedOffset: -6,
      verificationComment: 'Zero discrepancies. Excellent reconciliation.', weekKey: wPrev1
    }),
    makeTask({
      id: 'mun-task-4', deptId: 'dept-finance', assigneeId: 'mem-chloe', createdById: 'mem-marcus',
      title: 'Club Reimbursement Claims Archive',
      description: 'Scan and log all Term 1 workshop receipts into the Finance Drive.',
      deadlineOffset: 4, priority: 'low', status: 'in_progress'
    }),
    makeTask({
      id: 'mun-task-5', deptId: 'dept-pr', assigneeId: 'mem-priya', createdById: 'mem-nadia',
      title: 'Early Bird Delegate Recruitment Posters',
      description: 'Design Instagram carousel, WhatsApp banner, and APU campus digital display poster.',
      deadlineOffset: 2, priority: 'high', status: 'submitted',
      evidenceLinks: [
        { label: 'Canva Campaign Kit', url: 'https://www.canva.com/design/apumun-earlybird-kit' },
        { label: 'Caption Copy Doc', url: 'https://docs.google.com/document/d/apumun-captions' }
      ],
      submissionNotes: 'Exported 1080x1350 and 1920x1080 screen sizes with official APU MUN crest.',
      submittedOffset: 0
    }),
    makeTask({
      id: 'mun-task-6', deptId: 'dept-pr', assigneeId: 'mem-priya', createdById: 'mem-nadia',
      title: 'Committee Reveal Countdown Graphics',
      description: 'Prepare teaser visuals for UNSC, UNHRC, ECOSOC, and DISEC committees.',
      deadlineOffset: -5, priority: 'medium', status: 'approved',
      evidenceLinks: [{ label: 'Committee Reveal Folder', url: 'https://drive.google.com/drive/folders/apumun-reveals' }],
      submissionNotes: 'Uploaded all four council reveal templates.',
      submittedOffset: -6, verifiedById: 'mem-nadia', verifiedOffset: -5,
      verificationComment: 'Strong diplomatic typography and consistent UN Blue palette.', weekKey: wPrev1
    }),
    makeTask({
      id: 'mun-task-7', deptId: 'dept-pr', assigneeId: 'mem-priya', createdById: 'mem-nadia',
      title: 'External University MUN Society Outreach Email',
      description: 'Draft invitation email to UM, Sunway, Monash, and Taylor’s MUN clubs.',
      deadlineOffset: 5, priority: 'medium', status: 'not_started'
    }),
    makeTask({
      id: 'mun-task-8', deptId: 'dept-academics', assigneeId: 'mem-ethan', createdById: 'mem-daniel',
      title: 'UNSC Background Study Guide — Maritime Security',
      description: 'Write a 12-page study guide including historical context, bloc positions, and QARMAs.',
      deadlineOffset: 3, priority: 'high', status: 'in_progress'
    }),
    makeTask({
      id: 'mun-task-9', deptId: 'dept-academics', assigneeId: 'mem-ethan', createdById: 'mem-daniel',
      title: 'Beginner Rules of Procedure (RoP) Slide Deck',
      description: 'Create hands-on training slides covering GSL, moderated caucus, and draft resolutions.',
      deadlineOffset: -7, priority: 'medium', status: 'approved',
      evidenceLinks: [{ label: 'RoP Workshop Deck', url: 'https://docs.google.com/presentation/d/apumun-rop-guide' }],
      submissionNotes: 'Added sample motion scripts and voting procedure flowcharts.',
      submittedOffset: -8, verifiedById: 'mem-daniel', verifiedOffset: -7,
      verificationComment: 'Very clear for first-time APU delegates.', weekKey: wPrev1
    }),
    makeTask({
      id: 'mun-task-10', deptId: 'dept-logistics', assigneeId: 'mem-meiling', createdById: 'mem-farah',
      title: 'APU Auditorium & Committee Room Booking Form',
      description: 'Submit facility booking request for Auditorium 1 and 4 seminar rooms for conference weekend.',
      deadlineOffset: -1, priority: 'high', status: 'not_started'
    }),
    makeTask({
      id: 'mun-task-11', deptId: 'dept-logistics', assigneeId: 'mem-meiling', createdById: 'mem-farah',
      title: 'Country Placards & Delegate Lanyard Inventory',
      description: 'Count existing cardstock placards and confirm reorder quantities for 120 delegates.',
      deadlineOffset: -13, priority: 'low', status: 'approved',
      evidenceLinks: [{ label: 'Inventory Count Sheet', url: 'https://docs.google.com/spreadsheets/d/apumun-inventory' }],
      submissionNotes: 'Verified 85 reusable holders; need 40 additional lanyards.',
      submittedOffset: -14, verifiedById: 'mem-farah', verifiedOffset: -13,
      verificationComment: 'Accurate inventory list submitted on time.', weekKey: wPrev2
    }),
    makeTask({
      id: 'mun-task-12', deptId: 'dept-finance', assigneeId: 'mem-marcus', createdById: 'mem-inderbir',
      title: 'Semester Financial Summary for Secretariat Board',
      description: 'Consolidate department spending vs budget for the Board review meeting.',
      deadlineOffset: 2, priority: 'high', status: 'submitted',
      evidenceLinks: [{ label: 'Board Finance Brief', url: 'https://docs.google.com/spreadsheets/d/apumun-sem-summary' }],
      submissionNotes: 'Attached Q1–Q2 variance breakdown and remaining sponsorship targets.',
      submittedOffset: 0
    })
  ];

  const scoreRecords = [
    { id: 'scr-1', memberId: 'mem-chloe', memberName: 'Chloe Goh', memberEmail: 'chloe.fin@members.apumun.app', departmentId: 'dept-finance', type: 'points', delta: 30, severity: '', category: 'Task completion', reason: 'Zero-error Early Bird fee reconciliation for 40 delegates.', relatedTaskId: 'mun-task-3', date: offsetDate(-6), weekKey: wPrev1, recordedByUid: 'mem-marcus', recordedByName: 'Marcus Lim', recordedByRole: 'dept_head', recordedByEmail: 'head.finance@members.apumun.app' },
    { id: 'scr-2', memberId: 'mem-chloe', memberName: 'Chloe Goh', memberEmail: 'chloe.fin@members.apumun.app', departmentId: 'dept-finance', type: 'points', delta: 25, severity: '', category: 'Board commendation', reason: 'Rapid vendor quote comparison for conference budget.', relatedTaskId: 'mun-task-1', date: today(), weekKey: w0, recordedByUid: 'mem-inderbir', recordedByName: 'Inderbir Singh', recordedByRole: 'admin_board', recordedByEmail: 'secgen@members.apumun.app' },
    { id: 'scr-3', memberId: 'mem-ryan', memberName: 'Ryan Kumar', memberEmail: 'ryan.fin@members.apumun.app', departmentId: 'dept-finance', type: 'points', delta: 20, severity: '', category: 'Outreach support', reason: 'Compiled initial Klang Valley sponsor contact sheet.', relatedTaskId: '', date: offsetDate(-12), weekKey: wPrev2, recordedByUid: 'mem-marcus', recordedByName: 'Marcus Lim', recordedByRole: 'dept_head', recordedByEmail: 'head.finance@members.apumun.app' },
    { id: 'scr-4', memberId: 'mem-ryan', memberName: 'Ryan Kumar', memberEmail: 'ryan.fin@members.apumun.app', departmentId: 'dept-finance', type: 'strike', delta: 1, severity: 'minor', category: 'Incomplete deadline', reason: 'Sponsorship pitch deck missed required Gold tier deliverables past deadline.', relatedTaskId: 'mun-task-2', date: today(), weekKey: w0, recordedByUid: 'mem-marcus', recordedByName: 'Marcus Lim', recordedByRole: 'dept_head', recordedByEmail: 'head.finance@members.apumun.app' },
    { id: 'scr-5', memberId: 'mem-priya', memberName: 'Priya Nair', memberEmail: 'priya.pr@members.apumun.app', departmentId: 'dept-pr', type: 'points', delta: 25, severity: '', category: 'Task completion', reason: 'Delivered complete UNSC/UNHRC/ECOSOC/DISEC reveal graphics.', relatedTaskId: 'mun-task-6', date: offsetDate(-5), weekKey: wPrev1, recordedByUid: 'mem-nadia', recordedByName: 'Nadia Rahman', recordedByRole: 'dept_head', recordedByEmail: 'head.pr@members.apumun.app' },
    { id: 'scr-6', memberId: 'mem-priya', memberName: 'Priya Nair', memberEmail: 'priya.pr@members.apumun.app', departmentId: 'dept-pr', type: 'points', delta: 20, severity: '', category: 'Campaign excellence', reason: 'Delivered multi-format recruitment posters ahead of launch.', relatedTaskId: 'mun-task-5', date: today(), weekKey: w0, recordedByUid: 'mem-nadia', recordedByName: 'Nadia Rahman', recordedByRole: 'dept_head', recordedByEmail: 'head.pr@members.apumun.app' },
    { id: 'scr-7', memberId: 'mem-ethan', memberName: 'Ethan Chong', memberEmail: 'ethan.acad@members.apumun.app', departmentId: 'dept-academics', type: 'points', delta: 35, severity: '', category: 'Task completion', reason: 'Built comprehensive RoP beginner training deck.', relatedTaskId: 'mun-task-9', date: offsetDate(-7), weekKey: wPrev1, recordedByUid: 'mem-daniel', recordedByName: 'Daniel Wong', recordedByRole: 'dept_head', recordedByEmail: 'head.academics@members.apumun.app' },
    { id: 'scr-8', memberId: 'mem-meiling', memberName: 'Mei Ling', memberEmail: 'meiling.log@members.apumun.app', departmentId: 'dept-logistics', type: 'points', delta: 15, severity: '', category: 'Task completion', reason: 'Accurate placard and lanyard inventory check.', relatedTaskId: 'mun-task-11', date: offsetDate(-13), weekKey: wPrev2, recordedByUid: 'mem-farah', recordedByName: 'Farah Aziz', recordedByRole: 'dept_head', recordedByEmail: 'head.logistics@members.apumun.app' },
    { id: 'scr-9', memberId: 'mem-meiling', memberName: 'Mei Ling', memberEmail: 'meiling.log@members.apumun.app', departmentId: 'dept-logistics', type: 'strike', delta: 1, severity: 'warning', category: 'Missed deadline', reason: 'APU auditorium booking form not started after deadline.', relatedTaskId: 'mun-task-10', date: today(), weekKey: w0, recordedByUid: 'mem-farah', recordedByName: 'Farah Aziz', recordedByRole: 'dept_head', recordedByEmail: 'head.logistics@members.apumun.app' },
    { id: 'scr-10', memberId: 'mem-marcus', memberName: 'Marcus Lim', memberEmail: 'head.finance@members.apumun.app', departmentId: 'dept-finance', type: 'points', delta: 45, severity: '', category: 'Department leadership', reason: 'Strong Finance department oversight and timely reporting.', relatedTaskId: 'mun-task-12', date: offsetDate(-2), weekKey: w0, recordedByUid: 'mem-inderbir', recordedByName: 'Inderbir Singh', recordedByRole: 'admin_board', recordedByEmail: 'secgen@members.apumun.app' },
    { id: 'scr-11', memberId: 'mem-nadia', memberName: 'Nadia Rahman', memberEmail: 'head.pr@members.apumun.app', departmentId: 'dept-pr', type: 'points', delta: 35, severity: '', category: 'Department leadership', reason: 'Coordinated Term 2 delegate recruitment drive.', relatedTaskId: '', date: offsetDate(-6), weekKey: wPrev1, recordedByUid: 'mem-inderbir', recordedByName: 'Inderbir Singh', recordedByRole: 'admin_board', recordedByEmail: 'secgen@members.apumun.app' },
    { id: 'scr-12', memberId: 'mem-daniel', memberName: 'Daniel Wong', memberEmail: 'head.academics@members.apumun.app', departmentId: 'dept-academics', type: 'points', delta: 40, severity: '', category: 'Department leadership', reason: 'Chair training syllabus finalized across 4 councils.', relatedTaskId: '', date: offsetDate(-6), weekKey: wPrev1, recordedByUid: 'mem-inderbir', recordedByName: 'Inderbir Singh', recordedByRole: 'admin_board', recordedByEmail: 'secgen@members.apumun.app' },
    { id: 'scr-13', memberId: 'mem-farah', memberName: 'Farah Aziz', memberEmail: 'head.logistics@members.apumun.app', departmentId: 'dept-logistics', type: 'points', delta: 30, severity: '', category: 'Department leadership', reason: 'Prepared full campus conference venue blueprint.', relatedTaskId: '', date: offsetDate(-6), weekKey: wPrev1, recordedByUid: 'mem-inderbir', recordedByName: 'Inderbir Singh', recordedByRole: 'admin_board', recordedByEmail: 'secgen@members.apumun.app' },
    { id: 'scr-14', memberId: 'mem-alicia', memberName: 'Alicia Tan', memberEmail: 'deputy.sg@members.apumun.app', departmentId: 'dept-admin', type: 'points', delta: 40, severity: '', category: 'Secretariat governance', reason: 'Drafted APU MUN semester calendar and inter-club invites.', relatedTaskId: '', date: offsetDate(-8), weekKey: wPrev1, recordedByUid: 'mem-inderbir', recordedByName: 'Inderbir Singh', recordedByRole: 'admin_board', recordedByEmail: 'secgen@members.apumun.app' },
    { id: 'scr-15', memberId: 'mem-inderbir', memberName: 'Inderbir Singh', memberEmail: 'secgen@members.apumun.app', departmentId: 'dept-admin', type: 'points', delta: 50, severity: '', category: 'Secretariat governance', reason: 'Led Executive Board planning and conference charter.', relatedTaskId: '', date: offsetDate(-8), weekKey: wPrev1, recordedByUid: 'mem-alicia', recordedByName: 'Alicia Tan', recordedByRole: 'admin_board', recordedByEmail: 'deputy.sg@members.apumun.app' }
  ].map(r => ({ ...r, createdAt: now }));

  return { departments, members, tasks, scoreRecords };
}
