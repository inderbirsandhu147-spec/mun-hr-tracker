import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ROLES, TASK_STATUSES,
  validateEvidenceLinks, validateEvidenceFile,
  computeScoreboard, computeWeeklyContributions
} from '../js/domain.js';
import { createTestStore as createDemoStore } from './helpers/test-store.js';
import {
  navItemsForRole,
  renderAdminDashboard,
  renderDeptHeadDashboard,
  renderMemberDashboard,
  renderScoreboardPage,
  renderDepartmentsPage,
  renderExportsPage,
  renderTaskModal
} from '../js/ui.js';

function installMockLocalStorage() {
  const map = new Map();
  globalThis.localStorage = {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); },
    clear: () => { map.clear(); }
  };
}

function connectAs(store, memberId) {
  const dir = store.getDemoDirectory();
  const member = dir.members.find(m => m.id === memberId);
  assert.ok(member, `Member ${memberId} must exist in demo directory`);
  const user = {
    uid: `test-${member.id}`,
    memberId: member.id,
    email: member.email,
    name: member.name,
    role: member.role,
    departmentId: member.departmentId
  };
  let latest = null;
  const unsub = store.subscribe(user, snapshot => { latest = snapshot; });
  return { user, getData: () => latest, unsub };
}

test('Hierarchy defines exact 3 APU MUN roles and 5 task statuses', () => {
  assert.deepEqual(ROLES, ['admin_board', 'dept_head', 'member']);
  assert.deepEqual(TASK_STATUSES, ['not_started', 'in_progress', 'submitted', 'approved', 'rejected']);
});

test('Strict Department Isolation: Finance Dept Head sees ONLY Finance and cannot view or mutate PR/Admin/other departments', async () => {
  installMockLocalStorage();
  const store = createDemoStore();
  const fin = connectAs(store, 'mem-marcus');
  const data = fin.getData();

  // Only Finance department is visible
  assert.equal(data.departments.length, 1);
  assert.equal(data.departments[0].id, 'dept-finance');
  assert.equal(data.departments[0].name, 'Finance');

  // Every visible member, task, and score record belongs strictly to dept-finance
  assert.ok(data.members.length >= 2);
  assert.ok(data.members.every(m => m.departmentId === 'dept-finance'));
  assert.ok(data.tasks.length >= 2);
  assert.ok(data.tasks.every(t => t.departmentId === 'dept-finance'));
  assert.ok(data.scoreRecords.every(r => r.departmentId === 'dept-finance'));

  // Zero leakage of PR, Admin, Academics, or Logistics
  const serialized = JSON.stringify(data);
  assert.ok(!serialized.includes('dept-pr'));
  assert.ok(!serialized.includes('PR & Marketing'));
  assert.ok(!serialized.includes('dept-admin'));
  assert.ok(!serialized.includes('dept-academics'));
  assert.ok(!serialized.includes('dept-logistics'));

  // Blocked from creating or removing departments
  await assert.rejects(
    store.createDepartment({ name: 'Rogue Dept', code: 'ROG' }),
    /Admin \/ Board/i
  );
  await assert.rejects(
    store.removeDepartment('dept-pr', { reassignToId: 'dept-finance' }),
    /Admin \/ Board/i
  );

  // Blocked from assigning tasks to PR department or PR member
  await assert.rejects(
    store.createTasks({
      departmentId: 'dept-pr',
      title: 'Unauthorized PR task',
      description: 'Should fail',
      deadline: '2026-12-20',
      assigneeIds: ['mem-priya']
    }),
    /own department/i
  );

  // Blocked from scoring PR member, Admin/Board member, or self
  await assert.rejects(
    store.addScoreRecord({ type: 'points', memberId: 'mem-priya', delta: 10, category: 'Test', reason: 'Cross dept' }),
    /own department/i
  );
  await assert.rejects(
    store.addScoreRecord({ type: 'strike', memberId: 'mem-inderbir', delta: 1, severity: 'minor', category: 'Test', reason: 'Board target' }),
    /own department|Admin \/ Board/i
  );
  await assert.rejects(
    store.addScoreRecord({ type: 'points', memberId: 'mem-marcus', delta: 50, category: 'Self', reason: 'Self points' }),
    /cannot modify your own/i
  );

  // Blocked from self-verifying own submitted task (mun-task-12) or verifying PR task (mun-task-5)
  await assert.rejects(
    store.verifyTask('mun-task-12', 'approved', 'Self verify'),
    /cannot verify your own/i
  );
  await assert.rejects(
    store.verifyTask('mun-task-5', 'approved', 'Cross-dept verify'),
    /Only Admin \/ Board or this department/i
  );

  fin.unsub();
});

