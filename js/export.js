import { CLUB_NAME, TASK_STATUS_LABELS, ROLE_LABELS } from './domain.js';

const FORMULA_PREFIX = /^[\s]*[=+\-@]|^[\t\r\n]/;

export function sanitizeSpreadsheetText(value) {
  const str = String(value ?? '');
  return FORMULA_PREFIX.test(str) ? `'${str}` : str;
}

export function csvCell(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  const safe = sanitizeSpreadsheetText(value);
  return `"${safe.replace(/"/g, '""')}"`;
}

export function toCSV(headers, rows) {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(csvCell).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

export function toJSON(payload) {
  return JSON.stringify(payload, null, 2);
}

export function buildScoreboardExport(scoreboard = []) {
  const headers = [
    'Rank', 'Member', 'Email', 'Role', 'Position', 'Department',
    'Points', 'Strikes', 'Tasks Assigned', 'Tasks Approved', 'Submitted', 'Overdue', 'Standing'
  ];
  const rows = scoreboard.map(r => [
    r.rank,
    r.name,
    r.email,
    ROLE_LABELS[r.role] || r.role,
    r.title || '',
    r.departmentName,
    Number(r.points || 0),
    Number(r.strikes || 0),
    Number(r.tasksAssigned || 0),
    Number(r.tasksApproved || 0),
    Number(r.tasksSubmitted || 0),
    Number(r.tasksOverdue || 0),
    r.standing
  ]);
  return { name: 'Scoreboard', headers, rows };
}

export function buildTasksExport(tasks = [], members = [], departments = []) {
  const deptMap = new Map(departments.map(d => [d.id, d.name]));
  const memberMap = new Map(members.map(m => [m.id, m.name]));
  const headers = [
    'Task ID', 'Department', 'Title', 'Description', 'Responsible Member', 'Assignee Email',
    'Deadline', 'Priority', 'Status', 'Evidence Links', 'Evidence Files',
    'Submission Notes', 'Submitted By', 'Submitted At', 'Verified By', 'Verified At', 'Verification Feedback', 'Week'
  ];
  const rows = tasks.map(t => [
    t.id,
    deptMap.get(t.departmentId) || t.departmentName || '',
    t.title,
    t.description,
    memberMap.get(t.assigneeId) || t.assigneeName || '',
    t.assigneeEmail || '',
    t.deadline || '',
    t.priority || 'medium',
    TASK_STATUS_LABELS[t.status] || t.status,
    (t.evidenceLinks || []).map(l => `${l.label}: ${l.url}`).join(' | '),
    (t.submissionFiles || []).map(f => f.name).join(' | '),
    t.submissionNotes || '',
    t.submittedByName || '',
    t.submittedAt || '',
    t.verifiedByName || '',
    t.verifiedAt || '',
    t.verificationComment || '',
    t.weekKey || ''
  ]);
  return { name: 'Tasks', headers, rows };
}

export function buildScoreLedgerExport(scoreRecords = [], members = [], departments = []) {
  const deptMap = new Map(departments.map(d => [d.id, d.name]));
  const memberMap = new Map(members.map(m => [m.id, m.name]));
  const headers = [
    'Record ID', 'Date', 'Week', 'Member', 'Department', 'Type', 'Delta',
    'Severity', 'Category', 'Reason', 'Related Task ID', 'Recorded By', 'Recorded By Role'
  ];
  const rows = scoreRecords.map(r => [
    r.id,
    r.date,
    r.weekKey || '',
    memberMap.get(r.memberId) || r.memberName || '',
    deptMap.get(r.departmentId) || '',
    r.type === 'strike' ? 'Strike' : 'Points',
    Number(r.delta || 0),
    r.severity || '',
    r.category || '',
    r.reason || '',
    r.relatedTaskId || '',
    r.recordedByName || '',
    ROLE_LABELS[r.recordedByRole] || r.recordedByRole || ''
  ]);
  return { name: 'Points & Strikes Log', headers, rows };
}

export function buildWeeklyExport(weeklyRecords = []) {
  const headers = [
    'Week', 'Member', 'Email', 'Role', 'Department', 'Tasks Assigned', 'In Progress',
    'Submitted', 'Approved', 'Rejected', 'On-Time Approved', 'Overdue',
    'Week Points', 'Week Strikes', 'Total Points', 'Total Strikes', 'Status'
  ];
  const rows = weeklyRecords.map(r => [
    r.weekKey,
    r.memberName,
    r.memberEmail,
    ROLE_LABELS[r.role] || r.role,
    r.departmentName,
    r.tasksAssigned,
    r.tasksInProgress,
    r.tasksSubmitted,
    r.tasksApproved,
    r.tasksRejected,
    r.onTimeApproved,
    r.tasksOverdue,
    r.pointsWeek,
    r.strikesWeek,
    r.totalPoints,
    r.totalStrikes,
    r.contributionStatus
  ]);
  return { name: 'Weekly Contributions', headers, rows };
}

export function buildDepartmentsExport(departments = [], members = []) {
  const memberMap = new Map(members.map(m => [m.id, m.name]));
  const headers = ['Department ID', 'Code', 'Department Name', 'Department Head', 'Member Count', 'Description'];
  const rows = departments.map(d => [
    d.id,
    d.code || '',
    d.name,
    memberMap.get(d.headMemberId) || 'Unassigned',
    members.filter(m => m.departmentId === d.id && m.active !== false).length,
    d.description || ''
  ]);
  return { name: 'Departments', headers, rows };
}

export function buildDatabaseJson({ user, scopeLabel = 'Club-wide', departments = [], members = [], tasks = [], scoreRecords = [], scoreboard = [], weeklyContributions = [] }) {
  return {
    schemaVersion: 'apu-mun-db-v1',
    organization: CLUB_NAME,
    exportedAt: new Date().toISOString(),
    scope: scopeLabel,
    exportedBy: user ? { name: user.name, email: user.email, role: ROLE_LABELS[user.role] || user.role } : null,
    counts: {
      departments: departments.length,
      members: members.length,
      tasks: tasks.length,
      scoreRecords: scoreRecords.length
    },
    scoreboard,
    departments,
    members,
    tasks,
    scoreRecords,
    weeklyContributions
  };
}

export function buildScoreboardJson({ user, scopeLabel = 'Club-wide', scoreboard = [] }) {
  return {
    schemaVersion: 'apu-mun-scoreboard-v1',
    organization: CLUB_NAME,
    exportedAt: new Date().toISOString(),
    scope: scopeLabel,
    exportedBy: user ? { name: user.name, email: user.email, role: ROLE_LABELS[user.role] || user.role } : null,
    scoreboard
  };
}

// --- Zero-dependency OpenXML Excel (.xlsx) Builder ---
const xmlEscape = str => String(str ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

const colLetters = idx => {
  let n = idx + 1, out = '';
  while (n > 0) { const rem = (n - 1) % 26; out = String.fromCharCode(65 + rem) + out; n = Math.floor((n - 1) / 26); }
  return out;
};

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZip(entries) {
  const encoder = new TextEncoder();
  const localParts = [], centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const dataBytes = typeof entry.data === 'string' ? encoder.encode(entry.data) : entry.data;
    const crc = crc32(dataBytes), size = dataBytes.length;
    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true);
    lv.setUint16(12, 0x5421, true); lv.setUint32(14, crc, true); lv.setUint32(18, size, true);
    lv.setUint32(22, size, true); lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    localParts.push(local, dataBytes);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true); cv.setUint16(14, 0x5421, true); cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true); cv.setUint32(24, size, true); cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralParts.push(central);
    offset += local.length + dataBytes.length;
  }
  const centralSize = centralParts.reduce((n, p) => n + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true); ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + centralSize + eocd.length);
  let pos = 0;
  for (const part of localParts) { out.set(part, pos); pos += part.length; }
  for (const part of centralParts) { out.set(part, pos); pos += part.length; }
  out.set(eocd, pos);
  return out;
}

