import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeScoreboard,
  computeWeeklyContributions
} from '../js/domain.js';
import { createTestStore as createDemoStore } from './helpers/test-store.js';
import {
  sanitizeSpreadsheetText,
  toCSV,
  toJSON,
  buildScoreboardExport,
  buildScoreboardJson,
  buildDatabaseJson,
  buildFullWorkbookSheets,
  buildXlsx
} from '../js/export.js';

function installMockLocalStorage() {
  const map = new Map();
  globalThis.localStorage = {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); },
    clear: () => { map.clear(); }
  };
}

function getScopedData(store, memberId) {
  const dir = store.getDemoDirectory();
  const member = dir.members.find(m => m.id === memberId);
  const user = {
    uid: `export-${member.id}`,
    memberId: member.id,
    email: member.email,
    name: member.name,
    role: member.role,
    departmentId: member.departmentId
  };
  let data = null;
  const unsub = store.subscribe(user, snap => { data = snap; });
  unsub();
  return { user, data };
}

test('CSV export neutralizes spreadsheet formula injection and includes UTF-8 BOM', () => {
  assert.equal(sanitizeSpreadsheetText('=HYPERLINK("http://evil")'), '\'=HYPERLINK("http://evil")');
  assert.equal(sanitizeSpreadsheetText('+cmd|a'), '\'+cmd|a');
  assert.equal(sanitizeSpreadsheetText('-2+3'), '\'-2+3');
  assert.equal(sanitizeSpreadsheetText('@SUM(A1:A2)'), '\'@SUM(A1:A2)');
  assert.equal(sanitizeSpreadsheetText('APU MUN Finance'), 'APU MUN Finance');

  const csv = toCSV(['Name', 'Score', 'Note'], [['=BAD()', 45, 'Quotes "ok"']]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"\'=BAD()",45,"Quotes ""ok"""'));
});

test('Admin / Board Scoreboard & Complete Database CSV + JSON exports contain all 5 departments', () => {
  installMockLocalStorage();
  const store = createDemoStore();
  const { user, data } = getScopedData(store, 'mem-inderbir');

  const scoreboard = computeScoreboard({ members: data.members, departments: data.departments, tasks: data.tasks });
  const weekly = computeWeeklyContributions({ members: data.members, departments: data.departments, tasks: data.tasks, scoreRecords: data.scoreRecords, weekKey: 'all' });

  // Scoreboard CSV
  const sbSheet = buildScoreboardExport(scoreboard);
  const sbCsv = toCSV(sbSheet.headers, sbSheet.rows);
  assert.ok(sbCsv.includes('"Rank","Member","Email","Role"'));
  assert.ok(sbCsv.includes('Finance'));
  assert.ok(sbCsv.includes('PR & Marketing'));
  assert.ok(sbCsv.includes('Admin & Secretariat'));

  // Scoreboard JSON
  const sbJsonStr = toJSON(buildScoreboardJson({ user, scopeLabel: 'All Departments (Full Club)', scoreboard }));
  const sbJson = JSON.parse(sbJsonStr);
  assert.equal(sbJson.schemaVersion, 'apu-mun-scoreboard-v1');
  assert.equal(sbJson.organization, 'Asia Pacific University MUN Club');
  assert.equal(sbJson.scoreboard.length, data.members.length);
  assert.equal(sbJson.scoreboard[0].rank, 1);

  // Complete Database JSON
  const dbJsonStr = toJSON(buildDatabaseJson({
    user,
    scopeLabel: 'All Departments (Full Club)',
    departments: data.departments,
    members: data.members,
    tasks: data.tasks,
    scoreRecords: data.scoreRecords,
    scoreboard,
    weeklyContributions: weekly
  }));
  const dbJson = JSON.parse(dbJsonStr);
  assert.equal(dbJson.schemaVersion, 'apu-mun-db-v1');
  assert.equal(dbJson.counts.departments, 5);
  assert.equal(dbJson.counts.members, data.members.length);
  assert.equal(dbJson.counts.tasks, data.tasks.length);
  assert.equal(dbJson.counts.scoreRecords, data.scoreRecords.length);
  assert.equal(dbJson.weeklyContributions.length, data.members.length);
});

test('Finance Dept Head CSV & JSON exports strictly contain ONLY Finance records (zero cross-department leakage)', () => {
  installMockLocalStorage();
  const store = createDemoStore();
  const { user, data } = getScopedData(store, 'mem-marcus');

  const scoreboard = computeScoreboard({ members: data.members, departments: data.departments, tasks: data.tasks });
  const weekly = computeWeeklyContributions({ members: data.members, departments: data.departments, tasks: data.tasks, scoreRecords: data.scoreRecords, weekKey: 'all' });

  const sbCsv = toCSV(...Object.values(buildScoreboardExport(scoreboard)).slice(1));
  assert.ok(sbCsv.includes('Finance'));
  assert.ok(sbCsv.includes('Chloe Goh'));
  assert.ok(!sbCsv.includes('PR & Marketing'));
  assert.ok(!sbCsv.includes('Priya Nair'));
  assert.ok(!sbCsv.includes('Admin & Secretariat'));

  const dbJson = buildDatabaseJson({
    user,
    scopeLabel: 'Finance Only',
    departments: data.departments,
    members: data.members,
    tasks: data.tasks,
    scoreRecords: data.scoreRecords,
    scoreboard,
    weeklyContributions: weekly
  });
  assert.equal(dbJson.counts.departments, 1);
  assert.ok(dbJson.members.every(m => m.departmentId === 'dept-finance'));
  assert.ok(dbJson.tasks.every(t => t.departmentId === 'dept-finance'));
  assert.ok(dbJson.scoreRecords.every(r => r.departmentId === 'dept-finance'));
});

test('Multi-sheet Excel (.xlsx) export builds a valid OpenXML ZIP archive with all 5 APU MUN sheets', () => {
  installMockLocalStorage();
  const store = createDemoStore();
  const { data } = getScopedData(store, 'mem-inderbir');

  const scoreboard = computeScoreboard({ members: data.members, departments: data.departments, tasks: data.tasks });
  const weekly = computeWeeklyContributions({ members: data.members, departments: data.departments, tasks: data.tasks, scoreRecords: data.scoreRecords, weekKey: 'all' });
  const sheets = buildFullWorkbookSheets({
    departments: data.departments,
    members: data.members,
    tasks: data.tasks,
    scoreRecords: data.scoreRecords,
    scoreboard,
    weeklyContributions: weekly
  });
  assert.equal(sheets.length, 5);

  const bytes = buildXlsx(sheets);
  assert.ok(bytes instanceof Uint8Array);
  assert.ok(bytes.length > 2000);
  // ZIP local header magic PK\x03\x04
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.equal(bytes[2], 0x03);
  assert.equal(bytes[3], 0x04);

  const text = new TextDecoder().decode(bytes);
  assert.ok(text.includes('[Content_Types].xml'));
  assert.ok(text.includes('xl/workbook.xml'));
  assert.ok(text.includes('xl/worksheets/sheet1.xml'));
  assert.ok(text.includes('xl/worksheets/sheet5.xml'));
  assert.ok(text.includes('Scoreboard'));
  assert.ok(text.includes('Points &amp; Strikes Log'));
  assert.ok(text.includes('Departments'));
});
