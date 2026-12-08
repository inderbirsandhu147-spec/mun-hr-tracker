import {
  CLUB_NAME, ROLES, ROLE_LABELS, TASK_STATUSES, TASK_STATUS_LABELS,
  PRIORITIES, STRIKE_SEVERITIES, DEPT_COLORS,
  today, offsetDate, safeURL, shownId, makePassword,
  isoWeekKey, weekBounds, listAvailableWeeks, isTaskOverdue,
  computeScoreboard, computeWeeklyContributions, computeDepartmentSummaries
} from './domain.js';

export const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

export const icon = (name, cls = '') => `<img class="ui-icon ${cls}" src="./assets/icons/${esc(name)}.svg" alt="" aria-hidden="true">`;
export const pngBadge = (name, cls = '') => `<img class="png-badge ${cls}" src="./assets/icons-png/${esc(name)}.png" alt="" aria-hidden="true">`;

export const initials = name => String(name || 'M').trim().split(/\s+/).slice(0, 2).map(n => n[0]).join('').toUpperCase();

const friendlyDate = (date, opts = { month: 'short', day: 'numeric' }) => {
  const value = new Date(`${String(date || '').slice(0, 10)}T12:00:00`);
  return Number.isNaN(value.getTime()) ? '—' : new Intl.DateTimeFormat('en-GB', opts).format(value);
};

const deadlineHtml = (date, status) => {
  if (!date) return '—';
  const overdue = status !== 'approved' && date < today();
  const label = date === today() ? 'Today' : date === offsetDate(1) ? 'Tomorrow' : friendlyDate(date);
  return overdue ? `<span class="delta-neg">${esc(label)} (Overdue)</span>` : esc(label);
};

export const statusChip = status => `<span class="chip status-${esc(status)}">${esc(TASK_STATUS_LABELS[status] || status)}</span>`;
export const priorityChip = priority => `<span class="chip priority-${esc(priority || 'medium')}">${esc((priority || 'medium')[0].toUpperCase() + (priority || 'medium').slice(1))}</span>`;
export const roleBadge = role => `<span class="role-pill ${esc(role)}">${esc(ROLE_LABELS[role] || role)}</span>`;

export function navItemsForRole(role, counts = {}) {
  if (role === 'admin_board') {
    return [
      ['dashboard', 'globe-dashboard', 'Board Overview'],
      ['departments', 'departments', 'Departments'],
      ['scoreboard', 'scoreboard-trophy', 'Full Scoreboard'],
      ['verify', 'verify-seal', 'Verification Queue', counts.verifyPending || 0],
      ['tasks', 'tasks-gavel', 'All Tasks'],
      ['weekly', 'weekly-calendar', 'Weekly Records'],
      ['members', 'members-delegates', 'Members & Roles'],
      ['exports', 'export-download', 'Export CSV / JSON']
    ];
  }
  if (role === 'dept_head') {
    return [
      ['dashboard', 'globe-dashboard', 'Dept Dashboard'],
      ['scoreboard', 'scoreboard-trophy', 'Dept Scoreboard'],
      ['verify', 'verify-seal', 'Verification Queue', counts.verifyPending || 0],
      ['tasks', 'tasks-gavel', 'Department Tasks'],
      ['weekly', 'weekly-calendar', 'Weekly Record'],
      ['exports', 'export-download', 'Export CSV / JSON']
    ];
  }
  return [
    ['dashboard', 'globe-dashboard', 'My Dashboard'],
    ['tasks', 'tasks-gavel', 'My Tasks', counts.myActive || 0],
    ['weekly', 'weekly-calendar', 'My Weekly Record'],
    ['my-scores', 'points-star', 'My Points & Strikes']
  ];
}

function statCard(title, value, detail, iconName, detailClass = '') {
  return `<div class="stat"><div class="stat-top"><span>${esc(title)}</span><span class="stat-icon">${icon(iconName, 'sm')}</span></div><strong>${esc(value)}</strong><div class="stat-bottom"><span class="${detailClass}">${esc(detail)}</span></div></div>`;
}

function panelBox(title, subtitle, content, action = '') {
  return `<section class="panel"><div class="panel-head"><div><h2>${esc(title)}</h2>${subtitle ? `<p>${esc(subtitle)}</p>` : ''}</div>${action}</div>${content}</section>`;
}

function emptyBox(title, text, action = '') {
  return `<div class="empty">${icon('globe-dashboard', 'lg')}<h3>${esc(title)}</h3><p>${esc(text)}</p>${action}</div>`;
}

function weekSelectorHtml(availableWeeks, selectedWeek) {
  return `<label class="small muted inline-actions">Week <select id="week-filter" aria-label="Select week">
    <option value="all" ${selectedWeek === 'all' ? 'selected' : ''}>All weeks</option>
    ${availableWeeks.map(w => `<option value="${esc(w)}" ${selectedWeek === w ? 'selected' : ''}>${esc(w)} (${esc(weekBounds(w).label)})</option>`).join('')}
  </select></label>`;
}

export function canScoreMember(actor, target) {
  if (!actor || !target) return false;
  const isSelf = (actor.memberId && target.memberId === actor.memberId) || (actor.memberId && target.id === actor.memberId) || (actor.email && target.email?.toLowerCase() === actor.email?.toLowerCase());
  if (isSelf) return false;
  if (actor.role === 'admin_board') return true;
  if (actor.role === 'dept_head') return target.departmentId === actor.departmentId && target.role !== 'admin_board';
  return false;
}

function scoreboardTableHtml(rows, { user, showDept = true, allowScoring = false }) {
  if (!rows.length) return emptyBox('No members on scoreboard', 'Active members will appear here once added.');
  return `<div class="table-wrap"><table class="table">
    <thead><tr>
      <th>RANK</th>
      <th>MEMBER</th>
      ${showDept ? '<th>DEPARTMENT</th>' : ''}
      <th>POINTS</th>
      <th>STRIKES</th>
      <th>APPROVED</th>
      <th>STANDING</th>
      ${allowScoring ? '<th>MANUAL ACTIONS</th>' : ''}
    </tr></thead>
    <tbody>${rows.map(r => {
      const rankCls = r.rank <= 3 ? `r${r.rank}` : '';
      const standingCls = r.standing === 'Watchlist' ? 'red' : (r.standing === 'Cautioned' ? 'orange' : (r.standing === 'Honours' ? 'gold' : 'green'));
      const canAct = allowScoring && canScoreMember(user, r);
      return `<tr>
        <td><span class="rank-badge ${rankCls}">#${r.rank}</span></td>
        <td><strong>${esc(r.name)}</strong><small>${esc(r.title)} · ${esc(ROLE_LABELS[r.role] || r.role)}</small></td>
        ${showDept ? `<td><span class="chip">${esc(r.departmentName)}</span></td>` : ''}
        <td><span class="delta-pos">${r.points} pts</span></td>
        <td>${r.strikes > 0 ? `<span class="chip red">${r.strikes} strike${r.strikes === 1 ? '' : 's'}</span>` : '<span class="chip green">0</span>'}</td>
        <td>${r.tasksApproved} / ${r.tasksAssigned}</td>
        <td><span class="chip ${standingCls}">${esc(r.standing)}</span></td>
        ${allowScoring ? `<td class="nowrap">${canAct
          ? `<button type="button" class="btn subtle gold" data-action="give-points" data-member="${esc(r.memberId)}">${icon('points-star', 'sm')} Points</button> <button type="button" class="btn subtle danger-outline" data-action="give-strike" data-member="${esc(r.memberId)}">${icon('strike-warning', 'sm')} Strike</button>`
          : '<span class="small muted">Own / protected</span>'}</td>` : ''}
      </tr>`;
    }).join('')}</tbody>
  </table></div>`;
}