test('Admin / Board sees all departments, creates & removes departments (empty and populated with reassignment), and scores across departments', async () => {
  installMockLocalStorage();
  const store = createDemoStore();
  const board = connectAs(store, 'mem-inderbir');
  assert.equal(board.getData().departments.length, 5);

  // Create new department
  const newDeptId = await store.createDepartment({
    name: 'Delegate Affairs',
    code: 'DEL',
    description: 'Handles delegate allocations and hospitality',
    color: 'teal'
  });
  assert.equal(board.getData().departments.length, 6);

  // Remove empty department directly
  await store.removeDepartment(newDeptId);
  assert.equal(board.getData().departments.length, 5);

  // Removing populated department without reassignToId fails safely
  await assert.rejects(
    store.removeDepartment('dept-logistics'),
    /Select a destination department/i
  );

  // Removing populated department WITH reassignment moves members, tasks, and scoreRecords
  const prevLogMembers = board.getData().members.filter(m => m.departmentId === 'dept-logistics').map(m => m.id);
  assert.ok(prevLogMembers.length >= 2);
  await store.removeDepartment('dept-logistics', { reassignToId: 'dept-admin' });
  assert.equal(board.getData().departments.length, 4);
  assert.ok(!board.getData().departments.some(d => d.id === 'dept-logistics'));
  for (const id of prevLogMembers) {
    const moved = board.getData().members.find(m => m.id === id);
    assert.equal(moved.departmentId, 'dept-admin');
    assert.notEqual(moved.role, 'dept_head'); // former head demoted safely upon merge
  }
  assert.ok(board.getData().tasks.every(t => t.departmentId !== 'dept-logistics'));
  assert.ok(board.getData().scoreRecords.every(r => r.departmentId !== 'dept-logistics'));

  // Admin / Board manually awards points & issues strike across departments, but cannot self-score
  const prBefore = board.getData().members.find(m => m.id === 'mem-priya');
  await store.addScoreRecord({
    type: 'points',
    memberId: 'mem-priya',
    delta: 25,
    category: 'Campaign excellence',
    reason: 'Delivered conference press kit ahead of schedule'
  });
  const prAfter = board.getData().members.find(m => m.id === 'mem-priya');
  assert.equal(prAfter.points, prBefore.points + 25);

  await assert.rejects(
    store.addScoreRecord({ type: 'points', memberId: 'mem-inderbir', delta: 100, category: 'Self', reason: 'Nope' }),
    /cannot modify your own/i
  );

  board.unsub();
});

