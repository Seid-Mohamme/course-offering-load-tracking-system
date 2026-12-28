import { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType } from 'docx';

export const TERM_NAMES = { 1: 'First Semester', 2: 'Second Semester', 3: 'Summer' };
const gc = (p) => { const y = p.year + (p.term === 3 ? 8 : 7); return p.term === 3 ? String(y) : `${y}/${String(y + 1).slice(2)}`; };
const birr = (v) => typeof v === 'string' ? v : Number(v).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 });

const KIND = {
  regular: { title: 'Contract Agreement for Overloaded Academic Staff', role: 'overloaded lecturer', hours: 'overload hours', pay: 'overload' },
  extension: { title: 'Contract Agreement for Extension Teaching Academic Staff', role: 'extension program lecturer', hours: 'extension teaching hours', pay: 'extension teaching' },
  summer: { title: 'Contract Agreement for Summer Teaching Academic Staff', role: 'summer program lecturer', hours: 'summer teaching hours', pay: 'summer teaching' },
};
export const SIGNERS = [
  ['employee', 'Employee'], ['dept_head', 'Department Head'], ['school_dean', 'School Dean'],
  ['deputy_director', 'Deputy Scientific Director/ DDUIOT'], ['director', 'Scientific Director/ DDUIOT'],
  ['finance', 'Division of Budget and Finance'],
];

/** The wording follows the 2019 first semester overload agreement. */
export function agreementText({ staff, period, hours, weeks, rate, amount }) {
  const k = KIND[period.program];
  const name = `${staff.title}${staff.name}`;
  return {
    heading: ['Dire Dawa University', 'Institute of Technology', k.title, '(To be filled in triplicate)'],
    to: [`To: ${name}`, `Dear: ${name}`],
    body: [
      `Dire Dawa Institute of Technology is pleased to have you as ${k.role} in the Institute of Technology for the ${TERM_NAMES[period.term]} of ${gc(period)} academic year.`,
      `The total ${k.hours} will be ${hours} as it is attached to this letter.`,
      `The Institute will pay you the amount for the ${k.pay} (${hours}*${weeks}*${rate}) that is ${birr(amount)} Birr subject to income tax deduction, the pay shall in principle, be computed at the rate of ${rate} Birr per lecture hour that you have actually taught in the Institute. The Institute shall not be obliged to make any payments where for any reason classes are interrupted and the semester cannot be completed.`,
    ],
  };
}

const P = (text, o = {}) => new Paragraph({ alignment: o.align, spacing: { after: o.after ?? 160 }, pageBreakBefore: o.breakBefore,
  children: [new TextRun({ text, bold: o.bold, size: o.size ?? 22, font: 'Times New Roman' })] });
const cell = (text, bold) => new TableCell({ margins: { left: 80, right: 80 }, children: [P(String(text), { bold, size: 18, after: 0 })] });

function letter(snap, first) {
  const t = agreementText(snap);
  const out = t.heading.map((h, i) => P(h, { bold: i < 3, align: AlignmentType.CENTER, size: i < 3 ? 26 : 20, after: 80, breakBefore: i === 0 && !first }));
  out.push(...t.to.map((x) => P(x, { bold: true })), ...t.body.map((x) => P(x, { align: AlignmentType.JUSTIFIED })));
  for (const [key, label] of SIGNERS) {
    out.push(P(`_________________     _________________     _____________`, { after: 0 }));
    out.push(P(`${label} Signature Date${snap.signatures?.[key] ? `   (recorded as signed ${snap.signatures[key]})` : ''}`, { size: 20 }));
  }
  // Attachment referred to by the letter
  out.push(P(`Attachment: course load of ${snap.staff.title}${snap.staff.name}`, { bold: true, breakBefore: true }));
  const rows = [['Course', "Dep't", 'Year', 'Cr.Hr', 'Load'], ...snap.courses.map((c) => [c.title, c.dept, c.class_year ?? '', c.cr_hr, c.load]), ...snap.summary];
  out.push(new Table({ width: { size: 9000, type: WidthType.DXA }, columnWidths: [4400, 2200, 700, 800, 900],
    rows: rows.map((r, i) => new TableRow({ children: [0, 1, 2, 3, 4].map((j) =>
      cell(r.length === 2 ? (j === 0 ? r[0] : j === 4 ? r[1] : '') : r[j], i === 0)) })) }));
  return out;
}

export const agreementsDocx = (snapshots) => Packer.toBuffer(new Document({
  sections: [{ properties: { page: { size: { width: 11906, height: 16838 } } }, children: snapshots.flatMap((s, i) => letter(s, i === 0)) }],
}));
