import { settings } from '../supabase-config.js';
import { CLUB_NAME, CLUB_SHORT, ROLE_LABELS, toLoginEmail, shownId, today, isoWeekKey, listAvailableWeeks, computeScoreboard, computeWeeklyContributions } from './domain.js';
import { createSupabaseStore, isSupabaseConfigured } from './supabase.js';
import { themes, readTheme, readColorMode, resolvedColorMode, applyTheme, saveTheme, saveColorMode, toggleColorMode } from './themes.js';
import { buildScoreboardExport, buildTasksExport, buildScoreLedgerExport, buildWeeklyExport, buildDepartmentsExport, buildDatabaseJson, buildScoreboardJson, buildFullWorkbookSheets, downloadCSV, downloadJSON, downloadXlsx } from './export.js';
import { esc, icon, initials, roleBadge, navItemsForRole, renderAdminDashboard, renderDeptHeadDashboard, renderMemberDashboard, renderScoreboardPage, renderDepartmentsPage, renderTasksPage, renderVerificationPage, renderWeeklyPage, renderMyScoresPage, renderMembersPage, renderExportsPage, renderTaskModal, renderCreateTaskModal, renderEditTaskModal, renderDeleteTaskModal, renderScoreModal, renderDepartmentModal, renderRemoveDepartmentModal, renderMemberModal, renderMemberCreatedModal, renderResetPasswordModal } from './ui.js';

const appEl = document.getElementById('app');
const modalEl = document.getElementById('modal');
const toastEl = document.getElementById('toast');

let store = null;
let unsubscribe = null;
let toastTimer = null;

const state = {
  ready: false,
  bootError: '',
  user: null,
  data: null,
  route: 'dashboard',
  dept: 'all',
  status: 'all',
  week: '',
  search: '',
  menuOpen: false,
  error: ''
};

const ROUTE_ACCESS = {
  admin_board: ['dashboard', 'departments', 'scoreboard', 'verify', 'tasks', 'weekly', 'members', 'exports', 'customisation', 'setup'],
  dept_head: ['dashboard', 'scoreboard', 'verify', 'tasks', 'weekly', 'exports', 'customisation'],
  member: ['dashboard', 'tasks', 'weekly', 'my-scores', 'customisation']
};

const ROUTE_TITLES = {
  dashboard: 'Dashboard',
  departments: 'Departments',
  scoreboard: 'Scoreboard',
  verify: 'Verification Queue',
  tasks: 'Tasks',
  weekly: 'Weekly Contributions',
  'my-scores': 'My Points & Strikes',
  members: 'Members & Roles',
  exports: 'Export CSV / JSON',
  customisation: 'Appearance & Theme',
  setup: 'Club & Supabase Settings'
};

function canAccessRoute(route) {
  const allowed = ROUTE_ACCESS[state.user?.role] || [];
  return allowed.includes(route);
}

function toast(message) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3600);
}

function friendlyError(err) {
  const msg = String(err?.message || '');
  if (/invalid login credentials/i.test(msg)) return 'Wrong username/email or password.';
  if (/user is banned/i.test(msg)) return 'This member account has been deactivated by Admin / Board.';
  if (/user already registered|already exists/i.test(msg)) return 'That login username or email is already registered.';
  if (/email not confirmed/i.test(msg)) return 'Email not confirmed. Ask Admin / Board to confirm or reset your account.';
  if (/provider is not enabled/i.test(msg)) return 'Google Sign-In is disabled in Supabase. Sign in with your club email/username and password.';
  if (/row-level security|permission denied/i.test(msg)) return 'Access restricted: your role or department cannot perform this action.';
  if (/failed to fetch|networkerror/i.test(msg)) return 'Could not reach the Supabase database. Check your internet connection and try again.';
  return msg || 'Something went wrong. Please try again.';
}

function openModal(title, bodyHtml) {
  if (!modalEl) return;
  modalEl.innerHTML = `<div class="modal-header"><h2 id="modal-title">${esc(title)}</h2><button class="icon-btn" type="button" data-action="close" aria-label="Close modal">${icon('close', 'sm')}</button></div><div class="modal-body">${bodyHtml}</div>`;
  if (typeof modalEl.showModal === 'function') {
    if (!modalEl.open) modalEl.showModal();
  } else {
    modalEl.setAttribute('open', '');
  }
}

function closeModal() {
  if (modalEl?.open || modalEl?.hasAttribute?.('open')) {
    if (typeof modalEl.close === 'function') modalEl.close();
    else modalEl.removeAttribute('open');
  }
}

if (modalEl) {
  modalEl.addEventListener('click', e => {
    if (e.target === modalEl) closeModal();
  });
}

function resetFilters() {
  state.dept = 'all';
  state.status = 'all';
  state.search = '';
}

function darkToggleButtonHtml() {
  const isDark = resolvedColorMode(readColorMode(state.user)) === 'dark';
  return `<button type="button" class="theme-toggle-pill" data-action="toggle-dark" title="${isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}" aria-label="${isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}">
    ${icon(isDark ? 'sun-light' : 'moon-dark', 'sm')}
    <span>${isDark ? 'Light' : 'Dark'}</span>
  </button>`;
}

function subscribeUser(user) {
  if (unsubscribe) { unsubscribe(); unsubscribe = null; }
  state.ready = true;
  state.bootError = '';
  state.user = user;
  state.data = null;
  state.error = '';
  state.menuOpen = false;
  applyTheme(user);

  if (!user || user.role === 'unassigned') {
    render();
    return;
  }

  if (!canAccessRoute(state.route)) state.route = 'dashboard';
  render();

  unsubscribe = store.subscribe(
    user,
    nextData => {
      state.data = nextData;
      state.error = '';
      render();
    },
    err => {
      state.error = friendlyError(err);
      render();
    }
  );
}

async function connectSupabase() {
  if (unsubscribe) { unsubscribe(); unsubscribe = null; }
  state.ready = false;
  state.bootError = '';
  state.user = null;
  state.data = null;
  state.error = '';
  renderLoading('Connecting to APU MUN Supabase database…');

  if (!isSupabaseConfigured(settings)) {
    state.ready = true;
    state.bootError = 'Supabase is not configured in supabase-config.js.';
    render();
    return;
  }

  try {
    store = await createSupabaseStore(
      settings,
      user => {
        state.route = 'dashboard';
        resetFilters();
        subscribeUser(user);
      },
      err => {
        state.error = friendlyError(err);
        render();
      }
    );
  } catch (err) {
    state.ready = true;
    state.bootError = friendlyError(err);
    render();
  }
}