test('Strictly manual points & strikes (no auto features) + full 5-status verification lifecycle', async () => {
  installMockLocalStorage();
  const store = createDemoStore();

  // 1. Finance Head assigns a new task to Chloe (mem-chloe)
  let fin = connectAs(store, 'mem-marcus');
  const [taskId] = await store.createTasks({
    departmentId: 'dept-finance',
    title: 'Prepare APU MUN Closing Gala Invoice Sheet',
    description: 'Itemize catering, AV equipment, and delegate certificates.',
    deadline: '2026-12-18',
    priority: 'high',
    assigneeIds: ['mem-chloe']
  });
  assert.equal(fin.getData().tasks.find(t => t.id === taskId).status, 'not_started');
  fin.unsub();

  // 2. Evidence link & file validation guards
  assert.throws(() => validateEvidenceLinks([{ label: 'Bad', url: 'javascript:alert(1)' }]), /http or https/i);
  assert.throws(() => validateEvidenceFile({ name: 'malware.exe', size: 100 }), /PDF, JPG, PNG/i);
  assert.throws(() => validateEvidenceFile({ name: 'huge.pdf', size: 15 * 1024 * 1024 }), /10 MB/i);

  // 3. Chloe moves task Not Started -> In Progress -> Submitted with evidence link
  let chloe = connectAs(store, 'mem-chloe');
  await store.updateMemberTaskStatus(taskId, 'in_progress', {});
  assert.equal(chloe.getData().tasks.find(t => t.id === taskId).status, 'in_progress');

  await store.updateMemberTaskStatus(taskId, 'submitted', {
    submissionNotes: 'Drafted full gala invoice sheet with vendor quotes.',
    evidenceLinks: [{ label: 'Gala Budget Sheet', url: 'https://docs.google.com/spreadsheets/d/apu-mun-gala' }]
  });
  let submittedTask = chloe.getData().tasks.find(t => t.id === taskId);
  assert.equal(submittedTask.status, 'submitted');
  assert.equal(submittedTask.submittedByEmail, 'chloe.fin@members.apumun.app');
  assert.equal(submittedTask.evidenceLinks.length, 1);

  // Chloe cannot approve her own task
  await assert.rejects(store.verifyTask(taskId, 'approved', 'Self approve'), /verify/i);
  chloe.unsub();

  // 4. Finance Head rejects (requires comment) -> NO auto strike!
  fin = connectAs(store, 'mem-marcus');
  const chloeBeforeReject = fin.getData().members.find(m => m.id === 'mem-chloe');
  const recordsBeforeReject = fin.getData().scoreRecords.length;

  await assert.rejects(store.verifyTask(taskId, 'rejected', ''), /feedback/i);
  await store.verifyTask(taskId, 'rejected', 'Add SST breakdown column before approval.');

  assert.equal(fin.getData().tasks.find(t => t.id === taskId).status, 'rejected');
  assert.equal(fin.getData().members.find(m => m.id === 'mem-chloe').strikes, chloeBeforeReject.strikes);
  assert.equal(fin.getData().members.find(m => m.id === 'mem-chloe').points, chloeBeforeReject.points);
  assert.equal(fin.getData().scoreRecords.length, recordsBeforeReject);
  fin.unsub();

  // 5. Chloe reopens Rejected -> In Progress -> Resubmits
  chloe = connectAs(store, 'mem-chloe');
  await store.updateMemberTaskStatus(taskId, 'in_progress', {});
  assert.equal(chloe.getData().tasks.find(t => t.id === taskId).status, 'in_progress');
  await store.updateMemberTaskStatus(taskId, 'submitted', {
    submissionNotes: 'Updated with 8% SST breakdown and updated grand total.',
    evidenceLinks: [{ label: 'Gala Budget Sheet v2', url: 'https://docs.google.com/spreadsheets/d/apu-mun-gala-v2' }]
  });
  chloe.unsub();

  // 6. Finance Head approves -> NO auto points!
  fin = connectAs(store, 'mem-marcus');
  const chloeBeforeApprove = fin.getData().members.find(m => m.id === 'mem-chloe');
  const recordsBeforeApprove = fin.getData().scoreRecords.length;

  await store.verifyTask(taskId, 'approved', 'Accurate SST breakdown, approved.');
  const approvedTask = fin.getData().tasks.find(t => t.id === taskId);
  assert.equal(approvedTask.status, 'approved');
  assert.equal(approvedTask.verifiedByName, 'Marcus Lim');
  assert.equal(fin.getData().members.find(m => m.id === 'mem-chloe').points, chloeBeforeApprove.points);
  assert.equal(fin.getData().members.find(m => m.id === 'mem-chloe').strikes, chloeBeforeApprove.strikes);
  assert.equal(fin.getData().scoreRecords.length, recordsBeforeApprove);

  // 7. Finance Head MANUALLY awards points to Chloe and MANUALLY gives & clears strike for Ryan
  await store.addScoreRecord({
    type: 'points',
    memberId: 'mem-chloe',
    delta: 20,
    category: 'Task completion',
    reason: 'Completed gala invoice sheet accurately after revision',
    relatedTaskId: taskId
  });
  assert.equal(fin.getData().members.find(m => m.id === 'mem-chloe').points, chloeBeforeApprove.points + 20);

  const ryanBefore = fin.getData().members.find(m => m.id === 'mem-ryan');
  await store.addScoreRecord({
    type: 'strike',
    memberId: 'mem-ryan',
    delta: 1,
    severity: 'major',
    category: 'Failed to complete task',
    reason: 'Missed vendor deposit confirmation deadline'
  });
  assert.equal(fin.getData().members.find(m => m.id === 'mem-ryan').strikes, ryanBefore.strikes + 1);

  await store.addScoreRecord({
    type: 'strike',
    memberId: 'mem-ryan',
    delta: -1,
    severity: 'minor',
    category: 'Strike cleared',
    reason: 'Submitted recovery evidence and apologized'
  });
  assert.equal(fin.getData().members.find(m => m.id === 'mem-ryan').strikes, ryanBefore.strikes);

  fin.unsub();
});

