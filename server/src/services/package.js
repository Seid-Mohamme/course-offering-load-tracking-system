// Payment submission package: summary, agreement and grade evidence in one ZIP.
import JSZip from 'jszip';
import { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType } from 'docx';
import { agreementsDocx } from './agreement.js';
import { periodName } from '../common.js';

const P = (t, bold) => new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: String(t), bold, font: 'Times New Roman', size: 22 })] });

function summaryDocx(a, period, file) {
  const s = a.snapshot;
  const rows = [
    ['Instructor', `${s.staff.title}${s.staff.name}`], ['Staff ID', s.staff.staff_no], ['Academic rank', s.staff.rank ?? ''],
    ['Department', 'Information Technology'], ['Teaching period', periodName(period)],
    ['Courses', s.courses.map((c) => `${c.title} (${c.cr_hr} CrHr${c.start_date ? `, started ${c.start_date}` : ''})`).join('; ')],
    ['Eligible hours', a.hours], ['Weeks', s.weeks], ['Approved rate (Birr)', s.rate], ['Gross payment (Birr)', a.amount.toFixed(2)],
    ['Deductions (Birr)', a.deduction.toFixed(2)], ['Net payment (Birr)', (a.amount - a.deduction).toFixed(2)],
    ['Agreement reference', `AG-${a.id} version ${a.version}`],
    ['Signatures recorded', Object.entries(a.signatures).map(([k, d]) => `${k.replace('_', ' ')} (${d})`).join(', ') || 'none'],
    ['Grade evidence', `${file.file_name}, verified`],
  ];
  return Packer.toBuffer(new Document({ sections: [{ children: [
    P('Dire Dawa University Institute of Technology, School of Computing', true), P('Payment Summary', true),
    new Table({ width: { size: 9000, type: WidthType.DXA }, columnWidths: [3000, 6000], rows: rows.map(([k, v]) => new TableRow({
      children: [new TableCell({ children: [P(k, true)] }), new TableCell({ children: [P(v)] })] })) }),
    P(''), P('Verified by Department Head: ______________________   Date: __________'),
  ] }] }));
}

export async function paymentPackage(agreement, period, file) {
  const zip = new JSZip();
  zip.file('1 Payment summary.docx', await summaryDocx(agreement, period, file));
  zip.file('2 Teaching agreement.docx', await agreementsDocx([{ ...agreement.snapshot, signatures: agreement.signatures }]));
  zip.file(`3 Grade evidence - ${file.file_name}`, file.data);
  return zip.generateAsync({ type: 'nodebuffer' });
}
