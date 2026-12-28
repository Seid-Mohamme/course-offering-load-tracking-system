// Reads and writes the department's course offering sheet layout (columns B to W).
import ExcelJS from 'exceljs';
import { courseLoad, round2 } from './calc.js';
import { fail } from '../common.js';

const value = (cell) => {
  // a merged block counts once, at its first cell
  if (cell.isMerged && cell.master.address !== cell.address) return null;
  const v = cell.value;
  if (v && typeof v === 'object') return v.result ?? v.richText?.map((t) => t.text).join('') ?? null;
  return v;
};
const str = (cell) => String(value(cell) ?? '').trim();
const number = (cell) => { const n = Number(value(cell)); return Number.isFinite(n) && n > 0 ? n : 0; };
const STATUS = { 'study leave': 'study_leave', 'maternity leave': 'maternity_leave', requested: 'requested' };

export async function parseOffering(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer).catch(() => fail(400, 'This is not a readable .xlsx file'));
  const ws = wb.worksheets[0];
  let start = 0;
  ws.eachRow((row, i) => { if (!start && /^cr\.?\s*hr$/i.test(str(row.getCell('H')))) start = i + 1; });
  if (!start) fail(400, 'Header row with "CrHr" in column H was not found. Use the department course offering layout.');
  const people = [];
  let person = null;
  for (let i = start; i <= ws.rowCount; i++) {
    const c = (col) => ws.getRow(i).getCell(col);
    const rawName = str(c('B'));
    // the course table ends where the batch advisor list starts
    if (/list of|batch advisor/i.test(rawName) || rawName.toLowerCase() === 'no') break;
    if (rawName) {
      const name = rawName.split('(')[0].trim();
      const formula = c('V').formula ?? '';
      person = { name, normal: Number(formula.match(/-\s*(\d+(\.\d+)?)\)*$/)?.[1]) || null,
        status: STATUS[str(c('V')).toLowerCase()] ?? 'active', sheetTotal: null,
        hdp: 0, position: 0, project: 0, batch: 0, qa: 0, courses: [],
        // hours typed into the G. Total formula itself, e.g. "=SUM(T13:T14)+6"
        other: Number((c('U').formula ?? '').match(/\)\s*\+\s*(\d+(\.\d+)?)\s*$/)?.[1] ?? 0) };
      const total = value(c('U'));
      if (typeof total === 'number') person.sheetTotal = round2(total);
      person.unassigned = name.toUpperCase() === 'TBA'; // "TBA" rows are courses without an instructor
      people.push(person);
    }
    if (!person) continue;
    for (const [key, col] of [['hdp', 'O'], ['position', 'P'], ['project', 'Q'], ['batch', 'R'], ['qa', 'S']]) person[key] += number(c(col));
    const title = str(c('C'));
    if (title) {
      person.courses.push({ title, dept: str(c('D')) || 'IT', class_year: number(c('E')) || null, semr: str(c('F')),
        size: number(c('G')) || null, cr_hr: number(c('H')), lec_hr: number(c('I')), lab_hr: number(c('J')), tut_hr: number(c('K')),
        lec_sec: number(c('L')), lab_sec: number(c('M')), tut_sec: number(c('N')) });
    }
  }
  const found = people.filter((p) => !p.unassigned || p.courses.length);
  if (!found.length) fail(400, 'No instructor rows were found');
  return found;
}

const header = (row) => row.eachCell((cell) => {
  cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0C3D8F' } };
  cell.alignment = { wrapText: true, vertical: 'middle' };
});

