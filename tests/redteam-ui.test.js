import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  toLoginEmail,
  validateEvidenceLinks,
  normalizeEvidenceUrl
} from '../js/domain.js';
import { createTestStore as createDemoStore } from './helpers/test-store.js';
import {
  themes,
  readColorMode,
  resolvedColorMode,
  applyTheme,
  saveTheme,
  saveColorMode,
  toggleColorMode
} from '../js/themes.js';
import { sanitizeSpreadsheetText, toCSV, buildXlsx } from '../js/export.js';
import {
  renderAdminDashboard,
  renderDeptHeadDashboard,
  renderMemberDashboard,
  renderTaskModal,
  renderScoreModal
} from '../js/ui.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function installMockEnvironment({ quotaBytes = 5 * 1024 * 1024, prefersDark = false } = {}) {
  const map = new Map();
  globalThis.localStorage = {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      const s = String(v);
      if (s.length > quotaBytes) {
        const err = new Error('QuotaExceededError: localStorage 5MB limit exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      }
      map.set(k, s);
    },
    removeItem: k => { map.delete(k); },
    clear: () => { map.clear(); }
  };

  const styleMap = new Map();
  globalThis.document = {
    documentElement: {
      dataset: {},
      style: {
        colorScheme: 'light',
        setProperty: (k, v) => { styleMap.set(k, v); },
        getPropertyValue: k => styleMap.get(k) || ''
      }
    }
  };
  globalThis.matchMedia = query => ({
    matches: query.includes('dark') ? prefersDark : false,
    addEventListener: () => {}
  });
  return { storageMap: map, styleMap };
}

function connectAs(store, memberId) {
  const dir = store.getDemoDirectory();
  const m = dir.members.find(x => x.id === memberId);
  assert.ok(m, `Expected member ${memberId}`);
  const user = { uid: `rt-${m.id}`, memberId: m.id, email: m.email, name: m.name, role: m.role, departmentId: m.departmentId };
  let latest = null;
  const unsub = store.subscribe(user, snap => { latest = snap; });
  return { user, getData: () => latest, unsub };
}

test('Static Button Audit: 100% of data-action, data-export, data-form, and custom data-* triggers in UI have handlers in app.js', () => {
  const uiSrc = readFileSync(join(root, 'js', 'ui.js'), 'utf8');
  const appSrc = readFileSync(join(root, 'js', 'app.js'), 'utf8');
  const combinedMarkup = uiSrc + '\n' + appSrc;

  // 1. Every data-action="<name>" must be handled as action === '<name>'
  const actions = new Set([...combinedMarkup.matchAll(/data-action="([a-z0-9-]+)"/g)].map(m => m[1]));
  assert.ok(actions.size >= 15);
  for (const act of actions) {
    const handled = appSrc.includes(`action === '${act}'`) || appSrc.includes(`action === "${act}"`);
    assert.ok(handled, `Unwired data-action="${act}" button found!`);
  }

  // 2. Every data-export="<kind>" must be handled in handleExport()
  const exportsList = new Set([...combinedMarkup.matchAll(/data-export="([a-z0-9-]+)"/g)].map(m => m[1]));
  assert.equal(exportsList.size, 11);
  for (const exp of exportsList) {
    assert.ok(appSrc.includes(`kind === '${exp}'`), `Unwired data-export="${exp}" button found!`);
  }

  // 3. Every data-form="<kind>" must be handled in submit listener
  const forms = new Set([...combinedMarkup.matchAll(/data-form="([a-z0-9-]+)"/g)].map(m => m[1]));
  assert.ok(forms.size >= 10);
  for (const fm of forms) {
    assert.ok(appSrc.includes(`kind === '${fm}'`), `Unwired form[data-form="${fm}"] found!`);
  }

  // 4. Every custom data-* click attribute in ui.js must have closest(...) in app.js
  const customTriggers = [
    'data-nav',
    'data-filter-dept-tasks',
    'data-color-mode-pref',
    'data-select-theme',
    'data-status-tab',
    'data-open-task',
    'data-edit-task',
    'data-delete-task',
    'data-start-task',
    'data-edit-dept',
    'data-remove-dept',
    'data-edit-member',
    'data-reset-password',
    'data-download-file',
    'data-export',
    'data-action'
  ];
  for (const attr of customTriggers) {
    const hasHandler = appSrc.includes(`closest('[${attr}]')`) || appSrc.includes(`closest('button[${attr}]')`);
    assert.ok(hasHandler, `Missing click delegation for [${attr}] in app.js`);
  }

  // 5. Regression guard: click handler must NEVER match bare [data-theme] which exists on <html>
  assert.ok(!appSrc.includes("closest('[data-theme]')"), 'CRITICAL: closest(\'[data-theme]\') matches <html data-theme="..."> and hijacks every click!');
  assert.ok(!appSrc.includes("closest('[data-color-mode]')"), 'CRITICAL: closest(\'[data-color-mode]\') matches <html data-color-mode="...">!');

  // 6. Production hygiene guard: zero demo files or demo UI controls remain
  assert.equal(existsSync(join(root, 'js', 'store.js')), false, 'Demo store js/store.js must be removed in production!');
  assert.ok(!appSrc.includes('try-demo'), 'Demo try-demo button must not exist in production app.js!');
  assert.ok(!appSrc.includes('demo-role'), 'Demo role switcher must not exist in production app.js!');
  const domSrc = readFileSync(join(root, 'js', 'domain.js'), 'utf8');
  assert.ok(!domSrc.includes('createMunSeed'), 'Demo seed data must not exist in production domain.js!');
});