test('Normal member strictly sees only own records and cannot edit others or self-score', async () => {
  installMockLocalStorage();
  const store = createDemoStore();
  const chloe = connectAs(store, 'mem-chloe');
  const data = chloe.getData();

  assert.equal(data.departments.length, 1);
  assert.equal(data.departments[0].id, 'dept-finance');
  assert.equal(data.members.length, 1);
  assert.equal(data.members[0].id, 'mem-chloe');
  assert.ok(data.tasks.every(t => t.assigneeId === 'mem-chloe'));
  assert.ok(data.scoreRecords.every(r => r.memberId === 'mem-chloe'));

  // Cannot see Ryan's tasks or modify Ryan's task
  const dir = store.getDemoDirectory();
  assert.ok(dir.members.some(m => m.id === 'mem-ryan'));
  assert.ok(!data.members.some(m => m.id === 'mem-ryan'));

  // Blocked from updating another person's task
  await assert.rejects(
    store.updateMemberTaskStatus('mun-task-2', 'in_progress', {}),
    /own assigned tasks/i
  );

  // Blocked from changing own points, creating tasks, or creating departments
  await assert.rejects(
    store.addScoreRecord({ type: 'points', memberId: 'mem-chloe', delta: 99, category: 'Hack', reason: 'Self' }),
    /Admin \/ Board or Department Heads/i
  );
  await assert.rejects(
    store.createTasks({ departmentId: 'dept-finance', title: 'X', description: 'Y', deadline: '2026-12-20', assigneeIds: ['mem-chloe'] }),
    /Admin \/ Board or Department Heads/i
  );
  await assert.rejects(
    store.createDepartment({ name: 'No', code: 'NO' }),
    /Admin \/ Board/i
  );

  chloe.unsub();
});