function taskTableHtml(tasks, { showDept = true, showMember = true, user = null }) {
  if (!tasks.length) return emptyBox('No tasks match this view', 'Assigned department tasks will appear here.');
  return `<div class="table-wrap"><table class="table">
    <thead><tr>
      <th>TASK</th>
      ${showDept ? '<th>DEPARTMENT</th>' : ''}
      ${showMember ? '<th>RESPONSIBLE</th>' : ''}
      <th>DEADLINE</th>
      <th>STATUS</th>
      <th>EVIDENCE</th>
      <th class="nowrap">ACTIONS</th>
    </tr></thead>
    <tbody>${tasks.map(t => {
      const canManage = user && (user.role === 'admin_board' || (user.role === 'dept_head' && user.departmentId === t.departmentId));
      return `<tr>
        <td><strong>${esc(t.title)}</strong><small>${priorityChip(t.priority)}</small></td>
        ${showDept ? `<td><span class="chip">${esc(t.departmentName || '')}</span></td>` : ''}
        ${showMember ? `<td>${esc(t.assigneeName || '')}</td>` : ''}
        <td class="nowrap">${deadlineHtml(t.deadline, t.status)}</td>
        <td>${statusChip(t.status)}</td>
        <td class="small muted">${(t.evidenceLinks?.length || 0)} link(s) · ${(t.submissionFiles?.length || 0)} file(s)</td>
        <td class="nowrap">
          <button type="button" class="btn subtle" data-open-task="${esc(t.id)}">${icon('eye-view', 'sm')} Open</button>
          ${canManage ? ` <button type="button" class="btn subtle danger-outline" data-delete-task="${esc(t.id)}" title="Delete task" aria-label="Delete task">${icon('trash-remove', 'sm')}</button>` : ''}
        </td>
      </tr>`;
    }).join('')}</tbody>
  </table></div>`;
}

function scoreLedgerHtml(records, departments, { showMember = true } = {}) {
  const deptMap = new Map(departments.map(d => [d.id, d.name]));
  if (!records.length) return '<div class="panel-body"><p class="muted small">No manual points or strike entries recorded yet.</p></div>';
  return `<div class="table-wrap"><table class="table">
    <thead><tr><th>DATE</th>${showMember ? '<th>MEMBER</th><th>DEPARTMENT</th>' : ''}<th>TYPE</th><th>CHANGE</th><th>CATEGORY &amp; REASON</th><th>GIVEN BY</th></tr></thead>
    <tbody>${records.map(r => {
      const delta = Number(r.delta || 0);
      const isStrike = r.type === 'strike';
      const text = isStrike ? `${delta > 0 ? '+' : ''}${delta} strike` : `${delta > 0 ? '+' : ''}${delta} pts`;
      const cls = isStrike ? (delta > 0 ? 'delta-neg' : 'delta-pos') : (delta >= 0 ? 'delta-pos' : 'delta-neg');
      return `<tr>
        <td class="nowrap">${friendlyDate(r.date, { day: 'numeric', month: 'short', year: 'numeric' })}</td>
        ${showMember ? `<td><strong>${esc(r.memberName)}</strong></td><td>${esc(deptMap.get(r.departmentId) || '')}</td>` : ''}
        <td><span class="chip ${isStrike ? 'red' : 'gold'}">${isStrike ? `Strike (${esc(r.severity || 'minor')})` : 'Points'}</span></td>
        <td class="${cls}">${esc(text)}</td>
        <td><strong>${esc(r.category)}</strong><small>${esc(r.reason)}</small></td>
        <td class="small">${esc(r.recordedByName)}<small>${esc(ROLE_LABELS[r.recordedByRole] || '')}</small></td>
      </tr>`;
    }).join('')}</tbody>
  </table></div>`;
}

// =========================================================
// 1. ADMIN / BOARD DASHBOARD
// =========================================================
export function renderAdminDashboard({ user, data }) {
  const summaries = computeDepartmentSummaries({ members: data.members, departments: data.departments, tasks: data.tasks, scoreRecords: data.scoreRecords, weekKey: 'all' });
  const scoreboard = computeScoreboard({ members: data.members, departments: data.departments, tasks: data.tasks });
  const pending = data.tasks.filter(t => t.status === 'submitted');
  const overdue = data.tasks.filter(t => isTaskOverdue(t));
  const totalStrikes = data.members.reduce((n, m) => n + Number(m.strikes || 0), 0);

  return `<div class="page-heading">
    <div><h1>Secretariat &amp; Board Overview</h1><p>${esc(CLUB_NAME)} · Full visibility across all departments · ${roleBadge('admin_board')}</p></div>
    <div class="heading-actions">
      <button type="button" class="btn" data-action="new-dept">${icon('add-plus', 'sm')} New Department</button>
      <button type="button" class="btn primary" data-action="new-task">${icon('tasks-gavel', 'sm')} Assign Task</button>
      <button type="button" class="btn gold" data-action="give-points">${icon('points-star', 'sm')} Give Points</button>
      <button type="button" class="btn danger-outline" data-action="give-strike">${icon('strike-warning', 'sm')} Give Strike</button>
    </div>
  </div>`
  + `<section class="hero-banner">
    <div>
      <div class="eyebrow">ASIA PACIFIC UNIVERSITY MODEL UNITED NATIONS</div>
      <h2>Executive Secretariat &amp; Department Oversight</h2>
      <p>Create or remove departments, verify deliverables, manage the club-wide scoreboard, manually award points or strikes, and export clean CSV &amp; JSON databases.</p>
    </div>
    <img class="hero-emblem" src="./assets/logos/mun-hero-emblem.svg" alt="APU MUN Emblem">
  </section>`
  + `<div class="stats">
    ${statCard('Departments', data.departments.length, `${data.members.length} total club members`, 'departments')}
    ${statCard('Pending verification', pending.length, pending.length ? 'Click Verification Queue to review' : 'All submissions reviewed', 'verify-seal', pending.length ? 'warm' : 'positive')}
    ${statCard('Overdue tasks', overdue.length, overdue.length ? 'Check department progress' : 'All deadlines on track', 'tasks-gavel', overdue.length ? 'danger' : 'positive')}
    ${statCard('Active club strikes', totalStrikes, 'Manual points & strikes enforced', 'strike-warning', totalStrikes ? 'warm' : 'positive')}
  </div>`
  + panelBox('All Club Departments', 'Inspect every department, edit leadership, or safely remove departments.', `<div class="panel-body card-grid">${summaries.map(d => `<article class="dept-card ${esc(d.color)}">
    <div class="dept-card-head">
      <div><span class="chip">${esc(d.code)}</span><h3 style="margin-top:6px">${esc(d.name)}</h3><small class="muted">Head: ${esc(d.headName)}</small></div>
      <span class="chip ${d.totalTasks ? 'green' : 'gray'}">${d.totalTasks ? `${d.approved}/${d.totalTasks} approved` : 'No tasks yet'}</span>
    </div>
    <p class="small muted">${esc(d.description || 'No description provided.')}</p>
    <div class="dept-metrics">
      <div><b>${d.memberCount}</b><small>Members</small></div>
      <div><b>${d.totalPoints}</b><small>Dept Points</small></div>
      <div><b class="${d.totalStrikes ? 'delta-neg' : ''}">${d.totalStrikes}</b><small>Strikes</small></div>
    </div>
    <div class="card-actions">
      <button type="button" class="btn subtle" data-filter-dept-tasks="${esc(d.departmentId)}">${icon('tasks-gavel', 'sm')} Tasks (${d.totalTasks})</button>
      <button type="button" class="btn subtle" data-edit-dept="${esc(d.departmentId)}">Edit</button>
      <button type="button" class="btn subtle danger-outline" data-remove-dept="${esc(d.departmentId)}">${icon('trash-remove', 'sm')} Remove</button>
    </div>
  </article>`).join('')}</div>`, `<button type="button" class="text-btn" data-nav="departments">Manage departments ${icon('arrow-right', 'sm')}</button>`)
  + `<div class="two-col spaced">
    ${panelBox('Club Scoreboard (Top 6)', 'Full points & strikes standings across all departments.', scoreboardTableHtml(scoreboard.slice(0, 6), { user, showDept: true, allowScoring: true }), `<button type="button" class="text-btn" data-nav="scoreboard">Full scoreboard ${icon('arrow-right', 'sm')}</button>`)}
    ${panelBox('Quick Database Exports', 'Download full scoreboard or complete club database in CSV or JSON.', `<div class="panel-body stack">
      <div class="list-row">${pngBadge('btn-scoreboard', 'lg')}<div class="list-info"><strong>Full Club Scoreboard</strong><p>Ranked points, strikes, and approved tasks across all departments.</p></div><button type="button" class="btn subtle" data-export="scoreboard-csv">CSV</button><button type="button" class="btn subtle primary" data-export="scoreboard-json">JSON</button></div>
      <div class="list-row">${pngBadge('btn-export', 'lg')}<div class="list-info"><strong>Complete Club Database</strong><p>Departments, members, tasks, evidence links, score ledger, and weekly summaries.</p></div><button type="button" class="btn subtle" data-export="tasks-csv">Tasks CSV</button><button type="button" class="btn subtle primary" data-export="database-json">Full JSON</button></div>
    </div>`, `<button type="button" class="text-btn" data-nav="exports">All exports ${icon('arrow-right', 'sm')}</button>`)}
  </div>`;
}