test('Dark Mode & Theme Engine: toggles Light/Dark/System cleanly across all 6 MUN diplomatic palettes', () => {
  const { styleMap } = installMockEnvironment({ prefersDark: true });
  const user = { uid: 'u-1', memberId: 'mem-inderbir' };

  // Default is light
  assert.equal(readColorMode(user), 'light');
  let applied = applyTheme(user);
  assert.equal(applied.mode, 'light');
  assert.equal(globalThis.document.documentElement.dataset.colorMode, 'light');
  assert.equal(styleMap.get('--bg'), themes.diplomatic.background);

  // 1-click toggle switches to dark mode and applies dark palette tokens
  applied = toggleColorMode(user);
  assert.equal(applied.mode, 'dark');
  assert.equal(globalThis.document.documentElement.dataset.colorMode, 'dark');
  assert.equal(globalThis.document.documentElement.style.colorScheme, 'dark');
  assert.equal(styleMap.get('--bg'), themes.diplomatic.darkMode.background);
  assert.equal(styleMap.get('--primary'), themes.diplomatic.darkMode.primary);

  // Test all 6 MUN themes in dark mode
  for (const [key, t] of Object.entries(themes)) {
    const res = saveTheme(user, key);
    assert.equal(res.theme, key);
    assert.equal(res.mode, 'dark');
    assert.equal(styleMap.get('--primary'), t.darkMode.primary);
    assert.equal(styleMap.get('--bg'), t.darkMode.background);
  }

  // System preference follows OS dark media query
  saveColorMode(user, 'system');
  assert.equal(resolvedColorMode(readColorMode(user)), 'dark');

  // Toggle back to light
  applied = toggleColorMode(user);
  assert.equal(applied.mode, 'light');
  assert.equal(globalThis.document.documentElement.dataset.colorMode, 'light');
});

test('Red-Team Auth & Account Guards: blocks blank/malformed usernames, self-lockout, and last-admin demotion', async () => {
  installMockEnvironment();
  const store = createDemoStore();
  const board = connectAs(store, 'mem-inderbir');

  // Blank login must NOT become "@members.apumun.app"
  assert.equal(toLoginEmail(''), '');
  assert.equal(toLoginEmail('   '), '');

  // Rejects malformed usernames & XSS emails
  for (const bad of ['', '   ', 'a', 'bad user', '<script>', '@members.apumun.app', 'user@bad']) {
    await assert.rejects(
      store.createMember({ name: 'Bad User', title: 'Member', email: bad, role: 'member', departmentId: 'dept-finance' }),
      /valid|Username/i
    );
  }

  // Admin cannot deactivate or demote their own active account
  await assert.rejects(
    store.updateMember('mem-inderbir', { active: false }),
    /cannot deactivate your own/i
  );
  await assert.rejects(
    store.updateMember('mem-inderbir', { role: 'member' }),
    /cannot remove Admin \/ Board/i
  );

  // Deactivating the second admin (Alicia) is allowed while Inderbir remains active
  await store.updateMember('mem-alicia', { active: false });
  assert.equal(board.getData().members.find(m => m.id === 'mem-alicia').active, false);

  // Demo login lookup works by username, email, or full name (and ignores inactive accounts)
  assert.equal(store.findDemoMemberByLogin('secgen')?.id, 'mem-inderbir');
  assert.equal(store.findDemoMemberByLogin('head.finance')?.id, 'mem-marcus');
  assert.equal(store.findDemoMemberByLogin('chloe.fin@members.apumun.app')?.id, 'mem-chloe');
  assert.equal(store.findDemoMemberByLogin('deputy.sg'), null); // inactive account rejected!

  board.unsub();
});