export async function exportPeriod(period, rows, settings, title, unassigned = []) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Course offering', { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToHeight: 0 } });
  ws.getColumn('A').width = 5; ws.getColumn('B').width = 24; ws.getColumn('C').width = 38; ws.getColumn('D').width = 14;
  for (const col of 'EFGHIJKLMNOPQRSTUV') ws.getColumn(col).width = 8;
  ws.getColumn('W').width = 30;
  ['DIRE DAWA UNIVERSITY INSTITUTE OF TECHNOLOGY', 'SCHOOL OF COMPUTING', 'DEPARTMENT OF INFORMATION TECHNOLOGY', title]
    .forEach((t, i) => { ws.getCell(`B${i + 1}`).value = t; ws.getCell(`B${i + 1}`).font = { bold: true }; });
  ws.getRow(5).values = ['#', 'Name', 'Course Title', "Dep't", 'Class Year', 'Semr', '# Size', 'CrHr', 'Lec hr', 'Lab hr', 'Tut hr',
    'Lec sec', 'Lab sec', 'Tut sec', 'HDP', 'Position', 'Project Advising', 'Batch Advisor', 'QA Committee', 'Sum', 'G. Total', 'O. Load', 'Remark'];
  header(ws.getRow(5));
  ws.getRow(6).values = ['', '', '', '', '', '', '', 'CrHr'];
  let r = 7, n = 0;
  for (const p of rows.filter((x) => x.courses.length || x.total > 0 || x.staff.status !== 'active')) {
    const first = r;
    const list = p.courses.length ? p.courses : [null];
    list.forEach((c, i) => {
      const extra = i === 0 && period.program === 'regular' ? [p.hdp, p.position, p.project, p.batch, p.qa + p.other] : [0, 0, 0, 0, 0];
      if (i === 0) { ws.getCell(`A${r}`).value = ++n; ws.getCell(`B${r}`).value = `${p.staff.title}${p.staff.name}`; }
      if (c) ['title', 'dept', 'class_year', 'semr', 'size', 'cr_hr', 'lec_hr', 'lab_hr', 'tut_hr', 'lec_sec', 'lab_sec', 'tut_sec']
        .forEach((k, j) => { ws.getCell(r, 3 + j).value = c[k]; });
      extra.forEach((v, j) => { if (v) ws.getCell(r, 15 + j).value = v; });
      ws.getCell(`T${r}`).value = { formula: `I${r}*L${r}+J${r}*${settings.labFactor}*M${r}+K${r}*${settings.tutFactor}*N${r}+SUM(O${r}:S${r})`,
        result: round2((c ? courseLoad(c, settings) : 0) + extra.reduce((a, b) => a + b, 0)) };
      r++;
    });
    const overridden = p.adjustment?.override_total != null;
    ws.getCell(`U${first}`).value = overridden ? p.total : { formula: `SUM(T${first}:T${r - 1})`, result: p.total };
    if (period.program === 'regular') {
      ws.getCell(`V${first}`).value = p.staff.status === 'active'
        ? { formula: `MAX(0,U${first}-${p.normal})`, result: p.overload } : p.staff.status.replace('_', ' ');
      ws.getCell(`W${first}`).value = p.note;
    }
    if (r - first > 1) for (const col of 'ABUVW') ws.mergeCells(`${col}${first}:${col}${r - 1}`);
  }
  unassigned.forEach((c, i) => {
    if (i === 0) ws.getCell(`B${r}`).value = 'TBA';
    ['title', 'dept', 'class_year', 'semr', 'size', 'cr_hr', 'lec_hr', 'lab_hr', 'tut_hr', 'lec_sec', 'lab_sec', 'tut_sec']
      .forEach((k, j) => { ws.getCell(r, 3 + j).value = c[k]; });
    r++;
  });
  if (unassigned.length > 1) ws.mergeCells(`B${r - unassigned.length}:B${r - 1}`);
  const pay = wb.addWorksheet('Payment summary');
  pay.columns = [['Staff ID', 12], ['Instructor', 30], ['Total load', 12], ['Payable hours', 14], ['Weeks', 8], ['Rate', 8], ['Gross (Birr)', 16]]
    .map(([h, width]) => ({ header: h, width }));
  header(pay.getRow(1));
  pay.addRows(rows.filter((x) => x.hours > 0).map((x) => [x.staff.staff_no, `${x.staff.title}${x.staff.name}`, x.total, x.hours, x.weeks, x.rate, x.amount]));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