test('Role-specific dashboards, navigation, MUN assets, and isolated UI rendering', () => {
  installMockLocalStorage();
  const store = createDemoStore();

  // Admin / Board UI
  const board = connectAs(store, 'mem-inderbir');
  const boardNavKeys = navItemsForRole('admin_board').map(n => n[0]);
  assert.ok(boardNavKeys.includes('departments'));
  assert.ok(boardNavKeys.includes('scoreboard'));
  assert.ok(boardNavKeys.includes('members'));
  assert.ok(boardNavKeys.includes('exports'));

  const boardHtml = renderAdminDashboard({ user: board.user, data: board.getData(), state: {} });
  assert.ok(boardHtml.includes('Asia Pacific University') || boardHtml.includes('ASIA PACIFIC UNIVERSITY'));
  assert.ok(boardHtml.includes('mun-hero-emblem.svg'));
  assert.ok(boardHtml.includes('btn-scoreboard.png'));
  assert.ok(boardHtml.includes('Finance'));
  assert.ok(boardHtml.includes('PR &amp; Marketing'));
  assert.ok(boardHtml.includes('data-remove-dept'));

  const deptHtml = renderDepartmentsPage({ data: board.getData() });
  assert.ok(deptHtml.includes('Create Department'));
  assert.ok(deptHtml.includes('Remove Department'));
  board.unsub();

  // Finance Department Head UI (isolated from PR / Admin / Academics / Logistics)
  const fin = connectAs(store, 'mem-marcus');
  const finNavKeys = navItemsForRole('dept_head').map(n => n[0]);
  assert.ok(finNavKeys.includes('scoreboard'));
  assert.ok(finNavKeys.includes('verify'));
  assert.ok(finNavKeys.includes('exports'));
  assert.ok(!finNavKeys.includes('departments'));
  assert.ok(!finNavKeys.includes('members'));

  const finDashHtml = renderDeptHeadDashboard({ user: fin.user, data: fin.getData(), state: {} });
  const finScoreHtml = renderScoreboardPage({ user: fin.user, data: fin.getData(), state: {} });
  const finExportsHtml = renderExportsPage({ user: fin.user, data: fin.getData(), state: {} });
  const combinedFinHtml = finDashHtml + finScoreHtml + finExportsHtml;
  assert.ok(combinedFinHtml.includes('Finance'));
  assert.ok(combinedFinHtml.includes('btn-points.png'));
  assert.ok(combinedFinHtml.includes('btn-strike.png'));
  assert.ok(combinedFinHtml.includes('scoreboard-csv'));
  assert.ok(combinedFinHtml.includes('scoreboard-json'));
  assert.ok(!combinedFinHtml.includes('PR &amp; Marketing'));
  assert.ok(!combinedFinHtml.includes('Admin &amp; Secretariat'));
  assert.ok(!combinedFinHtml.includes('Academics &amp; Research'));
  assert.ok(!combinedFinHtml.includes('Logistics &amp; Events'));
  fin.unsub();

  // Normal Member UI
  const mem = connectAs(store, 'mem-chloe');
  const memNavKeys = navItemsForRole('member').map(n => n[0]);
  assert.deepEqual(memNavKeys, ['dashboard', 'tasks', 'weekly', 'my-scores']);

  const memDashHtml = renderMemberDashboard({ user: mem.user, data: mem.getData(), state: {} });
  assert.ok(memDashHtml.includes('Welcome, Chloe'));
  assert.ok(memDashHtml.includes('Read-only'));
  assert.ok(!memDashHtml.includes('Give Points'));
  assert.ok(!memDashHtml.includes('Give Strike'));

  const taskHtml = renderTaskModal({ task: mem.getData().tasks[0], user: mem.user, data: mem.getData() });
  assert.ok(taskHtml.includes('evidence-link') || taskHtml.includes('Submit Evidence') || taskHtml.includes('Verified'));
  mem.unsub();

  // Weekly contribution calculation sanity check
  const board2 = connectAs(store, 'mem-inderbir');
  const weekly = computeWeeklyContributions({
    members: board2.getData().members,
    departments: board2.getData().departments,
    tasks: board2.getData().tasks,
    scoreRecords: board2.getData().scoreRecords,
    weekKey: 'all'
  });
  assert.equal(weekly.length, board2.getData().members.length);
  const scoreboard = computeScoreboard({
    members: board2.getData().members,
    departments: board2.getData().departments,
    tasks: board2.getData().tasks
  });
  assert.equal(scoreboard[0].rank, 1);
  assert.ok(scoreboard[0].points >= scoreboard[scoreboard.length - 1].points);
  board2.unsub();
});