test('Red-Team XSS, Prototype Pollution, Formula Injection, and Malicious URL Defense', async () => {
  installMockEnvironment();

  // 1. Prototype pollution defense on corrupted localStorage
  globalThis.localStorage.setItem('apu-mun-demo-v1', '{"__proto__":{"polluted":true},"departments":[{"id":"d1","name":"Test","__proto__":{"polluted":true}}],"members":[]}');
  const store = createDemoStore();
  assert.equal(({}).polluted, undefined);

  const board = connectAs(store, 'mem-inderbir');

  // 2. Bare-domain evidence URLs normalize cleanly, while dangerous schemes are blocked
  assert.equal(normalizeEvidenceUrl('docs.google.com/spreadsheets/d/123'), 'https://docs.google.com/spreadsheets/d/123');
  const validLinks = validateEvidenceLinks([{ label: 'Sheet', url: 'docs.google.com/spreadsheets/d/123' }]);
  assert.equal(validLinks[0].url, 'https://docs.google.com/spreadsheets/d/123');

  for (const evilUrl of ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:msgbox(1)', 'file:///C:/Windows/system.ini']) {
    assert.throws(() => validateEvidenceLinks([{ label: 'Evil', url: evilUrl }]), /http or https/i);
  }

  // 3. XSS payloads in department, member, task, and score fields are 100% HTML-escaped
  const xss = '<img src=x onerror="alert(1)"><script>evil()</script>';
  const deptId = await store.createDepartment({ name: `Dept ${xss}`, code: 'XSS', description: xss });
  const { id: memId } = await store.createMember({ name: `User ${xss}`, title: xss, email: 'xss.tester', role: 'member', departmentId: deptId });
  const [taskId] = await store.createTasks({ departmentId: deptId, title: `Task ${xss}`, description: xss, deadline: '2026-12-25', assigneeIds: [memId] });

  const adminHtml = renderAdminDashboard({ user: board.user, data: board.getData(), state: {} });
  const modalHtml = renderTaskModal({ task: board.getData().tasks.find(t => t.id === taskId), user: board.user, data: board.getData() });
  const scoreModalHtml = renderScoreModal({ type: 'points', user: board.user, data: board.getData(), memberId: memId });
  const allHtml = adminHtml + modalHtml + scoreModalHtml;

  assert.ok(!allHtml.includes('<script>evil()'), 'Raw <script> tag leaked into HTML!');
  assert.ok(!allHtml.includes('<img src=x onerror='), 'Raw unescaped <img> tag leaked into HTML!');
  assert.ok(allHtml.includes('&lt;script&gt;evil()&lt;/script&gt;'));

  // 4. Leading whitespace / newline spreadsheet formula injection defense
  for (const payload of ['=1+1', '  =CMD|calc', '\n+SUM(A1)', '\t@HYPERLINK("http://evil")', ' -2+5']) {
    assert.ok(sanitizeSpreadsheetText(payload).startsWith("'"), `Formula payload not neutralized: ${JSON.stringify(payload)}`);
  }
  const csv = toCSV(['Col'], [['  =EVIL()']]);
  assert.ok(csv.includes('"\'  =EVIL()"'));
  const xlsxBytes = buildXlsx([{ name: 'Audit', headers: ['Col'], rows: [['\n=EVIL()']] }]);
  const xlsxXml = new TextDecoder().decode(xlsxBytes);
  assert.ok(xlsxXml.includes("&apos;\n=EVIL()"));

  board.unsub();
});