// =========================================================
// 2. DEPARTMENT HEAD DASHBOARD (STRICTLY OWN DEPARTMENT ONLY)
// =========================================================
export function renderDeptHeadDashboard({ user, data }) {
  const dept = data.departments[0];
  const scoreboard = computeScoreboard({ members: data.members, departments: data.departments, tasks: data.tasks });
  const pending = data.tasks.filter(t => t.status === 'submitted');
  const overdue = data.tasks.filter(t => isTaskOverdue(t));
  const approved = data.tasks.filter(t => t.status === 'approved').length;

  return `<div class="page-heading">
    <div><h1>${esc(dept?.name || 'Department')} Dashboard</h1><p>Scoped strictly to ${esc(dept?.name || 'your department')} · Other departments are isolated · ${roleBadge('dept_head')}</p></div>
    <div class="heading-actions">
      <button type="button" class="btn primary" data-action="new-task">${icon('add-plus', 'sm')} Assign Dept Task</button>
      <button type="button" class="btn gold" data-action="give-points">${icon('points-star', 'sm')} Give Points</button>
      <button type="button" class="btn danger-outline" data-action="give-strike">${icon('strike-warning', 'sm')} Give Strike</button>
    </div>
  </div>`
  + `<section class="hero-banner">
    <div>
      <div class="eyebrow">${esc(dept?.code || 'DEPT')} DEPARTMENT · ASIA PACIFIC UNIVERSITY MUN</div>
      <h2>${esc(dept?.name || 'Department')} Operations</h2>
      <p>Assign tasks to your members, verify their submitted evidence, and manually award points for completion or issue strikes when deadlines are missed.</p>
    </div>
    <img class="hero-emblem" src="./assets/logos/mun-hero-emblem.svg" alt="APU MUN Emblem">
  </section>`
  + `<div class="stats">
    ${statCard('Awaiting verification', pending.length, 'Submissions from your department', 'verify-seal', pending.length ? 'warm' : 'positive')}
    ${statCard('Department members', data.members.length, `Only ${dept?.name || 'your dept'} visible`, 'members-delegates')}
    ${statCard('Approved tasks', approved, 'Points awarded manually', 'approve-check', 'positive')}
    ${statCard('Overdue tasks', overdue.length, overdue.length ? 'Review & decide manually' : 'No overdue tasks', 'strike-warning', overdue.length ? 'danger' : 'positive')}
  </div>`
  + `<div class="two-col">
    ${panelBox(`${dept?.name || 'Department'} Scoreboard`, 'Points & strikes for your department members (manual scoring only).', scoreboardTableHtml(scoreboard, { user, showDept: false, allowScoring: true }), `<button type="button" class="text-btn" data-nav="scoreboard">Full view ${icon('arrow-right', 'sm')}</button>`)}
    ${panelBox('Verification Queue', 'Inspect evidence links/files and approve or reject.', `<div class="panel-body">${pending.slice(0, 5).map(t => `<div class="list-row"><div class="list-info"><strong>${esc(t.title)}</strong><p>${esc(t.assigneeName)} · ${(t.evidenceLinks?.length || 0)} link(s), ${(t.submissionFiles?.length || 0)} file(s)</p></div><button type="button" class="btn primary subtle" data-open-task="${esc(t.id)}">Verify ${icon('arrow-right', 'sm')}</button></div>`).join('') || emptyBox('Queue clear', 'No submitted tasks waiting for verification.')}</div>`, `<button type="button" class="text-btn" data-nav="verify">Open queue ${icon('arrow-right', 'sm')}</button>`)}
  </div>`;
}

// =========================================================
// 3. NORMAL MEMBER DASHBOARD (STRICTLY OWN TASKS & SCORES)
// =========================================================
export function renderMemberDashboard({ user, data }) {
  const me = data.members[0];
  const dept = data.departments[0];
  const myTasks = [...data.tasks].sort((a, b) => a.deadline.localeCompare(b.deadline));
  const active = myTasks.filter(t => ['not_started', 'in_progress', 'rejected'].includes(t.status));
  const submitted = myTasks.filter(t => t.status === 'submitted');
  const approved = myTasks.filter(t => t.status === 'approved');
  const currentWeek = isoWeekKey(today());
  const weekly = me ? computeWeeklyContributions({ members: [me], departments: data.departments, tasks: myTasks, scoreRecords: data.scoreRecords, weekKey: currentWeek })[0] : null;

  return `<div class="page-heading">
    <div><h1>Welcome, ${esc((me?.name || user.name).split(' ')[0])}</h1><p>${esc(me?.title || 'Club Member')} · ${esc(dept?.name || 'Department')} · ${roleBadge('member')}</p></div>
    <div class="heading-actions"><button type="button" class="btn primary" data-nav="tasks">${icon('tasks-gavel', 'sm')} Open My Tasks</button></div>
  </div>`
  + `<section class="hero-banner">
    <div>
      <div class="eyebrow">${esc(dept?.name || 'APU MUN CLUB')}</div>
      <h2>Your Assigned Deliverables</h2>
      <p>Update task statuses from Not Started to In Progress, attach links or files as evidence, and submit your work for Department Head verification.</p>
    </div>
    <img class="hero-emblem" src="./assets/logos/mun-hero-emblem.svg" alt="APU MUN Emblem">
  </section>`
  + `<div class="stats">
    ${statCard('Active & rework tasks', active.length, active.some(t => t.status === 'rejected') ? 'Includes rejected task' : 'Ready to work on', 'tasks-gavel')}
    ${statCard('Awaiting verification', submitted.length, 'Submitted to Dept Head', 'verify-seal', 'warm')}
    ${statCard('Approved tasks', approved.length, `${weekly?.tasksApproved || 0} approved this week`, 'approve-check', 'positive')}
    ${statCard('My points & strikes', `${Number(me?.points || 0)} pts`, `${Number(me?.strikes || 0)} active strike(s) · Read-only`, 'points-star', Number(me?.strikes || 0) > 0 ? 'danger' : 'positive')}
  </div>`
  + `<div class="two-col">
    ${panelBox('Tasks Assigned to You', 'Click Update to change status or attach evidence links and files.', `<div class="panel-body">${active.slice(0, 6).map(t => `<div class="list-row"><div class="list-info"><strong>${esc(t.title)}</strong><p>${statusChip(t.status)} · Due ${deadlineHtml(t.deadline, t.status)}</p></div><button type="button" class="btn subtle primary" data-open-task="${esc(t.id)}">${t.status === 'rejected' ? 'Revise' : 'Update'} ${icon('arrow-right', 'sm')}</button></div>`).join('') || emptyBox('All caught up', 'You have no pending tasks right now.')}</div>`, `<button type="button" class="text-btn" data-nav="tasks">All my tasks ${icon('arrow-right', 'sm')}</button>`)}
    ${panelBox('My Points & Strike History', 'Read-only record awarded manually by your Department Head or Admin / Board.', scoreLedgerHtml([...data.scoreRecords].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 5), data.departments, { showMember: false }), `<button type="button" class="text-btn" data-nav="my-scores">Full history ${icon('arrow-right', 'sm')}</button>`)}
  </div>`;
}