function renderLoading(text = 'Connecting to APU MUN Club workspace…') {
  appEl.innerHTML = `<div class="loading"><img class="loading-crest" src="./assets/logos/apu-mun-crest.png" alt="${esc(CLUB_NAME)}"><p>${esc(text)}</p></div>`;
}

function renderBootError() {
  appEl.innerHTML = `<div class="login-shell">
    <section class="login-brand">
      <img class="login-crest" src="./assets/logos/apu-mun-crest.png" alt="${esc(CLUB_NAME)} Crest">
      <span class="eyebrow">${esc(CLUB_SHORT)} DATABASE CONNECTION</span>
      <h1>${esc(CLUB_NAME)}</h1>
      <p>Unable to reach your Supabase database right now. Verify your internet connection or check that your Supabase project is active (not paused).</p>
    </section>
    <section class="login-form">
      <div class="login-topbar">${darkToggleButtonHtml()}</div>
      <div class="login-card">
        <h2>Database Connection Error</h2>
        <div class="callout error-box">${esc(state.bootError)}</div>
        <button class="btn primary wide spaced" type="button" data-action="retry-connect">Retry Connection</button>
      </div>
    </section>
  </div>`;
}

function renderLogin() {
  const errHtml = state.error ? `<p class="form-error" role="alert">${esc(state.error)}</p>` : '';
  const showGoogle = Boolean(store?.isGoogleEnabled?.());
  const dbOnline = store?.capabilities?.reachable !== false;
  appEl.innerHTML = `<div class="login-shell">
    <section class="login-brand">
      <img class="login-crest" src="./assets/logos/apu-mun-crest.png" alt="${esc(CLUB_NAME)} Crest">
      <span class="eyebrow">DIPLOMACY · ACCOUNTABILITY · EXCELLENCE</span>
      <h1>${esc(CLUB_NAME)}</h1>
      <p>Centralized operations tracker for Secretariat &amp; Board leadership, isolated department heads, task verification, manual points &amp; strikes, and CSV/JSON scoreboard exports.</p>
      <div class="login-pillars">
        <span>Admin / Board Oversight</span>
        <span>Department Isolation</span>
        <span>Manual Points &amp; Strikes</span>
        <span>CSV &amp; JSON Exports</span>
      </div>
    </section>
    <section class="login-form">
      <div class="login-topbar">${darkToggleButtonHtml()}</div>
      <div class="login-card">
        <h2>Sign in to APU MUN</h2>
        <p>Sign in with the email or club username and password assigned by your Secretariat Admin / Board.</p>
        <form data-form="auth" novalidate>
          <label class="field">Club username or email<input name="login" type="text" required autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="e.g. member@apu.edu.my or chloe.fin"></label>
          <label class="field">Password<input name="password" type="password" required autocomplete="current-password" placeholder="Enter your password"></label>
          ${errHtml}
          <button class="btn primary wide" type="submit">${icon('lock-shield', 'sm')} Sign In</button>
        </form>
        ${showGoogle ? `<div class="auth-divider">OR</div>
        <button class="btn wide" type="button" data-action="google"><svg class="g-logo" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.7-2.4 3.6v3h3.8c2.3-2.1 3.6-5.2 3.6-8.8z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.8-3c-1.1.7-2.5 1.2-4.2 1.2-3.2 0-6-2.2-7-5.1H1.1v3.1C3.1 21.3 7.2 24 12 24z"/><path fill="#FBBC05" d="M5 14.2c-.3-.7-.4-1.5-.4-2.2s.1-1.5.4-2.2V6.7H1.1C.4 8.3 0 10.1 0 12s.4 3.7 1.1 5.3l3.9-3.1z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.4.6 4.6 1.8l3.5-3.5C18 1.1 15.2 0 12 0 7.2 0 3.1 2.7 1.1 6.7l3.9 3.1c1-2.9 3.8-5 7-5z"/></svg> Continue with Google</button>` : ''}
        <div class="inline-actions spaced" style="justify-content:space-between">
          <span class="mode-label"><i class="sync-dot" style="${dbOnline ? '' : 'background:var(--amber)'}"></i> ${dbOnline ? 'Supabase Connected' : 'Checking Database'}</span>
          <span class="small muted">Need access? Contact Secretariat</span>
        </div>
      </div>
    </section>
  </div>`;
}

function renderBlockedAccount() {
  appEl.innerHTML = `<div class="login-shell">
    <section class="login-brand">
      <img class="login-crest" src="./assets/logos/apu-mun-crest.png" alt="${esc(CLUB_NAME)} Crest">
      <span class="eyebrow">${esc(CLUB_SHORT)} ACCESS CONTROL</span>
      <h1>Account Not Yet Assigned</h1>
      <p>Your login succeeded, but your account is not linked to an active APU MUN role yet. If this is a brand-new database, you can claim the first Admin / Board seat below.</p>
    </section>
    <section class="login-form">
      <div class="login-topbar">${darkToggleButtonHtml()}</div>
      <div class="login-card">
        <h2>Secretariat Setup or Approval</h2>
        <p>Signed in as <b>${esc(state.user?.email || '')}</b></p>
        <form data-form="bootstrap-admin" class="stack spaced" novalidate>
          <label class="field">Your Full Name (first-time setup only)<input name="name" type="text" value="${esc(state.user?.name || '')}" maxlength="100" placeholder="e.g. Inderbir Singh"></label>
          <p class="form-error" role="alert"></p>
          <button class="btn primary wide" type="submit">Claim First Admin / Board Seat</button>
        </form>
        <p class="small muted spaced">If your club is already initialized, ask an Admin / Board member to register or reactivate your account under Members &amp; Roles.</p>
        <div class="modal-footer">
          <button class="btn danger-outline wide" type="button" data-action="logout">Sign Out</button>
        </div>
      </div>
    </section>
  </div>`;
}

function renderCustomisationPage() {
  const activeTheme = readTheme(state.user);
  const activeModePref = readColorMode(state.user);
  const isDark = resolvedColorMode(activeModePref) === 'dark';

  return `<div class="page-heading">
    <div><h1>Appearance &amp; MUN Themes</h1><p>Switch between Light and Dark mode and select your personal diplomatic chamber palette.</p></div>
  </div>
  <section class="panel">
    <div class="panel-head">
      <div><h2>Color Mode (Light / Dark)</h2><p>Applies across all dashboards, modals, tables, and diplomatic palettes.</p></div>
      <div class="mode-segmented" role="group" aria-label="Color mode">
        <button type="button" data-color-mode-pref="light" aria-pressed="${activeModePref === 'light' ? 'true' : 'false'}">${icon('sun-light', 'sm')} Light</button>
        <button type="button" data-color-mode-pref="dark" aria-pressed="${activeModePref === 'dark' ? 'true' : 'false'}">${icon('moon-dark', 'sm')} Dark</button>
        <button type="button" data-color-mode-pref="system" aria-pressed="${activeModePref === 'system' ? 'true' : 'false'}">System</button>
      </div>
    </div>
  </section>
  <section class="panel spaced">
    <div class="panel-head"><div><h2>Diplomatic Chamber Palettes</h2><p>Previewing ${isDark ? 'Dark' : 'Light'} Mode swatches · Default is UN Diplomatic Blue with Laurel Gold.</p></div></div>
    <div class="theme-grid">${Object.entries(themes).map(([key, t]) => {
      const p = isDark ? t.darkMode : t;
      return `<button type="button" class="theme-option" data-select-theme="${esc(key)}" aria-pressed="${activeTheme === key ? 'true' : 'false'}">
        <div class="theme-swatches"><i style="background:${esc(p.primary)}"></i><i style="background:${esc(p.dark)}"></i><i style="background:${esc(p.accent)}"></i><i style="background:${esc(t.soft)}"></i></div>
        <strong>${esc(t.name)}</strong>
        <small class="muted">${esc(t.description)}</small>
      </button>`;
    }).join('')}</div>
  </section>`;
}

function renderSetupPage() {
  return `<div class="page-heading">
    <div><h1>Club &amp; Supabase Settings</h1><p>Admin / Board database configuration, password security, and quarterly resets for ${esc(CLUB_NAME)}.</p></div>
  </div>
  <div class="two-col">
    <section class="panel"><div class="panel-head"><div><h2>Supabase Database Connection</h2><p>Connected live to Supabase PostgreSQL + Auth + Storage + Realtime.</p></div></div>
    <div class="panel-body stack">
      <div class="callout"><strong>Backend:</strong> Supabase PostgreSQL<br><strong>Project URL:</strong> ${esc(settings.supabaseUrl)}<br><strong>Status:</strong> Connected Live</div>
      <form data-form="changepass" novalidate>
        <h3>Change Your Password</h3>
        <label class="field">New password (min 8 characters)<input name="password" type="password" required minlength="8" maxlength="64" autocomplete="new-password"></label>
        <p class="form-error" role="alert"></p>
        <p class="form-message"></p>
        <button class="btn primary" type="submit">${icon('lock-shield', 'sm')} Update Password</button>
      </form>
    </div></section>
    <section class="panel"><div class="panel-head"><div><h2>Quarterly Archive &amp; Reset</h2><p>Export your full JSON/CSV archive first, then reset tasks, points, or strikes for the new quarter.</p></div></div>
    <div class="panel-body stack">
      <div class="inline-actions">
        <button type="button" class="btn" data-export="database-json">${icon('export-download', 'sm')} 1. Download Full JSON Backup</button>
        <button type="button" class="btn" data-export="scoreboard-csv">${icon('export-download', 'sm')} Scoreboard CSV</button>
      </div>
      <form data-form="quarterly-reset" novalidate>
        <div class="checklist">
          <label><input type="checkbox" name="clearTasks" checked> Clear all tasks</label>
          <label><input type="checkbox" name="resetPoints" checked> Reset all points to 0</label>
          <label><input type="checkbox" name="resetStrikes" checked> Clear all strikes to 0</label>
        </div>
        <label class="field spaced">Type <b>RESET</b> to confirm quarterly reset<input name="confirmText" type="text" required placeholder="Type RESET"></label>
        <p class="form-error" role="alert"></p>
        <button class="btn danger" type="submit">${icon('trash-remove', 'sm')} 2. Run Quarterly Reset</button>
      </form>
    </div></section>
  </div>
  <section class="panel spaced"><div class="panel-head"><div><h2>Hierarchy &amp; Row-Level Security Rules</h2><p>Enforced in UI, PostgreSQL RLS policies, BEFORE UPDATE triggers, and Edge Function authorization.</p></div></div>
    <div class="panel-body stack small">
      <p><b>1. Admin / Board:</b> Full club visibility across all departments, create/remove departments, full scoreboard, manual points &amp; strikes, create/reset member logins with unique IDs &amp; passwords, quarterly resets, and full CSV/JSON exports.</p>
      <p><b>2. Department Heads:</b> Strictly isolated to their own department (cannot view or edit any other department). View department scoreboard, assign tasks, verify evidence, and manually award points or issue strikes.</p>
      <p><b>3. Normal Members:</b> View only tasks assigned to them, update task status with evidence links/files, and view their read-only weekly record and points/strikes history.</p>
      <div class="callout gold-box"><strong>Manual Scoring Policy:</strong> No automatic points or automatic strikes exist anywhere in the system. Every point or strike entry requires explicit manual action with a reason.</div>
    </div>
  </section>`;
}

function scopeBoxCopy() {
  if (state.user.role === 'admin_board') {
    return {
      title: 'Admin / Board Scope',
      text: 'Full access to all departments, full scoreboard, department management, and manual scoring.'
    };
  }
  if (state.user.role === 'dept_head') {
    const deptName = state.data?.departments?.[0]?.name || 'Your Department';
    return {
      title: `${deptName} Isolated`,
      text: `You see ${deptName} only. Other departments are hidden and protected.`
    };
  }
  return {
    title: 'Member Scope',
    text: 'View and update your assigned tasks only. Points and strikes are read-only.'
  };
}

function renderActivePage() {
  if (!state.data) {
    return `<div class="empty">${icon('globe-dashboard', 'lg')}<h3>Loading ${esc(CLUB_SHORT)} records…</h3><p>Synchronizing your scoped workspace from Supabase.</p></div>`;
  }
  const ctx = { user: state.user, data: state.data, state };
  switch (state.route) {
    case 'dashboard':
      if (state.user.role === 'admin_board') return renderAdminDashboard(ctx);
      if (state.user.role === 'dept_head') return renderDeptHeadDashboard(ctx);
      return renderMemberDashboard(ctx);
    case 'departments':
      return renderDepartmentsPage(ctx);
    case 'scoreboard':
      return renderScoreboardPage(ctx);
    case 'verify':
      return renderVerificationPage(ctx);
    case 'tasks':
      return renderTasksPage(ctx);
    case 'weekly':
      return renderWeeklyPage(ctx);
    case 'my-scores':
      return renderMyScoresPage(ctx);
    case 'members':
      return renderMembersPage(ctx);
    case 'exports':
      return renderExportsPage(ctx);
    case 'customisation':
      return renderCustomisationPage();
    case 'setup':
      return renderSetupPage();
    default:
      return renderMemberDashboard(ctx);
  }
}

function render() {
  if (!state.ready) { renderLoading(); return; }
  if (state.bootError) { renderBootError(); return; }
  if (!state.user) { renderLogin(); return; }
  if (state.user.role === 'unassigned') { renderBlockedAccount(); return; }
  if (!canAccessRoute(state.route)) state.route = 'dashboard';

  const activeEl = document.activeElement;
  const focusId = activeEl?.id && ['task-search', 'global-search'].includes(activeEl.id) ? activeEl.id : '';
  const selStart = focusId ? activeEl.selectionStart : null;
  const selEnd = focusId ? activeEl.selectionEnd : null;

  const counts = {
    verifyPending: (state.data?.tasks || []).filter(t => t.status === 'submitted').length,
    myActive: (state.data?.tasks || []).filter(t => ['not_started', 'in_progress', 'rejected'].includes(t.status)).length
  };
  const navItems = navItemsForRole(state.user.role, counts);
  const scopeInfo = scopeBoxCopy();
  const myDeptName = state.user.role === 'admin_board'
    ? 'All Departments'
    : (state.data?.departments?.[0]?.name || 'Department');

  appEl.innerHTML = `<div class="shell ${state.menuOpen ? 'menu-open' : ''}">
    <button class="mobile-overlay" type="button" data-action="menu" aria-label="Close navigation menu"></button>
    <aside class="sidebar">
      <div class="brand">
        <img class="crest-logo" src="./assets/logos/apu-mun-crest.png" alt="${esc(CLUB_SHORT)} Crest">
        <div>
          <span class="brand-name">${esc(CLUB_SHORT)} Club</span>
          <small>Asia Pacific University</small>
        </div>
      </div>
      <div class="nav-label">Workspace</div>
      <nav class="nav" aria-label="Primary navigation">
        ${navItems.map(([key, iconName, label, badge]) => `
          <button type="button" data-nav="${esc(key)}" class="${state.route === key ? 'active' : ''}">
            ${icon(iconName)}<span>${esc(label)}</span>${badge ? `<span class="nav-count">${badge}</span>` : ''}
          </button>`).join('')}
      </nav>
      <div class="nav-label spaced">Preferences</div>
      <nav class="nav" aria-label="Settings navigation">
        <button type="button" data-nav="customisation" class="${state.route === 'customisation' ? 'active' : ''}">${icon('theme-palette')}<span>Appearance &amp; Theme</span></button>
        ${state.user.role === 'admin_board' ? `<button type="button" data-nav="setup" class="${state.route === 'setup' ? 'active' : ''}">${icon('settings-gear')}<span>Club Settings</span></button>` : ''}
      </nav>
      <div class="sidebar-bottom">
        <div class="sidebar-scope">
          <h4>${icon('lock-shield', 'sm')} ${esc(scopeInfo.title)}</h4>
          <p>${esc(scopeInfo.text)}</p>
        </div>
        <div class="account">
          <div class="avatar ${state.user.role === 'admin_board' ? 'navy' : (state.user.role === 'dept_head' ? 'gold' : '')}">${esc(initials(state.user.name))}</div>
          <div style="min-width:0">
            <strong>${esc(state.user.name)}</strong>
            <small>${esc(ROLE_LABELS[state.user.role] || state.user.role)} · ${esc(myDeptName)}</small>
          </div>
          <button class="icon-btn" type="button" data-action="logout" title="Sign out" aria-label="Sign out">${icon('logout', 'sm')}</button>
        </div>
      </div>
    </aside>
    <div class="workspace">
      <header class="topbar">
        <div class="inline-actions">
          <button class="icon-btn menu-btn" type="button" data-action="menu" aria-label="Toggle menu">${icon('menu', 'sm')}</button>
          <div class="breadcrumb"><span>${esc(CLUB_SHORT)}</span><span>/</span><b>${esc(ROUTE_TITLES[state.route] || 'Dashboard')}</b></div>
        </div>
        <div class="top-actions">
          <label class="search">${icon('search', 'sm')}<input type="search" id="global-search" placeholder="Search tasks…" value="${esc(state.search)}"><kbd>/</kbd></label>
          ${darkToggleButtonHtml()}
          <span class="mode-label"><i class="sync-dot"></i> Live</span>
        </div>
      </header>
      <main id="main" class="main">
        ${state.error ? `<div class="view-alert" role="alert">${esc(state.error)}</div>` : ''}
        ${renderActivePage()}
        <footer class="footer">
          <span>${esc(CLUB_NAME)} · Operations, Task Verification &amp; Scoreboard System</span>
          <span>${roleBadge(state.user.role)} · Manual Scoring Enforced</span>
        </footer>
      </main>
    </div>
  </div>`;

  if (focusId) {
    const restored = document.getElementById(focusId);
    if (restored) {
      restored.focus();
      try {
        if (selStart !== null) restored.setSelectionRange(selStart, selEnd);
      } catch {}
    }
  }
}

function handleExport(kind) {
  if (!state.data || state.user?.role === 'member') {
    toast('Exports are available to Admin / Board and Department Heads only.');
    return;
  }
  const availableWeeks = listAvailableWeeks(state.data.tasks, state.data.scoreRecords);
  const weekKey = state.week || availableWeeks[0] || isoWeekKey(today());
  const scoreboard = computeScoreboard({ members: state.data.members, departments: state.data.departments, tasks: state.data.tasks });
  const weekly = computeWeeklyContributions({ members: state.data.members, departments: state.data.departments, tasks: state.data.tasks, scoreRecords: state.data.scoreRecords, weekKey });
  const isBoard = state.user.role === 'admin_board';
  const scopeSlug = isBoard ? 'club' : (state.data.departments[0]?.code || 'dept').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const scopeLabel = isBoard ? 'All Departments (Full Club)' : `${state.data.departments[0]?.name || 'Department'} Only`;
  const stamp = today();

  if (kind === 'scoreboard-csv') {
    const s = buildScoreboardExport(scoreboard);
    downloadCSV(`apu-mun-${scopeSlug}-scoreboard-${stamp}.csv`, s.headers, s.rows);
    toast('Scoreboard CSV downloaded.');
  } else if (kind === 'scoreboard-json') {
    downloadJSON(`apu-mun-${scopeSlug}-scoreboard-${stamp}.json`, buildScoreboardJson({ user: state.user, scopeLabel, scoreboard }));
    toast('Scoreboard JSON downloaded.');
  } else if (kind === 'database-json') {
    downloadJSON(`apu-mun-${scopeSlug}-database-${stamp}.json`, buildDatabaseJson({
      user: state.user,
      scopeLabel,
      departments: state.data.departments,
      members: state.data.members,
      tasks: state.data.tasks,
      scoreRecords: state.data.scoreRecords,
      scoreboard,
      weeklyContributions: weekly
    }));
    toast('Full Database JSON downloaded.');
  } else if (kind === 'workbook-xlsx') {
    const sheets = buildFullWorkbookSheets({
      departments: state.data.departments,
      members: state.data.members,
      tasks: state.data.tasks,
      scoreRecords: state.data.scoreRecords,
      scoreboard,
      weeklyContributions: weekly
    });
    downloadXlsx(`apu-mun-${scopeSlug}-records-${stamp}.xlsx`, sheets);
    toast('Multi-sheet Excel (.xlsx) downloaded.');
  } else if (kind === 'tasks-csv') {
    const s = buildTasksExport(state.data.tasks, state.data.members, state.data.departments);
    downloadCSV(`apu-mun-${scopeSlug}-tasks-${stamp}.csv`, s.headers, s.rows);
    toast('Tasks CSV downloaded.');
  } else if (kind === 'tasks-json') {
    downloadJSON(`apu-mun-${scopeSlug}-tasks-${stamp}.json`, { organization: CLUB_NAME, scope: scopeLabel, exportedAt: new Date().toISOString(), tasks: state.data.tasks });
    toast('Tasks JSON downloaded.');
  } else if (kind === 'weekly-csv') {
    const s = buildWeeklyExport(weekly);
    downloadCSV(`apu-mun-${scopeSlug}-weekly-${weekKey}-${stamp}.csv`, s.headers, s.rows);
    toast('Weekly contributions CSV downloaded.');
  } else if (kind === 'weekly-json') {
    downloadJSON(`apu-mun-${scopeSlug}-weekly-${weekKey}-${stamp}.json`, { organization: CLUB_NAME, scope: scopeLabel, weekKey, exportedAt: new Date().toISOString(), weeklyContributions: weekly });
    toast('Weekly contributions JSON downloaded.');
  } else if (kind === 'ledger-csv') {
    const s = buildScoreLedgerExport(state.data.scoreRecords, state.data.members, state.data.departments);
    downloadCSV(`apu-mun-${scopeSlug}-score-ledger-${stamp}.csv`, s.headers, s.rows);
    toast('Points & strikes ledger CSV downloaded.');
  } else if (kind === 'ledger-json') {
    downloadJSON(`apu-mun-${scopeSlug}-score-ledger-${stamp}.json`, { organization: CLUB_NAME, scope: scopeLabel, exportedAt: new Date().toISOString(), scoreRecords: state.data.scoreRecords });
    toast('Points & strikes ledger JSON downloaded.');
  } else if (kind === 'departments-json') {
    const s = buildDepartmentsExport(state.data.departments, state.data.members);
    downloadJSON(`apu-mun-departments-${stamp}.json`, { organization: CLUB_NAME, exportedAt: new Date().toISOString(), departments: state.data.departments, summaryRows: s.rows });
    toast('Departments JSON downloaded.');
  }
}

function updateAssigneeChecklist(deptId) {
  const box = document.getElementById('task-assignees-box');
  if (!box || !state.data) return;
  const eligible = state.data.members.filter(m => m.departmentId === deptId && m.active !== false);
  box.innerHTML = eligible.map(m => `<label><input type="checkbox" name="assignees" value="${esc(m.id)}"> ${esc(m.name)} (${esc(ROLE_LABELS[m.role])})</label>`).join('')
    || '<span class="small muted">No active members in this department.</span>';
}

function updateScoreModalForMember(memberId) {
  if (!state.data) return;
  const member = state.data.members.find(m => m.id === memberId);
  const taskSelect = document.getElementById('score-task-select');
  if (taskSelect) {
    const relevant = member ? state.data.tasks.filter(t => t.assigneeId === member.id) : state.data.tasks;
    taskSelect.innerHTML = `<option value="">None</option>${relevant.map(t => `<option value="${esc(t.id)}">${esc(t.title)} — ${esc(t.assigneeName)}</option>`).join('')}`;
  }
  const strikeDelta = document.getElementById('score-strike-delta');
  if (strikeDelta && member) {
    const clearOpt = strikeDelta.querySelector('option[value="-1"]');
    const strikes = Number(member.strikes || 0);
    if (clearOpt) {
      clearOpt.disabled = strikes === 0;
      if (strikes === 0 && strikeDelta.value === '-1') strikeDelta.value = '1';
    }
  }
}

try {
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (readColorMode(state.user) === 'system') {
      applyTheme(state.user);
      render();
    }
  });
} catch {}

document.addEventListener('keydown', e => {
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const tag = document.activeElement?.tagName || '';
    if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
      const searchInput = document.getElementById('global-search');
      if (searchInput) {
        e.preventDefault();
        searchInput.focus();
      }
    }
  }
});

document.addEventListener('click', async e => {
  const navBtn = e.target.closest('[data-nav]');
  if (navBtn) {
    const target = navBtn.dataset.nav;
    if (canAccessRoute(target)) {
      state.route = target;
      state.menuOpen = false;
      render();
    }
    return;
  }

  const deptTasksBtn = e.target.closest('[data-filter-dept-tasks]');
  if (deptTasksBtn && canAccessRoute('tasks')) {
    state.dept = deptTasksBtn.dataset.filterDeptTasks;
    state.status = 'all';
    state.route = 'tasks';
    render();
    return;
  }

  const modePrefBtn = e.target.closest('button[data-color-mode-pref]');
  if (modePrefBtn) {
    const nextPref = modePrefBtn.dataset.colorModePref;
    const res = saveColorMode(state.user, nextPref);
    render();
    toast(`Appearance set to ${nextPref[0].toUpperCase() + nextPref.slice(1)} (${res.mode} mode).`);
    return;
  }

  const themeBtn = e.target.closest('button[data-select-theme]');
  if (themeBtn) {
    try {
      const picked = themeBtn.dataset.selectTheme;
      saveTheme(state.user, picked);
      render();
      toast(`Palette switched to ${themes[picked].name}.`);
    } catch (err) {
      toast(friendlyError(err));
    }
    return;
  }

  const tabBtn = e.target.closest('[data-status-tab]');
  if (tabBtn) {
    state.status = tabBtn.dataset.statusTab;
    render();
    return;
  }

  const openTaskBtn = e.target.closest('[data-open-task]');
  if (openTaskBtn && state.data) {
    const task = state.data.tasks.find(t => t.id === openTaskBtn.dataset.openTask);
    if (task) openModal(task.title, renderTaskModal({ task, user: state.user, data: state.data }));
    return;
  }

  const editTaskBtn = e.target.closest('[data-edit-task]');
  if (editTaskBtn && state.data) {
    const task = state.data.tasks.find(t => t.id === editTaskBtn.dataset.editTask);
    const returnTaskId = editTaskBtn.dataset.returnTask || '';
    if (task) openModal(`Edit Task — ${task.title}`, renderEditTaskModal({ task, returnTaskId }));
    return;
  }

  const deleteTaskBtn = e.target.closest('[data-delete-task]');
  if (deleteTaskBtn && state.data) {
    const task = state.data.tasks.find(t => t.id === deleteTaskBtn.dataset.deleteTask);
    const returnTaskId = deleteTaskBtn.dataset.returnTask || '';
    if (task) openModal('Delete Task', renderDeleteTaskModal({ task, returnTaskId }));
    return;
  }

  const startTaskBtn = e.target.closest('[data-start-task]');
  if (startTaskBtn) {
    startTaskBtn.disabled = true;
    try {
      await store.updateMemberTaskStatus(startTaskBtn.dataset.startTask, 'in_progress', {});
      toast('Task status updated to In Progress.');
      const updated = state.data?.tasks.find(t => t.id === startTaskBtn.dataset.startTask);
      if (updated) openModal(updated.title, renderTaskModal({ task: updated, user: state.user, data: state.data }));
    } catch (err) {
      toast(friendlyError(err));
      startTaskBtn.disabled = false;
    }
    return;
  }

  const editDeptBtn = e.target.closest('[data-edit-dept]');
  if (editDeptBtn && state.data && state.user?.role === 'admin_board') {
    const dept = state.data.departments.find(d => d.id === editDeptBtn.dataset.editDept);
    if (dept) openModal(`Edit Department — ${dept.name}`, renderDepartmentModal({ data: state.data, dept }));
    return;
  }

  const removeDeptBtn = e.target.closest('[data-remove-dept]');
  if (removeDeptBtn && state.data && state.user?.role === 'admin_board') {
    const dept = state.data.departments.find(d => d.id === removeDeptBtn.dataset.removeDept);
    if (dept) openModal(`Remove Department — ${dept.name}`, renderRemoveDepartmentModal({ dept, data: state.data }));
    return;
  }

  const editMemberBtn = e.target.closest('[data-edit-member]');
  if (editMemberBtn && state.data && state.user?.role === 'admin_board') {
    const member = state.data.members.find(m => m.id === editMemberBtn.dataset.editMember);
    if (member) openModal(`Edit Member — ${member.name}`, renderMemberModal({ data: state.data, member }));
    return;
  }

  const resetPwdBtn = e.target.closest('[data-reset-password]');
  if (resetPwdBtn && state.data && state.user?.role === 'admin_board') {
    const member = state.data.members.find(m => m.id === resetPwdBtn.dataset.resetPassword);
    if (member) openModal(`Reset Password — ${member.name}`, renderResetPasswordModal({ member }));
    return;
  }

  const downloadFileBtn = e.target.closest('[data-download-file]');
  if (downloadFileBtn && state.data) {
    const task = state.data.tasks.find(t => t.id === downloadFileBtn.dataset.downloadFile);
    const file = task?.submissionFiles?.[Number(downloadFileBtn.dataset.index)];
    if (!file) return;
    downloadFileBtn.disabled = true;
    try {
      const blob = await store.download(file);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name || 'evidence';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      toast(friendlyError(err));
    } finally {
      downloadFileBtn.disabled = false;
    }
    return;
  }

  const exportBtn = e.target.closest('[data-export]');
  if (exportBtn) {
    handleExport(exportBtn.dataset.export);
    return;
  }

  const actionBtn = e.target.closest('[data-action]');
  if (!actionBtn) return;
  const action = actionBtn.dataset.action;

  if (action === 'close') { closeModal(); return; }
  if (action === 'menu') { state.menuOpen = !state.menuOpen; render(); return; }
  if (action === 'retry-connect') { await connectSupabase(); return; }

  if (action === 'toggle-dark') {
    const res = toggleColorMode(state.user);
    render();
    toast(`${res.mode === 'dark' ? 'Dark' : 'Light'} mode enabled.`);
    return;
  }

  if (action === 'clear-filters') {
    resetFilters();
    render();
    return;
  }

  if (action === 'copy-credentials') {
    const el = document.getElementById('new-member-creds');
    const text = el?.textContent || '';
    if (text && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text).catch(() => {});
      toast('Member ID & login credentials copied to clipboard.');
    } else {
      toast('Select and copy the credentials box above.');
    }
    return;
  }

  if (action === 'new-dept' && state.user?.role === 'admin_board' && state.data) {
    openModal('Create New Department', renderDepartmentModal({ data: state.data }));
    return;
  }
  if (action === 'new-task' && ['admin_board', 'dept_head'].includes(state.user?.role) && state.data) {
    const preferredDeptId = state.user.role === 'admin_board' && state.dept !== 'all' ? state.dept : '';
    openModal('Assign Department Task', renderCreateTaskModal({ user: state.user, data: state.data, preferredDeptId }));
    return;
  }
  if (action === 'select-all-assignees') {
    const boxes = Array.from(document.querySelectorAll('#task-assignees-box input[name="assignees"]'));
    boxes.slice(0, 8).forEach(cb => { cb.checked = true; });
    if (boxes.length > 8) toast('Selected first 8 members (maximum per batch).');
    return;
  }
  if (action === 'clear-assignees') {
    document.querySelectorAll('#task-assignees-box input[name="assignees"]').forEach(cb => { cb.checked = false; });
    return;
  }
  if (action === 'new-member' && state.user?.role === 'admin_board' && state.data) {
    openModal('Add APU MUN Member Account', renderMemberModal({ data: state.data }));
    return;
  }
  if ((action === 'give-points' || action === 'give-strike') && ['admin_board', 'dept_head'].includes(state.user?.role) && state.data) {
    const type = action === 'give-strike' ? 'strike' : 'points';
    const memberId = actionBtn.dataset.member || '';
    const taskRef = actionBtn.dataset.taskRef || '';
    const returnTaskId = actionBtn.dataset.returnTask || '';
    openModal(
      type === 'strike' ? 'Manually Issue / Clear Strike' : 'Manually Give / Deduct Points',
      renderScoreModal({ type, user: state.user, data: state.data, memberId, taskRef, returnTaskId })
    );
    return;
  }
  if (action === 'add-evidence-row') {
    const list = document.getElementById('evidence-rows');
    if (list && list.children.length < 5) {
      const row = document.createElement('div');
      row.className = 'evidence-row';
      row.innerHTML = `<input type="text" name="linkLabel" placeholder="Label" maxlength="120"><input type="text" inputmode="url" name="linkUrl" placeholder="https://docs.google.com/…" maxlength="2000"><button type="button" class="btn subtle" data-action="remove-evidence-row">Clear</button>`;
      list.appendChild(row);
    } else {
      toast('You can attach up to 5 evidence links.');
    }
    return;
  }
  if (action === 'remove-evidence-row') {
    const row = actionBtn.closest('.evidence-row');
    const list = row?.parentElement;
    if (row && list && list.children.length > 1) row.remove();
    else if (row) row.querySelectorAll('input').forEach(i => { i.value = ''; });
    return;
  }
  if (action === 'logout') {
    closeModal();
    try {
      if (store?.logout) await store.logout();
    } finally {
      if (unsubscribe) { unsubscribe(); unsubscribe = null; }
      state.user = null;
      state.data = null;
      state.error = '';
      render();
    }
    return;
  }
  if (action === 'google') {
    try {
      await store.loginWithGoogle();
    } catch (err) {
      state.error = friendlyError(err);
      render();
    }
  }
});

document.addEventListener('change', e => {
  if (e.target.id === 'dept-filter') {
    state.dept = e.target.value;
    render();
    return;
  }
  if (e.target.id === 'week-filter') {
    state.week = e.target.value;
    render();
    return;
  }
  if (e.target.id === 'task-dept-select') {
    updateAssigneeChecklist(e.target.value);
    return;
  }
  if (e.target.id === 'score-member-select') {
    updateScoreModalForMember(e.target.value);
  }
});

document.addEventListener('input', e => {
  if (e.target.id === 'global-search') {
    state.search = e.target.value;
    if (state.route !== 'tasks') state.route = 'tasks';
    render();
    return;
  }
  if (e.target.id === 'task-search') {
    state.search = e.target.value;
    render();
  }
});

document.addEventListener('submit', async e => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  const kind = form.dataset.form;
  const errEl = form.querySelector('.form-error');
  const msgEl = form.querySelector('.form-message');
  if (errEl) errEl.textContent = '';
  if (msgEl) msgEl.textContent = '';
  const submitBtns = Array.from(form.querySelectorAll('button[type="submit"]'));
  const decision = e.submitter?.value || '';
  submitBtns.forEach(b => { b.disabled = true; });

  try {
    const fd = new FormData(form);

    if (kind === 'auth') {
      const rawLogin = String(fd.get('login') || '').trim();
      const password = String(fd.get('password') || '');
      if (!rawLogin) throw new Error('Enter your club username or email.');
      if (!password) throw new Error('Enter your password.');
      state.error = '';
      await store.login(toLoginEmail(rawLogin), password);
      return;
    }

    if (kind === 'bootstrap-admin') {
      await store.bootstrapFirstAdmin(String(fd.get('name') || '').trim());
      toast('Welcome! You are now the first Admin / Board member.');
      return;
    }

    if (kind === 'quarterly-reset') {
      const confirmText = String(fd.get('confirmText') || '').trim().toUpperCase();
      if (confirmText !== 'RESET') throw new Error('Type RESET in the confirmation box to proceed.');
      const res = await store.quarterlyReset({
        clearTasks: fd.get('clearTasks') === 'on',
        resetPoints: fd.get('resetPoints') === 'on',
        resetStrikes: fd.get('resetStrikes') === 'on'
      });
      form.reset();
      toast(`Quarterly reset complete (${res?.tasksRemoved ?? 0} task(s), ${res?.scoreRecordsRemoved ?? 0} score log(s) cleared).`);
      return;
    }

    if (kind === 'changepass') {
      const pwd = String(fd.get('password') || '');
      if (pwd.length < 8) throw new Error('Choose a password with at least 8 characters.');
      await store.setOwnPassword(pwd);
      form.reset();
      if (msgEl) msgEl.textContent = 'Password updated successfully.';
      toast('Password updated.');
      return;
    }

    if (kind === 'department') {
      const payload = {
        name: fd.get('name'),
        code: fd.get('code'),
        description: fd.get('description'),
        headMemberId: fd.get('headMemberId'),
        color: fd.get('color')
      };
      if (form.dataset.id) {
        await store.updateDepartment(form.dataset.id, payload);
        toast('Department updated.');
      } else {
        await store.createDepartment(payload);
        toast('New department created.');
      }
      closeModal();
      return;
    }

    if (kind === 'remove-dept') {
      await store.removeDepartment(form.dataset.id, { reassignToId: String(fd.get('reassignToId') || '') });
      closeModal();
      toast('Department removed.');
      return;
    }

    if (kind === 'member') {
      const payload = {
        name: fd.get('name'),
        title: fd.get('title'),
        email: toLoginEmail(fd.get('email')),
        role: fd.get('role'),
        departmentId: fd.get('departmentId'),
        color: fd.get('color'),
        active: fd.get('active') === 'true'
      };
      if (form.dataset.id) {
        await store.updateMember(form.dataset.id, payload);
        closeModal();
        toast('Member account updated.');
      } else {
        const pwd = String(fd.get('password') || '').trim();
        if (pwd.length < 8) throw new Error('Set a password with at least 8 characters.');
        const created = await store.createMember(payload, { password: pwd });
        const deptName = state.data?.departments?.find(d => d.id === payload.departmentId)?.name || 'Department';
        openModal('Member Account Created', renderMemberCreatedModal({
          id: created.id,
          name: payload.name,
          loginId: created.loginId || shownId(created.email),
          email: created.email,
          password: pwd,
          role: payload.role,
          departmentName: deptName
        }));
        toast(`Created member ${created.id}.`);
      }
      return;
    }

    if (kind === 'reset-password') {
      const member = state.data?.members?.find(m => m.id === form.dataset.id);
      const pwd = String(fd.get('password') || '').trim();
      const res = await store.resetMemberPassword(form.dataset.id, pwd);
      const deptName = state.data?.departments?.find(d => d.id === member?.departmentId)?.name || 'Department';
      openModal('Password Updated', renderMemberCreatedModal({
        id: member?.id || form.dataset.id,
        name: member?.name || 'Member',
        loginId: res.loginId || shownId(member?.email || ''),
        email: res.email || member?.email || '',
        password: pwd,
        role: member?.role || 'member',
        departmentName: deptName
      }));
      toast('Member password reset.');
      return;
    }

    if (kind === 'create-task') {
      const assigneeIds = Array.from(form.querySelectorAll('input[name="assignees"]:checked')).map(el => el.value);
      const ids = await store.createTasks({
        departmentId: fd.get('departmentId'),
        title: fd.get('title'),
        description: fd.get('description'),
        deadline: fd.get('deadline'),
        priority: fd.get('priority'),
        assigneeIds
      }, { departments: state.data.departments, members: state.data.members });
      closeModal();
      toast(`Assigned ${ids.length} task${ids.length === 1 ? '' : 's'}.`);
      return;
    }

    if (kind === 'edit-task') {
      await store.updateTask(form.dataset.id, {
        title: fd.get('title'),
        description: fd.get('description'),
        deadline: fd.get('deadline'),
        priority: fd.get('priority')
      });
      const returnId = form.dataset.returnTask;
      const updated = returnId && state.data?.tasks.find(t => t.id === returnId);
      if (updated) {
        openModal(updated.title, renderTaskModal({ task: updated, user: state.user, data: state.data }));
      } else {
        closeModal();
      }
      toast('Task updated.');
      return;
    }

    if (kind === 'delete-task') {
      await store.deleteTask(form.dataset.id);
      closeModal();
      toast('Task deleted.');
      return;
    }

    if (kind === 'submit-task') {
      const rows = Array.from(form.querySelectorAll('.evidence-row'));
      const evidenceLinks = rows.map(row => ({
        label: row.querySelector('input[name="linkLabel"]')?.value || '',
        url: row.querySelector('input[name="linkUrl"]')?.value || ''
      })).filter(l => l.label.trim() || l.url.trim());
      const keepBoxes = Array.from(form.querySelectorAll('input[name="keepFileKey"]'));
      const keepFileKeys = keepBoxes.length
        ? keepBoxes.filter(cb => cb.checked).map(cb => cb.value)
        : undefined;
      const files = Array.from(form.elements.files?.files || []);
      await store.updateMemberTaskStatus(form.dataset.id, 'submitted', {
        submissionNotes: fd.get('submissionNotes'),
        evidenceLinks,
        ...(keepFileKeys !== undefined ? { keepFileKeys } : {})
      }, files);
      closeModal();
      toast('Evidence submitted for Department Head verification.');
      return;
    }

    if (kind === 'verify-task') {
      const chosenDecision = decision || 'approved';
      const comment = String(fd.get('comment') || '');
      await store.verifyTask(form.dataset.id, chosenDecision, comment);
      closeModal();
      toast(chosenDecision === 'approved'
        ? 'Task approved. Award points manually if desired.'
        : 'Task rejected with revision feedback.');
      return;
    }

    if (kind === 'score-record') {
      const type = form.dataset.type;
      await store.addScoreRecord({
        type,
        memberId: fd.get('memberId'),
        delta: Number(fd.get('delta')),
        severity: fd.get('severity') || '',
        category: fd.get('category'),
        reason: fd.get('reason'),
        date: fd.get('date'),
        relatedTaskId: fd.get('relatedTaskId') || ''
      });
      const returnId = form.dataset.returnTask;
      const returnTask = returnId && state.data?.tasks.find(t => t.id === returnId);
      if (returnTask) {
        openModal(returnTask.title, renderTaskModal({ task: returnTask, user: state.user, data: state.data }));
      } else {
        closeModal();
      }
      toast(type === 'strike' ? 'Manual strike record saved.' : 'Manual points record saved.');
      return;
    }
  } catch (err) {
    const message = friendlyError(err);
    if (errEl) errEl.textContent = message;
    else toast(message);
  } finally {
    submitBtns.forEach(b => { b.disabled = false; });
  }
});

async function boot() {
  applyTheme(null);
  await connectSupabase();
}

boot();
