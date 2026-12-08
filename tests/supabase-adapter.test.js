import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  isSupabaseConfigured,
  makeUniqueMemberId,
  mapDepartmentFromDb,
  mapMemberFromDb,
  mapTaskFromDb,
  mapTaskToDb,
  mapScoreRecordFromDb
} from '../js/supabase.js';
import { createTestStore as createDemoStore } from './helpers/test-store.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function installMockLocalStorage() {
  const map = new Map();
  globalThis.localStorage = {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); },
    clear: () => { map.clear(); }
  };
}

test('Supabase config validator rejects placeholders and accepts real URL + publishable key', () => {
  assert.equal(isSupabaseConfigured({ supabaseEnabled: true, supabaseUrl: 'https://YOUR_PROJECT_REF.supabase.co', supabaseKey: 'YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY' }), false);
  assert.equal(isSupabaseConfigured({ supabaseEnabled: false, supabaseUrl: 'https://abcxyz.supabase.co', supabaseKey: 'sb_publishable_1234567890abcdef' }), false);
  assert.equal(isSupabaseConfigured({ supabaseEnabled: true, supabaseUrl: 'https://abcxyz.supabase.co', supabaseKey: 'sb_publishable_1234567890abcdef' }), true);
});

test('Supabase DB row mappers round-trip departments, members, tasks, and score records losslessly', () => {
  const id1 = makeUniqueMemberId();
  const id2 = makeUniqueMemberId();
  assert.match(id1, /^APUMUN-[A-Z0-9]{6}$/);
  assert.notEqual(id1, id2);

  const dept = mapDepartmentFromDb({
    id: 'dept-finance', name: 'Finance', code: 'FIN',
    description: 'Budgets', color: 'gold', head_member_id: 'mem-marcus',
    created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z'
  });
  assert.equal(dept.headMemberId, 'mem-marcus');

  const mem = mapMemberFromDb({
    id: 'APUMUN-1234AB', name: 'Sarah Lim', email: 'sarah.fin@members.apumun.app',
    role: 'member', title: 'Finance Officer', department_id: 'dept-finance',
    color: 'gold', active: true, points: 35, strikes: 1,
    created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z'
  });
  assert.equal(mem.departmentId, 'dept-finance');
  assert.equal(mem.points, 35);
  assert.equal(mem.strikes, 1);

  const taskIn = {
    id: 'mun-task-99',
    departmentId: 'dept-finance',
    departmentName: 'Finance',
    assigneeId: 'APUMUN-1234AB',
    assigneeName: 'Sarah Lim',
    assigneeEmail: 'sarah.fin@members.apumun.app',
    title: 'Budget Review',
    description: 'Verify receipts',
    deadline: '2026-12-20',
    priority: 'high',
    status: 'submitted',
    evidenceLinks: [{ label: 'Sheet', url: 'https://docs.google.com/spreadsheets/d/1' }],
    submissionFiles: [],
    submissionNotes: 'Done',
    submittedByUid: 'uid-1',
    submittedByEmail: 'sarah.fin@members.apumun.app',
    submittedByName: 'Sarah Lim',
    submittedAt: '2026-12-07T08:00:00Z',
    verifiedByUid: null,
    verifiedByName: '',
    verifiedAt: null,
    verificationComment: '',
    weekKey: '2026-W50',
    verifiedWeekKey: null,
    createdByUid: 'uid-admin',
    createdByName: 'Inderbir Singh',
    createdByRole: 'admin_board',
    history: [{ at: '2026-12-07T08:00:00Z', action: 'submitted', status: 'submitted', note: 'Submitted' }],
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-07T08:00:00Z'
  };
  const taskRoundTrip = mapTaskFromDb(mapTaskToDb(taskIn));
  assert.deepEqual(taskRoundTrip, taskIn);

  const score = mapScoreRecordFromDb({
    id: 'scr-1', member_id: 'APUMUN-1234AB', member_name: 'Sarah Lim',
    member_email: 'sarah.fin@members.apumun.app', department_id: 'dept-finance',
    type: 'points', delta: 20, severity: '', category: 'Task completion',
    reason: 'Accurate work', related_task_id: 'mun-task-99', date: '2026-12-07',
    week_key: '2026-W50', recorded_by_uid: 'uid-head', recorded_by_name: 'Marcus Lim',
    recorded_by_role: 'dept_head', recorded_by_email: 'head.finance@members.apumun.app',
    created_at: '2026-12-07T09:00:00Z'
  });
  assert.equal(score.delta, 20);
  assert.equal(score.recordedByRole, 'dept_head');
});