test('Red-Team Large File Upload (6 MB PDF) avoids 5 MB localStorage QuotaExceededError and downloads intact', async () => {
  const { storageMap } = installMockEnvironment({ quotaBytes: 5 * 1024 * 1024 });
  const store = createDemoStore();
  const chloe = connectAs(store, 'mem-chloe');

  // Create a 6 MB PDF Blob (exceeds 5 MB localStorage limit!)
  const sixMbBytes = new Uint8Array(6 * 1024 * 1024);
  sixMbBytes.set([0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
  const largePdf = new Blob([sixMbBytes], { type: 'application/pdf' });
  Object.defineProperty(largePdf, 'name', { value: 'apumun-audit-report.pdf' });

  await store.updateMemberTaskStatus('mun-task-4', 'submitted', {
    submissionNotes: 'Attached full 6 MB financial audit PDF.'
  }, [largePdf]);

  // localStorage payload stayed tiny (< 100 KB), well under 5 MB limit!
  const savedJson = storageMap.get('apu-mun-demo-v1') || '';
  assert.ok(savedJson.length < 150 * 1024, `localStorage grew too large: ${savedJson.length} bytes`);

  const updatedTask = chloe.getData().tasks.find(t => t.id === 'mun-task-4');
  assert.equal(updatedTask.status, 'submitted');
  assert.equal(updatedTask.submissionFiles.length, 1);
  assert.equal(updatedTask.submissionFiles[0].name, 'apumun-audit-report.pdf');

  // Download recovers full 6 MB Blob intact
  const downloaded = await store.download(updatedTask.submissionFiles[0]);
  assert.equal(downloaded.size, 6 * 1024 * 1024);

  chloe.unsub();
});

test('Relational Integrity & Task Deletion: department head assignment, member rename/move cascade, and role-checked task delete', async () => {
  installMockEnvironment();
  const store = createDemoStore();
  const board = connectAs(store, 'mem-inderbir');

  // 1. Creating a department with Chloe as head moves Chloe into it and promotes her to dept_head
  const delDeptId = await store.createDepartment({
    name: 'Delegate Affairs',
    code: 'DEL',
    description: 'Delegate hospitality and country allocations',
    headMemberId: 'mem-chloe',
    color: 'teal'
  });
  const chloePromoted = board.getData().members.find(m => m.id === 'mem-chloe');
  assert.equal(chloePromoted.departmentId, delDeptId);
  assert.equal(chloePromoted.role, 'dept_head');
  assert.ok(board.getData().tasks.filter(t => t.assigneeId === 'mem-chloe').every(t => t.departmentId === delDeptId));

  // 2. Renaming a member cascades to tasks and scoreRecords
  await store.updateMember('mem-chloe', { name: 'Chloe Goh-Lim' });
  assert.ok(board.getData().tasks.filter(t => t.assigneeId === 'mem-chloe').every(t => t.assigneeName === 'Chloe Goh-Lim'));
  assert.ok(board.getData().scoreRecords.filter(r => r.memberId === 'mem-chloe').every(r => r.memberName === 'Chloe Goh-Lim'));
  board.unsub();

  // 3. Task deletion: Normal member blocked, Cross-dept Head blocked, Own-dept Head & Board allowed
  const priya = connectAs(store, 'mem-priya');
  await assert.rejects(store.deleteTask('mun-task-7'), /Only Admin \/ Board or this department/i);
  priya.unsub();

  const finHead = connectAs(store, 'mem-marcus');
  await assert.rejects(store.deleteTask('mun-task-7'), /Only Admin \/ Board or this department/i);
  await store.deleteTask('mun-task-2'); // Finance task -> allowed!
  assert.ok(!finHead.getData().tasks.some(t => t.id === 'mun-task-2'));
  finHead.unsub();

  // Verify Dept Head & Member dashboards render cleanly after mutations
  const chloeHead = connectAs(store, 'mem-chloe');
  const headDash = renderDeptHeadDashboard({ user: chloeHead.user, data: chloeHead.getData() });
  assert.ok(headDash.includes('Delegate Affairs'));
  chloeHead.unsub();

  const ethan = connectAs(store, 'mem-ethan');
  const memDash = renderMemberDashboard({ user: ethan.user, data: ethan.getData() });
  assert.ok(memDash.includes('Welcome, Ethan'));
  ethan.unsub();
});

test('Live Production Bundle Event-Bubbling & Google-Disabled Regression Test', async () => {
  const vm = await import('node:vm');
  const bundleCode = readFileSync(join(root, 'js', 'app.bundle.js'), 'utf8');

  const listeners = {};
  const storageMap = new Map();
  let authCb = null;
  let signedInSession = null;

  const appNode = { id: 'app', innerHTML: '' };
  const modalNode = {
    id: 'modal',
    innerHTML: '',
    open: false,
    showModal() { this.open = true; },
    close() { this.open = false; },
    addEventListener() {}
  };
  const toastNode = {
    id: 'toast',
    textContent: '',
    classList: { add() {}, remove() {} }
  };
  const docEl = {
    tagName: 'HTML',
    dataset: {},
    style: { colorScheme: 'light', setProperty() {} }
  };

  function makeNode(tagName, dataset = {}, parent = docEl) {
    return {
      tagName: tagName.toUpperCase(),
      dataset,
      parent,
      matches(sel) {
        const m = sel.match(/^([a-z]*)?\[data-([a-z0-9-]+)\]$/i);
        if (!m) return false;
        const [, tag, attr] = m;
        if (tag && this.tagName !== tag.toUpperCase()) return false;
        const camel = attr.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        return Object.prototype.hasOwnProperty.call(this.dataset, camel);
      },
      closest(sel) {
        let cur = this;
        while (cur) {
          if (typeof cur.matches === 'function' && cur.matches(sel)) return cur;
          cur = cur.parent || null;
        }
        return null;
      }
    };
  }
  docEl.matches = makeNode('HTML', docEl.dataset, null).matches;
  docEl.closest = makeNode('HTML', docEl.dataset, null).closest;

  const mockRows = {
    club_users: [{ auth_uid: 'uid-admin', member_id: 'APUMUN-A6FE24', email: 'inderbirsandhu147@gmail.com', name: 'Inderbir Singh', role: 'admin_board', department_id: 'dept-admin', active: true }],
    departments: [{ id: 'dept-admin', name: 'Admin & Secretariat', code: 'ADMIN', description: 'Board', color: 'navy', head_member_id: 'APUMUN-A6FE24', created_at: '2026-12-08T00:00:00Z', updated_at: '2026-12-08T00:00:00Z' }],
    members: [{ id: 'APUMUN-A6FE24', name: 'Inderbir Singh', email: 'inderbirsandhu147@gmail.com', role: 'admin_board', title: 'Secretary-General', department_id: 'dept-admin', color: 'navy', active: true, points: 0, strikes: 0, created_at: '2026-12-08T00:00:00Z', updated_at: '2026-12-08T00:00:00Z' }],
    tasks: [{ id: 'mun-task-1', department_id: 'dept-admin', department_name: 'Admin & Secretariat', assignee_id: 'APUMUN-A6FE24', assignee_name: 'Inderbir Singh', assignee_email: 'inderbirsandhu147@gmail.com', title: 'APUMUN Opening Charter', description: 'Finalize charter', deadline: '2026-12-20', priority: 'high', status: 'not_started', evidence_links: [], submission_files: [], submission_notes: '', week_key: '2026-W51', history: [], created_at: '2026-12-08T00:00:00Z', updated_at: '2026-12-08T00:00:00Z' }],
    score_records: []
  };

  function mockQuery(table) {
    return {
      select() { return this; },
      eq() { return this; },
      order() { return Promise.resolve({ data: mockRows[table] || [], error: null }); },
      maybeSingle() { return Promise.resolve({ data: mockRows[table]?.[0] || null, error: null }); }
    };
  }

  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    URL,
    Blob,
    Uint8Array,
    DataView,
    TextEncoder,
    TextDecoder,
    Intl,
    Date,
    Math,
    JSON,
    Map,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Promise,
    Error,
    crypto: globalThis.crypto,
    structuredClone: globalThis.structuredClone,
    URLSearchParams,
    fetch: async () => ({ ok: true, json: async () => ({ external: { email: true, google: false } }) }),
    supabase: {
      createClient: () => ({
        auth: {
          onAuthStateChange(fn) { authCb = fn; return { data: { subscription: { unsubscribe() {} } } }; },
          getSession: async () => ({ data: { session: signedInSession } }),
          signInWithPassword: async () => {
            signedInSession = { access_token: 'jwt-1', user: { id: 'uid-admin', email: 'inderbirsandhu147@gmail.com' } };
            if (authCb) authCb('SIGNED_IN', signedInSession);
            return { error: null };
          },
          signOut: async () => { signedInSession = null; if (authCb) authCb('SIGNED_OUT', null); }
        },
        from: table => mockQuery(table),
        channel: () => ({ on() { return this; }, subscribe() { return this; } }),
        removeChannel: async () => {}
      })
    },
    localStorage: {
      getItem: k => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => { storageMap.set(k, String(v)); },
      removeItem: k => { storageMap.delete(k); }
    },
    window: {
      location: { protocol: 'https:', origin: 'https://inderbirsandhu147-spec.github.io', pathname: '/mun-hr-tracker/', search: '' },
      matchMedia: () => ({ matches: false, addEventListener() {} })
    },
    document: {
      documentElement: docEl,
      activeElement: null,
      getElementById: id => ({ app: appNode, modal: modalNode, toast: toastNode }[id] || null),
      querySelectorAll: () => [],
      addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); }
    }
  };
  sandbox.globalThis = sandbox;

  vm.runInNewContext(bundleCode, sandbox);
  await new Promise(r => setTimeout(r, 30));

  // 1. Login screen renders cleanly with Supabase Connected, NO Google button (disabled), and NO Demo buttons
  assert.ok(appNode.innerHTML.includes('Sign in to APU MUN'));
  assert.ok(appNode.innerHTML.includes('Supabase Connected'));
  assert.ok(!appNode.innerHTML.includes('Continue with Google'), 'Google Sign-In must stay hidden when disabled in Supabase!');
  assert.ok(!appNode.innerHTML.includes('Explore APU MUN Demo'), 'Demo button must not exist in production!');

  const dispatchClick = async target => {
    for (const fn of listeners.click || []) await fn({ target });
  };

  // 2. Clicking inside login <input> must NOT trigger theme switch or re-render
  toastNode.textContent = '';
  const prevLoginHtml = appNode.innerHTML;
  await dispatchClick(makeNode('INPUT', {}, makeNode('FORM', {}, docEl)));
  assert.equal(toastNode.textContent, '');
  assert.equal(appNode.innerHTML, prevLoginHtml);

  // 3. Simulate live Supabase login -> Admin Dashboard loads
  signedInSession = { access_token: 'jwt-1', user: { id: 'uid-admin', email: 'inderbirsandhu147@gmail.com' } };
  authCb('SIGNED_IN', signedInSession);
  await new Promise(r => setTimeout(r, 40));
  assert.ok(appNode.innerHTML.includes('Secretariat'));

  // 4. Clicking Dark Mode, Assign Task, Open Task, and Theme Palette all work cleanly
  await dispatchClick(makeNode('BUTTON', { action: 'toggle-dark' }, docEl));
  assert.equal(docEl.dataset.colorMode, 'dark');
  assert.equal(toastNode.textContent, 'Dark mode enabled.');

  await dispatchClick(makeNode('BUTTON', { action: 'new-task' }, docEl));
  assert.equal(modalNode.open, true);
  assert.ok(modalNode.innerHTML.includes('Assign Department Task'));

  modalNode.open = false;
  await dispatchClick(makeNode('BUTTON', { openTask: 'mun-task-1' }, docEl));
  assert.equal(modalNode.open, true);
  assert.ok(modalNode.innerHTML.includes('APUMUN Opening Charter'));

  await dispatchClick(makeNode('BUTTON', { selectTheme: 'geneva' }, docEl));
  assert.equal(docEl.dataset.theme, 'geneva');
  assert.equal(toastNode.textContent, 'Palette switched to Geneva Emerald.');
});