// =========================================================
// DEDICATED SUB-PAGES
// =========================================================
export function renderScoreboardPage({ user, data, state }) {
  const isBoard = user.role === 'admin_board';
  const deptFilter = isBoard ? (state.dept || 'all') : (data.departments[0]?.id || 'all');
  const filteredMembers = deptFilter === 'all' ? data.members : data.members.filter(m => m.departmentId === deptFilter);
  const rows = computeScoreboard({ members: filteredMembers, departments: data.departments, tasks: data.tasks });
  const recentLogs = [...data.scoreRecords]
    .filter(r => deptFilter === 'all' || r.departmentId === deptFilter)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  return `<div class="page-heading">
    <div><h1>${isBoard ? 'Full Club Scoreboard' : `${esc(data.departments[0]?.name || 'Department')} Scoreboard`}</h1><p>Ranked points and strikes · All points and strikes are awarded manually (no automatic scoring).</p></div>
    <div class="heading-actions">
      <button type="button" class="btn gold" data-action="give-points">${pngBadge('btn-points')} Give Points</button>
      <button type="button" class="btn danger-outline" data-action="give-strike">${pngBadge('btn-strike')} Give Strike</button>
      <button type="button" class="btn" data-export="scoreboard-csv">${icon('export-download', 'sm')} CSV</button>
      <button type="button" class="btn primary" data-export="scoreboard-json">${icon('export-download', 'sm')} JSON</button>
    </div>
  </div>`
  + (isBoard ? `<div class="filter-row"><select id="dept-filter" aria-label="Filter scoreboard by department"><option value="all">All departments</option>${data.departments.map(d => `<option value="${esc(d.id)}" ${deptFilter === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></div>` : '')
  + panelBox('Rankings', `${rows.length} active member(s)`, scoreboardTableHtml(rows, { user, showDept: isBoard, allowScoring: true }))
  + `<div class="spaced">${panelBox('Manual Points & Strikes Audit Log', `${recentLogs.length} entry/entries`, scoreLedgerHtml(recentLogs, data.departments))}</div>`;
}

export function renderDepartmentsPage({ data }) {
  const summaries = computeDepartmentSummaries({ members: data.members, departments: data.departments, tasks: data.tasks, scoreRecords: data.scoreRecords, weekKey: 'all' });
  return `<div class="page-heading">
    <div><h1>Club Departments</h1><p>Admin / Board members can create new departments, edit leadership, or remove departments safely.</p></div>
    <div class="heading-actions">
      <button type="button" class="btn" data-export="departments-json">${icon('export-download', 'sm')} Export JSON</button>
      <button type="button" class="btn primary" data-action="new-dept">${icon('add-plus', 'sm')} Create Department</button>
    </div>
  </div>`
  + `<div class="card-grid">${summaries.map(d => `<article class="dept-card ${esc(d.color)}">
    <div class="dept-card-head">
      <div><span class="chip">${esc(d.code)}</span><h3 style="margin-top:6px">${esc(d.name)}</h3><small class="muted">Head: ${esc(d.headName)}</small></div>
      <span class="chip ${d.totalTasks ? 'green' : 'gray'}">${d.approved}/${d.totalTasks} approved</span>
    </div>
    <p class="small muted">${esc(d.description || 'No description added.')}</p>
    <div class="dept-metrics">
      <div><b>${d.memberCount}</b><small>Members</small></div>
      <div><b>${d.totalPoints}</b><small>Total Points</small></div>
      <div><b class="${d.totalStrikes ? 'delta-neg' : ''}">${d.totalStrikes}</b><small>Active Strikes</small></div>
    </div>
    <div class="card-actions">
      <button type="button" class="btn subtle" data-filter-dept-tasks="${esc(d.departmentId)}">${icon('tasks-gavel', 'sm')} View Tasks</button>
      <button type="button" class="btn subtle" data-edit-dept="${esc(d.departmentId)}">Edit</button>
      <button type="button" class="btn subtle danger-outline" data-remove-dept="${esc(d.departmentId)}">${icon('trash-remove', 'sm')} Remove Department</button>
    </div>
  </article>`).join('')}</div>`;
}

export function renderTasksPage({ user, data, state }) {
  const canCreate = ['admin_board', 'dept_head'].includes(user.role);
  const statusFilter = state.status || 'all';
  const deptFilter = user.role === 'admin_board' ? (state.dept || 'all') : 'all';
  const q = String(state.search || '').trim().toLowerCase();

  const tasks = data.tasks.filter(t => {
    if (statusFilter !== 'all' && t.status !== statusFilter) return false;
    if (deptFilter !== 'all' && t.departmentId !== deptFilter) return false;
    if (q && !`${t.title} ${t.description} ${t.assigneeName} ${t.departmentName}`.toLowerCase().includes(q)) return false;
    return true;
  }).sort((a, b) => a.deadline.localeCompare(b.deadline));

  const tabs = ['all', ...TASK_STATUSES].map(st => {
    const count = data.tasks.filter(t => (deptFilter === 'all' || t.departmentId === deptFilter) && (st === 'all' || t.status === st)).length;
    return `<button type="button" data-status-tab="${st}" class="${statusFilter === st ? 'active' : ''}">${st === 'all' ? 'All tasks' : esc(TASK_STATUS_LABELS[st])}<span>${count}</span></button>`;
  }).join('');

  return `<div class="page-heading">
    <div><h1>${user.role === 'member' ? 'My Assigned Tasks' : (user.role === 'dept_head' ? `${esc(data.departments[0]?.name || 'Department')} Tasks` : 'All Club Tasks')}</h1><p>Track task descriptions, deadlines, statuses, and submitted link/file evidence.</p></div>
    <div class="heading-actions">
      ${canCreate ? `<button type="button" class="btn primary" data-action="new-task">${icon('add-plus', 'sm')} Assign Task</button>` : ''}
      ${user.role !== 'member' ? `<button type="button" class="btn" data-export="tasks-csv">${icon('export-download', 'sm')} CSV</button><button type="button" class="btn" data-export="tasks-json">${icon('export-download', 'sm')} JSON</button>` : ''}
    </div>
  </div>`
  + `<div class="section-tabs">${tabs}</div>`
  + `<div class="filter-row">
    <input type="search" id="task-search" placeholder="Filter by title, description, or member…" value="${esc(state.search || '')}">
    ${user.role === 'admin_board' ? `<select id="dept-filter" aria-label="Filter tasks by department"><option value="all">All departments</option>${data.departments.map(d => `<option value="${esc(d.id)}" ${deptFilter === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select>` : ''}
    ${(statusFilter !== 'all' || deptFilter !== 'all' || q) ? `<button type="button" class="btn subtle" data-action="clear-filters">Clear filters</button>` : ''}
  </div>`
  + panelBox('Tasks', `${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}`, taskTableHtml(tasks, { showDept: user.role === 'admin_board', showMember: user.role !== 'member', user }));
}

export function renderVerificationPage({ user, data }) {
  const pending = data.tasks.filter(t => t.status === 'submitted').sort((a, b) => a.deadline.localeCompare(b.deadline));
  const recent = data.tasks.filter(t => ['approved', 'rejected'].includes(t.status)).sort((a, b) => (b.verifiedAt || '').localeCompare(a.verifiedAt || '')).slice(0, 8);

  return `<div class="page-heading">
    <div><h1>Submission Verification Queue</h1><p>Review evidence links and files, then approve or reject. Award points or strikes manually afterward if appropriate.</p></div>
  </div>`
  + (pending.length ? `<div class="card-grid">${pending.map(t => {
    const isSelf = (user.memberId && t.assigneeId === user.memberId) || (user.email && t.assigneeEmail === user.email);
    return `<article class="dept-card">
      <div class="dept-card-head"><span class="chip">${esc(t.departmentName)}</span>${statusChip(t.status)}</div>
      <h3>${esc(t.title)}</h3>
      <p class="small">Submitted by <b>${esc(t.assigneeName)}</b> · Due ${deadlineHtml(t.deadline, t.status)}</p>
      <p class="small muted">${esc(t.submissionNotes || 'No summary attached.')}</p>
      <div class="small"><b>Evidence:</b> ${(t.evidenceLinks?.length || 0)} link(s) · ${(t.submissionFiles?.length || 0)} file(s)</div>
      <div class="card-actions">
        <button type="button" class="btn subtle" data-open-task="${esc(t.id)}">Inspect</button>
        ${isSelf ? '<span class="small muted">Admin / Board verifies Dept Head tasks</span>' : `<button type="button" class="btn subtle primary" data-open-task="${esc(t.id)}">${icon('verify-seal', 'sm')} Verify</button>`}
      </div>
    </article>`;
  }).join('')}</div>` : emptyBox('Verification queue is clear', 'Submitted tasks awaiting review will appear here.'))
  + `<div class="spaced">${panelBox('Recently Verified', 'Latest approved and rejected submissions.', taskTableHtml(recent, { showDept: user.role === 'admin_board', showMember: true, user }))}</div>`;
}

export function renderWeeklyPage({ user, data, state }) {
  const availableWeeks = listAvailableWeeks(data.tasks, data.scoreRecords);
  const currentWeek = state.week || availableWeeks[0] || isoWeekKey(today());
  const deptFilter = user.role === 'admin_board' ? (state.dept || 'all') : 'all';
  const filteredMembers = deptFilter === 'all' ? data.members : data.members.filter(m => m.departmentId === deptFilter);
  const rows = computeWeeklyContributions({ members: filteredMembers, departments: data.departments, tasks: data.tasks, scoreRecords: data.scoreRecords, weekKey: currentWeek });
  const bounds = currentWeek === 'all' ? { label: 'All recorded weeks' } : weekBounds(currentWeek);

  return `<div class="page-heading">
    <div><h1>Weekly Contribution Records</h1><p>${esc(currentWeek === 'all' ? 'Cumulative' : `${currentWeek} (${bounds.label})`)} · Observational summary of tasks &amp; manual points/strikes.</p></div>
    <div class="heading-actions">${user.role !== 'member' ? `<button type="button" class="btn" data-export="weekly-csv">${icon('export-download', 'sm')} CSV</button><button type="button" class="btn primary" data-export="weekly-json">${icon('export-download', 'sm')} JSON</button>` : ''}</div>
  </div>`
  + `<div class="filter-row">${weekSelectorHtml(availableWeeks, currentWeek)}${user.role === 'admin_board' ? `<select id="dept-filter" aria-label="Filter weekly records by department"><option value="all">All departments</option>${data.departments.map(d => `<option value="${esc(d.id)}" ${deptFilter === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select>` : ''}</div>`
  + panelBox('Weekly Breakdown', `${rows.length} member(s)`, `<div class="table-wrap"><table class="table">
    <thead><tr><th>MEMBER</th>${user.role === 'admin_board' ? '<th>DEPARTMENT</th>' : ''}<th>ASSIGNED</th><th>SUBMITTED</th><th>APPROVED</th><th>ON-TIME</th><th>REJECTED</th><th>OVERDUE</th><th>WEEK PTS</th><th>STRIKES</th><th>STATUS</th></tr></thead>
    <tbody>${rows.map(r => `<tr>
      <td><strong>${esc(r.memberName)}</strong><small>${esc(ROLE_LABELS[r.role] || r.role)}</small></td>
      ${user.role === 'admin_board' ? `<td>${esc(r.departmentName)}</td>` : ''}
      <td>${r.tasksAssigned}</td>
      <td>${r.tasksSubmitted}</td>
      <td><b>${r.tasksApproved}</b></td>
      <td>${r.onTimeApproved}</td>
      <td>${r.tasksRejected}</td>
      <td>${r.tasksOverdue ? `<span class="delta-neg">${r.tasksOverdue}</span>` : '0'}</td>
      <td class="${r.pointsWeek >= 0 ? 'delta-pos' : 'delta-neg'}">${r.pointsWeek >= 0 ? '+' : ''}${r.pointsWeek}</td>
      <td>${r.strikesWeek ? `+${r.strikesWeek}` : '0'} (${r.totalStrikes} total)</td>
      <td><span class="chip ${r.contributionStatus === 'Needs Attention' ? 'red' : (r.contributionStatus === 'Strong' ? 'green' : '')}">${esc(r.contributionStatus)}</span></td>
    </tr>`).join('')}</tbody>
  </table></div>`);
}

export function renderMyScoresPage({ data }) {
  const me = data.members[0];
  const records = [...data.scoreRecords].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  return `<div class="page-heading">
    <div><h1>My Points &amp; Strike Record</h1><p>Read-only audit log · Members cannot alter their own points or strikes.</p></div>
  </div>`
  + `<div class="stats">
    ${statCard('Total Points', `${Number(me?.points || 0)} pts`, 'Awarded manually by Board / Dept Head', 'points-star', 'positive')}
    ${statCard('Active Strikes', Number(me?.strikes || 0), Number(me?.strikes || 0) ? 'Speak with your Dept Head to resolve' : 'Clean diplomatic record', 'strike-warning', Number(me?.strikes || 0) ? 'danger' : 'positive')}
    ${statCard('Log Entries', records.length, 'Immutable history', 'evidence-file')}
    ${statCard('Department', data.departments[0]?.name || '—', me?.title || 'Member', 'departments')}
  </div>`
  + panelBox('Score & Strike Audit History', `${records.length} entry/entries`, scoreLedgerHtml(records, data.departments, { showMember: false }));
}

export function renderMembersPage({ user, data }) {
  const deptMap = new Map(data.departments.map(d => [d.id, d.name]));
  return `<div class="page-heading">
    <div><h1>Club Members &amp; Accounts</h1><p>Manage identifiable member logins, department assignments, and club roles.</p></div>
    <div class="heading-actions"><button type="button" class="btn primary" data-action="new-member">${icon('add-plus', 'sm')} Add Member Account</button></div>
  </div>`
  + panelBox('APU MUN Roster', `${data.members.length} account(s)`, `<div class="table-wrap"><table class="table">
    <thead><tr><th>MEMBER</th><th>UNIQUE ID &amp; LOGIN</th><th>ROLE</th><th>DEPARTMENT</th><th>POINTS / STRIKES</th><th>STATUS</th><th>ACTIONS</th></tr></thead>
    <tbody>${data.members.map(m => {
      const canScore = canScoreMember(user, m);
      return `<tr>
        <td><strong>${esc(m.name)}</strong><small>${esc(m.title || '')}</small></td>
        <td class="small"><strong>${esc(shownId(m.email))}</strong><small>${esc(m.id)}</small></td>
        <td>${roleBadge(m.role)}</td>
        <td><span class="chip">${esc(deptMap.get(m.departmentId) || '—')}</span></td>
        <td><span class="delta-pos">${Number(m.points || 0)} pts</span> · ${Number(m.strikes || 0)} strike(s)</td>
        <td><span class="chip ${m.active === false ? 'gray' : 'green'}">${m.active === false ? 'Inactive' : 'Active'}</span></td>
        <td class="nowrap">
          <button type="button" class="btn subtle" data-edit-member="${esc(m.id)}">Edit</button>
          <button type="button" class="btn subtle" data-reset-password="${esc(m.id)}">Password</button>
          ${canScore ? ` <button type="button" class="btn subtle gold" data-action="give-points" data-member="${esc(m.id)}">Points</button>` : ''}
        </td>
      </tr>`;
    }).join('')}</tbody>
  </table></div>`);
}

export function renderExportsPage({ user, data, state }) {
  const isBoard = user.role === 'admin_board';
  const scopeText = isBoard ? 'All Departments (Full Club Database)' : `${data.departments[0]?.name || 'Department'} Only`;
  const availableWeeks = listAvailableWeeks(data.tasks, data.scoreRecords);
  const currentWeek = state.week || availableWeeks[0] || isoWeekKey(today());

  return `<div class="page-heading">
    <div><h1>Export Scoreboards &amp; Databases</h1><p>Scope: <b>${esc(scopeText)}</b> · Export clean CSV spreadsheets, structured JSON databases, or multi-sheet Excel workbooks.</p></div>
  </div>`
  + `<div class="filter-row">${weekSelectorHtml(availableWeeks, currentWeek)}</div>`
  + `<div class="card-grid">
    <article class="dept-card gold">
      <div class="inline-actions">${pngBadge('btn-scoreboard', 'lg')}<h3>Scoreboard Export</h3></div>
      <p class="small muted">Ranked members with points, strikes, approved task counts, and standing.</p>
      <div class="card-actions">
        <button type="button" class="btn primary" data-export="scoreboard-csv">${icon('export-download', 'sm')} Scoreboard CSV</button>
        <button type="button" class="btn" data-export="scoreboard-json">${icon('export-download', 'sm')} Scoreboard JSON</button>
      </div>
    </article>
    <article class="dept-card navy">
      <div class="inline-actions">${pngBadge('btn-export', 'lg')}<h3>Complete Database Backup</h3></div>
      <p class="small muted">All visible departments, members, tasks, evidence links, score ledger, and weekly records.</p>
      <div class="card-actions">
        <button type="button" class="btn primary" data-export="database-json">${icon('export-download', 'sm')} Full Database JSON</button>
        <button type="button" class="btn" data-export="workbook-xlsx">${icon('export-download', 'sm')} Excel (.xlsx)</button>
      </div>
    </article>
    <article class="dept-card">
      <div class="inline-actions">${icon('tasks-gavel', 'lg')}<h3>Tasks &amp; Verification Log</h3></div>
      <p class="small muted">${data.tasks.length} task(s) with descriptions, deadlines, statuses, links, files, and verifier feedback.</p>
      <div class="card-actions">
        <button type="button" class="btn" data-export="tasks-csv">Tasks CSV</button>
        <button type="button" class="btn" data-export="tasks-json">Tasks JSON</button>
      </div>
    </article>
    <article class="dept-card teal">
      <div class="inline-actions">${icon('weekly-calendar', 'lg')}<h3>Weekly &amp; Score Ledger</h3></div>
      <p class="small muted">Weekly contribution breakdown (${esc(currentWeek)}) and ${data.scoreRecords.length} manual score/strike record(s).</p>
      <div class="card-actions">
        <button type="button" class="btn" data-export="weekly-csv">Weekly CSV</button>
        <button type="button" class="btn" data-export="weekly-json">Weekly JSON</button>
        <button type="button" class="btn" data-export="ledger-csv">Ledger CSV</button>
        <button type="button" class="btn" data-export="ledger-json">Ledger JSON</button>
      </div>
    </article>
  </div>`;
}

// =========================================================
// MODALS
// =========================================================
export function renderTaskModal({ task, user, data }) {
  const isAssignee = (user.memberId && task.assigneeId === user.memberId) || (user.email && task.assigneeEmail?.toLowerCase() === user.email?.toLowerCase());
  const canEdit = user.role === 'admin_board' || (user.role === 'dept_head' && user.departmentId === task.departmentId);
  const canVerify = canEdit && !isAssignee && task.status === 'submitted';
  const targetMember = data.members.find(m => m.id === task.assigneeId);
  const canScore = canScoreMember(user, targetMember);
  const canSubmit = isAssignee && ['not_started', 'in_progress', 'rejected'].includes(task.status);

  const linksHtml = (task.evidenceLinks || []).map(l => {
    const href = safeURL(l.url);
    return href ? `<a class="file-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${icon('evidence-link', 'sm')} ${esc(l.label || href)}</a>` : '';
  }).join('');

  const filesHtml = (task.submissionFiles || []).map((f, idx) =>
    `<button class="file-link" type="button" data-download-file="${esc(task.id)}" data-index="${idx}">${icon('evidence-file', 'sm')} ${esc(f.name)}</button>`
  ).join('');

  const existingLinkRows = (task.evidenceLinks?.length ? task.evidenceLinks : [{ label: '', url: '' }]).map(l => `
    <div class="evidence-row">
      <input type="text" name="linkLabel" placeholder="Label (e.g. Budget Sheet)" value="${esc(l.label || '')}" maxlength="120">
      <input type="text" inputmode="url" name="linkUrl" placeholder="https://docs.google.com/…" value="${esc(l.url || '')}" maxlength="2000">
      <button type="button" class="btn subtle" data-action="remove-evidence-row">Clear</button>
    </div>`).join('');

  const existingFilesKeepHtml = (task.submissionFiles?.length && canSubmit)
    ? `<div class="field"><span>Previously attached files (uncheck to remove on resubmit)</span><div class="existing-files">${task.submissionFiles.map((f, idx) => {
        const key = f.blobKey || f.path || f.id || String(idx);
        return `<label class="existing-file-pill"><input type="checkbox" name="keepFileKey" value="${esc(key)}" checked> ${esc(f.name)}</label>`;
      }).join('')}</div></div>`
    : '';

  let html = `<div class="inline-actions">${statusChip(task.status)}${priorityChip(task.priority)}<span class="chip">${esc(task.departmentName)}</span><span class="chip gray">Due ${deadlineHtml(task.deadline, task.status)}</span></div>
    <p class="small spaced">Responsible member: <b>${esc(task.assigneeName)}</b> (${esc(shownId(task.assigneeEmail))})</p>
    ${(canEdit || canScore) ? `<div class="inline-actions spaced">
      ${canEdit ? `<button class="btn subtle" type="button" data-edit-task="${esc(task.id)}" data-return-task="${esc(task.id)}">Edit task</button>` : ''}
      ${canEdit ? `<button class="btn subtle danger-outline" type="button" data-delete-task="${esc(task.id)}" data-return-task="${esc(task.id)}">${icon('trash-remove', 'sm')} Delete task</button>` : ''}
      ${canScore ? `<button class="btn subtle gold" type="button" data-action="give-points" data-member="${esc(task.assigneeId)}" data-task-ref="${esc(task.id)}" data-return-task="${esc(task.id)}">${icon('points-star', 'sm')} Give Points</button><button class="btn subtle danger-outline" type="button" data-action="give-strike" data-member="${esc(task.assigneeId)}" data-task-ref="${esc(task.id)}" data-return-task="${esc(task.id)}">${icon('strike-warning', 'sm')} Give Strike</button>` : ''}
    </div>` : ''}
    <h3>Task Description</h3>
    <div class="instructions">${esc(task.description)}</div>`;

  if (task.status === 'rejected' && task.verificationComment) {
    html += `<div class="callout error-box"><strong>Returned by ${esc(task.verifiedByName || 'Reviewer')}:</strong> ${esc(task.verificationComment)}</div>`;
  }
  if (task.status === 'approved') {
    html += `<div class="callout"><strong>Verified &amp; Approved by ${esc(task.verifiedByName || 'Reviewer')}</strong>${task.verificationComment ? `: ${esc(task.verificationComment)}` : '.'} <br><small class="muted">Points are manual-only — use "Give Points" above if awarding completion points.</small></div>`;
  }

  if (linksHtml || filesHtml || task.submissionNotes) {
    html += `<h3>Submitted Evidence</h3>
      ${task.submissionNotes ? `<div class="submission">${esc(task.submissionNotes)}</div>` : ''}
      ${linksHtml ? `<div class="spaced">${linksHtml}</div>` : ''}
      ${filesHtml ? `<div class="spaced">${filesHtml}</div>` : ''}
      ${task.submittedAt ? `<p class="small muted spaced">Submitted by ${esc(task.submittedByName || task.assigneeName)} on ${esc(new Date(task.submittedAt).toLocaleString())}</p>` : ''}`;
  }

  if (isAssignee && ['not_started', 'rejected'].includes(task.status)) {
    html += `<div class="spaced"><button class="btn" type="button" data-start-task="${esc(task.id)}">${task.status === 'rejected' ? 'Move back to In Progress' : 'Mark as In Progress'}</button></div>`;
  }

  if (canSubmit) {
    html += `<form data-form="submit-task" data-id="${esc(task.id)}" class="spaced" novalidate>
      <h3>${task.status === 'rejected' ? 'Resubmit Evidence' : 'Submit Evidence for Verification'}</h3>
      <label class="field">Submission notes<textarea name="submissionNotes" maxlength="10000" placeholder="Summarize what you completed for your Department Head.">${esc(task.submissionNotes || '')}</textarea></label>
      <div class="field">
        <div class="field-head"><span>Evidence links (Google Docs, Sheets, Canva, Drive, etc.)</span><button type="button" class="text-btn" data-action="add-evidence-row">${icon('add-plus', 'sm')} Add link row</button></div>
        <div class="evidence-list" id="evidence-rows">${existingLinkRows}</div>
      </div>
      ${existingFilesKeepHtml}
      <label class="field">Attach evidence files (PDF, images, DOCX, XLSX, CSV, PPTX · max 10 MB)<input name="files" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.docx,.xlsx,.csv,.pptx"></label>
      <p class="form-error" role="alert"></p>
      <div class="modal-footer"><button class="btn" type="button" data-action="close">Close</button><button class="btn primary" type="submit">${icon('approve-check', 'sm')} Submit for Verification</button></div>
    </form>`;
  }

  if (canVerify) {
    html += `<form data-form="verify-task" data-id="${esc(task.id)}" class="spaced" novalidate>
      <h3>Department-Head Verification</h3>
      <p class="small muted">Approving or rejecting updates task status only. Award points or strikes manually afterward.</p>
      <label class="field spaced">Verification feedback (required when rejecting)<textarea name="comment" maxlength="5000" placeholder="Provide approval notes or clear revision instructions…"></textarea></label>
      <p class="form-error" role="alert"></p>
      <div class="modal-footer">
        <button class="btn spacer" type="button" data-action="close">Close</button>
        <button class="btn danger-outline" type="submit" name="decision" value="rejected">${icon('reject-cross', 'sm')} Reject</button>
        <button class="btn primary" type="submit" name="decision" value="approved">${icon('approve-check', 'sm')} Approve Submission</button>
      </div>
    </form>`;
  } else if (task.status === 'submitted' && isAssignee) {
    html += `<p class="small muted spaced">Awaiting verification (self-verification is restricted).</p>`;
  }

  if (task.history?.length) {
    html += `<h3>Activity Trail</h3><div class="audit-list">${[...task.history].reverse().map(h => `<div class="audit-item"><small>${esc(new Date(h.at).toLocaleString())} · ${esc(h.actorName)} (${esc(ROLE_LABELS[h.actorRole] || h.actorRole)})</small><span><b>${esc(TASK_STATUS_LABELS[h.status] || h.action)}</b> — ${esc(h.note || '')}</span></div>`).join('')}</div>`;
  }

  if (!canSubmit && !canVerify) {
    html += `<div class="modal-footer"><button class="btn" type="button" data-action="close">Close</button></div>`;
  }
  return html;
}

export function renderCreateTaskModal({ data, preferredDeptId = '' }) {
  const depts = data.departments;
  const defaultDeptId = (preferredDeptId && depts.some(d => d.id === preferredDeptId))
    ? preferredDeptId
    : (depts[0]?.id || '');
  const membersForDept = data.members.filter(m => m.departmentId === defaultDeptId && m.active !== false);
  return `<form data-form="create-task" novalidate>
    <label class="field">Department<select name="departmentId" id="task-dept-select" required>${depts.map(d => `<option value="${esc(d.id)}" ${d.id === defaultDeptId ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label>
    <label class="field">Task title<input name="title" type="text" required maxlength="160" placeholder="e.g. Finalize UNSC background study guide"></label>
    <label class="field">Task description<textarea name="description" required maxlength="10000" placeholder="Specify expected deliverables, formatting, and evidence needed."></textarea></label>
    <div class="form-grid">
      <label class="field">Deadline<input name="deadline" type="date" required value="${offsetDate(3)}"></label>
      <label class="field">Priority<select name="priority">${PRIORITIES.map(p => `<option value="${p}" ${p === 'medium' ? 'selected' : ''}>${p[0].toUpperCase() + p.slice(1)}</option>`).join('')}</select></label>
    </div>
    <div class="field">
      <div class="field-head">
        <span>Responsible members (up to 8)</span>
        <span class="inline-actions">
          <button type="button" class="text-btn" data-action="select-all-assignees">Select all</button>
          <button type="button" class="text-btn" data-action="clear-assignees">Clear</button>
        </span>
      </div>
      <div class="checklist" id="task-assignees-box">${membersForDept.map(m => `<label><input type="checkbox" name="assignees" value="${esc(m.id)}"> ${esc(m.name)} (${esc(ROLE_LABELS[m.role])})</label>`).join('') || '<span class="small muted">No active members in this department.</span>'}</div>
    </div>
    <p class="form-error" role="alert"></p>
    <div class="modal-footer"><button class="btn" type="button" data-action="close">Cancel</button><button class="btn primary" type="submit">Assign Task</button></div>
  </form>`;
}

export function renderEditTaskModal({ task, returnTaskId = '' }) {
  return `<form data-form="edit-task" data-id="${esc(task.id)}" data-return-task="${esc(returnTaskId)}" novalidate>
    <label class="field">Task title<input name="title" type="text" required maxlength="160" value="${esc(task.title)}"></label>
    <label class="field">Task description<textarea name="description" required maxlength="10000">${esc(task.description)}</textarea></label>
    <div class="form-grid">
      <label class="field">Deadline<input name="deadline" type="date" required value="${esc(task.deadline)}"></label>
      <label class="field">Priority<select name="priority">${PRIORITIES.map(p => `<option value="${p}" ${task.priority === p ? 'selected' : ''}>${p[0].toUpperCase() + p.slice(1)}</option>`).join('')}</select></label>
    </div>
    <p class="form-error" role="alert"></p>
    <div class="modal-footer">
      ${returnTaskId ? `<button class="btn spacer" type="button" data-open-task="${esc(returnTaskId)}">${icon('arrow-left', 'sm')} Back to Task</button>` : ''}
      <button class="btn" type="button" data-action="close">Cancel</button>
      <button class="btn primary" type="submit">Save Changes</button>
    </div>
  </form>`;
}

export function renderDeleteTaskModal({ task, returnTaskId = '' }) {
  return `<form data-form="delete-task" data-id="${esc(task.id)}" novalidate>
    <div class="callout error-box">Delete task <strong>${esc(task.title)}</strong> assigned to <b>${esc(task.assigneeName)}</b>?</div>
    <p class="small muted">This removes the task from ${esc(task.departmentName)}. Existing manual points or strike records are preserved.</p>
    <p class="form-error" role="alert"></p>
    <div class="modal-footer">
      ${returnTaskId ? `<button class="btn spacer" type="button" data-open-task="${esc(returnTaskId)}">${icon('arrow-left', 'sm')} Back to Task</button>` : ''}
      <button class="btn" type="button" data-action="close">Cancel</button>
      <button class="btn danger" type="submit">${icon('trash-remove', 'sm')} Delete Task</button>
    </div>
  </form>`;
}

export function renderScoreModal({ type, user, data, memberId = '', taskRef = '', returnTaskId = '' }) {
  const isStrike = type === 'strike';
  const eligible = data.members.filter(m => m.active !== false && canScoreMember(user, m));
  if (!eligible.length) {
    return `${emptyBox('No eligible members to score', 'You cannot score yourself. Add active members to this department first.')}
      <div class="modal-footer"><button class="btn" type="button" data-action="close">Close</button></div>`;
  }
  const selectedMember = eligible.find(m => m.id === memberId) || null;
  const memberStrikes = Number(selectedMember?.strikes || 0);
  const relevantTasks = selectedMember
    ? data.tasks.filter(t => t.assigneeId === selectedMember.id)
    : data.tasks;

  return `<form data-form="score-record" data-type="${esc(type)}" data-return-task="${esc(returnTaskId)}" novalidate>
    <div class="callout gold-box">Manual entry only — points and strikes are never triggered automatically.</div>
    <label class="field">Member<select name="memberId" id="score-member-select" required><option value="">Choose member</option>${eligible.map(m => `<option value="${esc(m.id)}" data-strikes="${Number(m.strikes || 0)}" ${m.id === memberId ? 'selected' : ''}>${esc(m.name)} (${Number(m.points || 0)} pts · ${Number(m.strikes || 0)} strike${Number(m.strikes || 0) === 1 ? '' : 's'})</option>`).join('')}</select></label>
    ${isStrike ? `<div class="form-grid">
      <label class="field">Action<select name="delta" id="score-strike-delta"><option value="1">Issue Strike (+1)</option><option value="-1" ${selectedMember && memberStrikes === 0 ? 'disabled' : ''}>Clear Strike (-1)</option></select></label>
      <label class="field">Severity<select name="severity">${STRIKE_SEVERITIES.map(s => `<option value="${s}" ${s === 'minor' ? 'selected' : ''}>${s[0].toUpperCase() + s.slice(1)}</option>`).join('')}</select></label>
    </div>` : `<div class="form-grid">
      <label class="field">Points (+ to award, - to deduct)<input name="delta" type="number" min="-500" max="500" step="1" value="15" required></label>
      <label class="field">Date<input name="date" type="date" value="${today()}" required></label>
    </div>`}
    <div class="form-grid">
      <label class="field">Category<input name="category" type="text" required maxlength="80" value="${isStrike ? 'Failed to complete task' : 'Task completion'}"></label>
      ${isStrike ? `<label class="field">Date<input name="date" type="date" value="${today()}" required></label>` : `<label class="field">Related task (optional)<select name="relatedTaskId" id="score-task-select"><option value="">None</option>${relevantTasks.map(t => `<option value="${esc(t.id)}" ${t.id === taskRef ? 'selected' : ''}>${esc(t.title)} — ${esc(t.assigneeName)}</option>`).join('')}</select></label>`}
    </div>
    ${isStrike ? `<label class="field">Related task (optional)<select name="relatedTaskId" id="score-task-select"><option value="">None</option>${relevantTasks.map(t => `<option value="${esc(t.id)}" ${t.id === taskRef ? 'selected' : ''}>${esc(t.title)} — ${esc(t.assigneeName)}</option>`).join('')}</select></label>` : ''}
    <label class="field">Reason<textarea name="reason" required maxlength="1000" placeholder="${isStrike ? 'Explain why this strike is being issued or cleared…' : 'Explain why these points are being awarded or deducted…'}"></textarea></label>
    <p class="form-error" role="alert"></p>
    <div class="modal-footer">
      ${returnTaskId ? `<button class="btn spacer" type="button" data-open-task="${esc(returnTaskId)}">${icon('arrow-left', 'sm')} Back to Task</button>` : ''}
      <button class="btn" type="button" data-action="close">Cancel</button>
      <button class="btn ${isStrike ? 'danger' : 'primary'}" type="submit">${isStrike ? 'Record Strike' : 'Save Points'}</button>
    </div>
  </form>`;
}

export function renderDepartmentModal({ data, dept = null }) {
  const candidates = data.members.filter(m => m.active !== false);
  return `<form data-form="department" data-id="${esc(dept?.id || '')}" novalidate>
    <div class="form-grid">
      <label class="field">Department name<input name="name" type="text" required maxlength="80" value="${esc(dept?.name || '')}" placeholder="e.g. Delegate Affairs"></label>
      <label class="field">Short code<input name="code" type="text" required maxlength="12" value="${esc(dept?.code || '')}" placeholder="e.g. DEL"></label>
    </div>
    <label class="field">Description<textarea name="description" maxlength="300" placeholder="Responsibilities within APU MUN Club">${esc(dept?.description || '')}</textarea></label>
    <div class="form-grid">
      <label class="field">Department head<select name="headMemberId"><option value="">Unassigned</option>${candidates.map(m => `<option value="${esc(m.id)}" ${dept?.headMemberId === m.id ? 'selected' : ''}>${esc(m.name)} (${esc(ROLE_LABELS[m.role])})</option>`).join('')}</select></label>
      <label class="field">Accent colour<select name="color">${DEPT_COLORS.map(c => `<option value="${c}" ${(dept?.color || 'blue') === c ? 'selected' : ''}>${c[0].toUpperCase() + c.slice(1)}</option>`).join('')}</select></label>
    </div>
    <p class="form-error" role="alert"></p>
    <div class="modal-footer"><button class="btn" type="button" data-action="close">Cancel</button><button class="btn primary" type="submit">${dept ? 'Save Department' : 'Create Department'}</button></div>
  </form>`;
}

export function renderRemoveDepartmentModal({ dept, data }) {
  const memberCount = data.members.filter(m => m.departmentId === dept.id).length;
  const taskCount = data.tasks.filter(t => t.departmentId === dept.id).length;
  const others = data.departments.filter(d => d.id !== dept.id);
  const needsReassign = memberCount > 0 || taskCount > 0;
  return `<form data-form="remove-dept" data-id="${esc(dept.id)}" novalidate>
    <div class="callout error-box">Removing <strong>${esc(dept.name)}</strong> is permanent.</div>
    ${needsReassign ? `<p class="small">This department currently holds <b>${memberCount} member(s)</b> and <b>${taskCount} task(s)</b>. Choose where to reassign them before deleting ${esc(dept.name)}:</p>
    <label class="field spaced">Reassign members &amp; tasks to<select name="reassignToId" required><option value="">Choose destination department</option>${others.map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')}</select></label>`
      : `<p class="small">This department has no assigned members or tasks and can be removed immediately.</p>`}
    <p class="form-error" role="alert"></p>
    <div class="modal-footer"><button class="btn" type="button" data-action="close">Cancel</button><button class="btn danger" type="submit">${icon('trash-remove', 'sm')} Confirm Remove Department</button></div>
  </form>`;
}

export function renderMemberModal({ data, member = null }) {
  return `<form data-form="member" data-id="${esc(member?.id || '')}" novalidate>
    <div class="form-grid">
      <label class="field">Full name<input name="name" type="text" required maxlength="100" value="${esc(member?.name || '')}" placeholder="e.g. Sarah Lim"></label>
      <label class="field">Club position / title<input name="title" type="text" required maxlength="80" value="${esc(member?.title || '')}" placeholder="e.g. Finance Officer"></label>
    </div>
    ${member
      ? `<div class="form-grid">
          <label class="field">Unique Member ID<input type="text" readonly value="${esc(member.id)}"></label>
          <label class="field">Login ID<input name="email" type="text" readonly value="${esc(shownId(member.email))}"></label>
        </div>`
      : `<div class="form-grid">
          <label class="field">Login username or email<input name="email" type="text" required maxlength="254" autocapitalize="none" spellcheck="false" placeholder="e.g. sarah.fin or sarah@apu.edu.my"></label>
          <label class="field">Set password (min 8 chars)<input name="password" type="text" required value="${makePassword()}" minlength="8" maxlength="64"></label>
        </div>`
    }
    <div class="form-grid">
      <label class="field">Role<select name="role" required>${ROLES.map(r => `<option value="${r}" ${(member?.role || 'member') === r ? 'selected' : ''}>${esc(ROLE_LABELS[r])}</option>`).join('')}</select></label>
      <label class="field">Department<select name="departmentId" required>${data.departments.map(d => `<option value="${esc(d.id)}" ${member?.departmentId === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label>
    </div>
    <div class="form-grid">
      <label class="field">Badge colour<select name="color">${DEPT_COLORS.map(c => `<option value="${c}" ${(member?.color || 'blue') === c ? 'selected' : ''}>${c[0].toUpperCase() + c.slice(1)}</option>`).join('')}</select></label>
      <label class="field">Status<select name="active"><option value="true" ${member?.active !== false ? 'selected' : ''}>Active</option><option value="false" ${member?.active === false ? 'selected' : ''}>Inactive</option></select></label>
    </div>
    <p class="small muted">A unique Member ID (e.g. APUMUN-XXXXXX) is generated automatically. Points &amp; strikes are adjusted manually from the Scoreboard.</p>
    <p class="form-error" role="alert"></p>
    <div class="modal-footer"><button class="btn" type="button" data-action="close">Cancel</button><button class="btn primary" type="submit">${member ? 'Save Member' : 'Create Member &amp; Login'}</button></div>
  </form>`;
}

export function renderMemberCreatedModal({ id, name, loginId, email, password, role, departmentName }) {
  const copyText = `APU MUN Club Account\nName: ${name}\nUnique ID: ${id}\nLogin: ${loginId} (${email})\nPassword: ${password || '(unchanged)'}\nRole: ${ROLE_LABELS[role] || role}\nDepartment: ${departmentName}`;
  return `<div class="callout"><strong>${esc(name)}</strong> is ready in <b>${esc(departmentName)}</b> (${esc(ROLE_LABELS[role] || role)}). Share these login credentials with the member:</div>
    <div class="instructions" id="new-member-creds">${esc(copyText)}</div>
    <div class="modal-footer">
      <button class="btn" type="button" data-action="copy-credentials">${icon('evidence-link', 'sm')} Copy Credentials</button>
      <button class="btn primary" type="button" data-action="close">Done</button>
    </div>`;
}

export function renderResetPasswordModal({ member }) {
  return `<form data-form="reset-password" data-id="${esc(member.id)}" novalidate>
    <div class="callout">Reset login password for <strong>${esc(member.name)}</strong> (${esc(shownId(member.email))} · ${esc(member.id)}).</div>
    <label class="field">New password (min 8 characters)<input name="password" type="text" required value="${makePassword()}" minlength="8" maxlength="64"></label>
    <p class="form-error" role="alert"></p>
    <div class="modal-footer">
      <button class="btn" type="button" data-action="close">Cancel</button>
      <button class="btn primary" type="submit">${icon('lock-shield', 'sm')} Set New Password</button>
    </div>
  </form>`;
}