test('supabase-setup.sql passes Postgres RLS & Supabase security checklist', () => {
  const sql = readFileSync(join(root, 'supabase-setup.sql'), 'utf8');

  // RLS enabled on all 5 public tables
  for (const tbl of ['departments', 'members', 'club_users', 'tasks', 'score_records']) {
    assert.ok(sql.includes(`ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY;`), `Missing RLS on ${tbl}`);
  }
  // Never uses deprecated auth.role() or unsafe user_metadata in RLS
  assert.ok(!sql.includes('auth.role()'), 'Must not use deprecated auth.role()');
  assert.ok(!sql.includes('user_metadata'), 'Must not use editable user_metadata in SQL policies');

  // Uses private schema helpers with strict search_path and (SELECT auth.uid())
  assert.ok(sql.includes('CREATE SCHEMA IF NOT EXISTS private;'));
  assert.ok(sql.includes("SET search_path = ''"));
  assert.ok(sql.includes('(SELECT auth.uid())'));
  assert.ok(sql.includes('REVOKE ALL ON public.departments, public.members, public.club_users, public.tasks, public.score_records FROM anon;'));
  assert.ok(sql.includes('FOR SELECT TO authenticated'));
  assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.record_manual_score('));
  assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.remove_department_safe('));
  assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.quarterly_reset_club('));
  assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.bootstrap_first_admin('));
  assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.save_department_safe('));
  assert.ok(sql.includes('CREATE OR REPLACE TRIGGER trg_guard_member_update'));
  assert.ok(sql.includes('CREATE OR REPLACE TRIGGER trg_guard_task_update'));
});

test('Member creation generates unique APUMUN ID + password login, and quarterly reset works for Admin only', async () => {
  installMockLocalStorage();
  const store = createDemoStore();
  let latest = null;
  const adminUser = {
    uid: 'demo-mem-inderbir', memberId: 'mem-inderbir',
    email: 'secgen@members.apumun.app', name: 'Inderbir Singh',
    role: 'admin_board', departmentId: 'dept-admin'
  };
  const unsub = store.subscribe(adminUser, snap => { latest = snap; });

  // Create member with unique ID and chosen password
  const created = await store.createMember({
    name: 'Sarah Lim',
    title: 'Finance Officer',
    email: 'sarah.fin@members.apumun.app',
    role: 'member',
    departmentId: 'dept-finance'
  }, { password: 'MunPassword2026' });

  assert.match(created.id, /^APUMUN-[A-Z0-9]{6}$/);
  assert.equal(created.loginId, 'sarah.fin');
  assert.equal(created.password, 'MunPassword2026');

  // New member can log in using either username OR unique APUMUN ID with their password
  assert.equal(store.findDemoMemberByLogin('sarah.fin', 'MunPassword2026')?.id, created.id);
  assert.equal(store.findDemoMemberByLogin(created.id, 'MunPassword2026')?.id, created.id);
  assert.throws(() => store.findDemoMemberByLogin('sarah.fin', 'WrongPass'), /Wrong password/i);

  // Quarterly reset clears tasks, points, and strikes cleanly for Admin / Board
  assert.ok(latest.tasks.length > 0);
  assert.ok(latest.scoreRecords.length > 0);
  const res = await store.quarterlyReset({ clearTasks: true, resetPoints: true, resetStrikes: true });
  assert.ok(res.tasksRemoved > 0);
  assert.ok(res.scoreRecordsRemoved > 0);
  assert.equal(latest.tasks.length, 0);
  assert.equal(latest.scoreRecords.length, 0);
  assert.ok(latest.members.every(m => m.points === 0 && m.strikes === 0));
  unsub();

  // Dept Head cannot run quarterly reset
  const finUser = {
    uid: 'demo-mem-marcus', memberId: 'mem-marcus',
    email: 'head.finance@members.apumun.app', name: 'Marcus Lim',
    role: 'dept_head', departmentId: 'dept-finance'
  };
  const unsub2 = store.subscribe(finUser, () => {});
  await assert.rejects(store.quarterlyReset(), /Admin \/ Board/i);
  unsub2();
});