function sheetXml(headers, rows) {
  const allRows = [headers, ...rows];
  const widths = headers.map((h, i) => Math.min(44, Math.max(12, allRows.reduce((m, r) => Math.max(m, String(r[i] ?? '').length), String(h || '').length) + 3)));
  const colsXml = `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`;
  const rowsXml = allRows.map((row, rIdx) => {
    const rowNum = rIdx + 1, isHeader = rIdx === 0;
    const cells = row.map((val, cIdx) => {
      const ref = `${colLetters(cIdx)}${rowNum}`;
      if (!isHeader && typeof val === 'number' && Number.isFinite(val)) return `<c r="${ref}"><v>${val}</v></c>`;
      const text = sanitizeSpreadsheetText(val);
      return `<c r="${ref}" t="inlineStr"${isHeader ? ' s="1"' : ''}><is><t xml:space="preserve">${xmlEscape(text)}</t></is></c>`;
    }).join('');
    return `<row r="${rowNum}">${cells}</row>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${colsXml}<sheetData>${rowsXml}</sheetData></worksheet>`;
}

function sanitizeSheetName(name, used) {
  const clean = String(name || 'Sheet').replace(/[\\/*?:[\]]/g, ' ').trim().slice(0, 31) || 'Sheet';
  let candidate = clean, n = 2;
  while (used.has(candidate.toLowerCase())) { const s = ` ${n++}`; candidate = clean.slice(0, 31 - s.length) + s; }
  used.add(candidate.toLowerCase());
  return candidate;
}

export function buildXlsx(sheets) {
  if (!Array.isArray(sheets) || !sheets.length) throw new Error('At least one worksheet is required.');
  const used = new Set();
  const norm = sheets.map((s, i) => ({ name: sanitizeSheetName(s.name || `Sheet ${i + 1}`, used), headers: s.headers || [], rows: s.rows || [] }));
  return buildZip([
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${norm.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${norm.map((s, i) => `<sheet name="${xmlEscape(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${norm.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${norm.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF123C69"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8F1FA"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="1" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs></styleSheet>` },
    ...norm.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s.headers, s.rows) }))
  ]);
}

export function buildFullWorkbookSheets({ departments = [], members = [], tasks = [], scoreRecords = [], scoreboard = [], weeklyContributions = [] }) {
  return [
    buildScoreboardExport(scoreboard),
    buildTasksExport(tasks, members, departments),
    buildScoreLedgerExport(scoreRecords, members, departments),
    buildWeeklyExport(weeklyContributions),
    buildDepartmentsExport(departments, members)
  ];
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadCSV(filename, headers, rows) {
  triggerDownload(new Blob([toCSV(headers, rows)], { type: 'text/csv;charset=utf-8' }), filename);
}

export function downloadJSON(filename, payload) {
  triggerDownload(new Blob([toJSON(payload)], { type: 'application/json;charset=utf-8' }), filename);
}

export function downloadXlsx(filename, sheets) {
  triggerDownload(new Blob([buildXlsx(sheets)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename);
}
