// Agreements, signatures, grade submission, payment status and the payment package.
import express from 'express';
import { q, one } from '../db/db.js';
import { fail, num, oneOf, text, audit, getSettings, getPeriod, periodName } from '../common.js';
import { head, allow, own } from '../middleware/auth.js';
import { agreementText, agreementsDocx, SIGNERS } from '../services/agreement.js';
import { periodLoads, snapshotFor } from '../services/loads.js';
import { paymentPackage } from '../services/package.js';
import { toStaff, toRole } from '../services/notify.js';

export const agreements = express.Router();
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const DIRECTORS = ['deputy_director', 'director'];
const PRE_DIRECTOR = ['employee', 'dept_head', 'school_dean'];
const signed = (a) => Object.keys(a.signatures).length > 0;

agreements.get('/periods/:id/agreements', async (req, res) => {
  const period = await getPeriod(req.params.id);
  const rows = await periodLoads(period, await getSettings());
  const list = await q(`SELECT a.*, (SELECT json_build_object('id', s.id, 'name', s.file_name, 'at', s.created_at) FROM submissions s
    WHERE s.agreement_id=a.id ORDER BY s.id DESC LIMIT 1) AS submission FROM agreements a WHERE period_id=$1 ORDER BY a.id`, [period.id]);
  res.json(list.filter((a) => req.user.role !== 'instructor' || a.staff_id === req.user.staff_id).map((a) => {
    const now = rows.find((x) => x.staff.id === a.staff_id);
    return { ...a, text: agreementText(a.snapshot), outdated: now.hours !== a.hours || now.amount !== a.amount };
  }));
});
agreements.post('/periods/:id/agreements/generate', head, async (req, res) => {
  const period = await getPeriod(req.params.id);
  const settings = await getSettings();
  const result = { created: 0, updated: 0, skipped: [] };
  for (const row of await periodLoads(period, settings)) {
    const old = await one('SELECT * FROM agreements WHERE period_id=$1 AND staff_id=$2', [period.id, row.staff.id]);
    if (!(row.hours > 0)) {
      if (old && !signed(old)) await q('DELETE FROM agreements WHERE id=$1', [old.id]);
      continue;
    }
    if (row.amount == null) { result.skipped.push(`${row.staff.name}: set academic rank or rate first`); continue; }
    if (period.program !== 'regular' && row.courses.some((c) => !c.start_date)) {
      result.skipped.push(`${row.staff.name}: record the class start date for each course first`); continue;
    }
    const snap = snapshotFor(row, period, settings);
    if (!old) {
      await q('INSERT INTO agreements (period_id,staff_id,snapshot,hours,amount) VALUES ($1,$2,$3,$4,$5)', [period.id, row.staff.id, snap, row.hours, row.amount]);
      result.created++;
    } else if (old.hours !== row.hours || old.amount !== row.amount) {
      if (signed(old)) { result.skipped.push(`${row.staff.name}: already signed, clear signatures to reissue`); continue; }
      await q('UPDATE agreements SET snapshot=$1,hours=$2,amount=$3,version=version+1 WHERE id=$4', [snap, row.hours, row.amount, old.id]);
      result.updated++;
    } else continue;
    await toStaff(row.staff.id, `Your teaching agreement for ${periodName(period)} is ready to sign`, 'agreements');
  }
  await audit(req, 'Generated agreements', result);
  res.json(result);
});

const getAgreement = async (req) => {
  const a = (await one('SELECT * FROM agreements WHERE id=$1', [Number(req.params.id)])) ?? fail(404, 'Agreement not found');
  own(req, a.staff_id);
  return a;
};
// which statuses may follow, and who may set them
const FLOW = {
  awaiting_grades: [], grade_submitted: ['verified', 'returned'], returned: [], verified: ['submitted_to_dsd', 'returned'],
  submitted_to_dsd: ['financial_review', 'returned'], financial_review: ['approved', 'returned'], approved: ['paid', 'returned'], paid: [],
};
const FINANCE_STEPS = ['submitted_to_dsd', 'financial_review', 'approved'];

agreements.patch('/agreements/:id', allow('department_head', 'finance', 'deputy_director', 'director'), async (req, res) => {
  const a = await getAgreement(req);
  const b = req.body;
  const finance = req.user.role === 'finance';
  const director = DIRECTORS.includes(req.user.role);
  if (director && (b.status || b.deduction !== undefined)) fail(403, 'You can only sign');
  if (b.sign) {
    if (finance && b.sign !== 'finance') fail(403, 'Finance can only record the finance signature');
    if (director && b.sign !== req.user.role) fail(403, 'You can only sign for your own post');
    if (!director && DIRECTORS.includes(b.sign)) fail(403, 'Only the Deputy Scientific Director or the Scientific Director signs for that post');
    const key = oneOf(b.sign, SIGNERS.map(([k]) => k), 'signatory');
    if (director && !a.signatures[key] && !PRE_DIRECTOR.every((k) => a.signatures[k])) fail(409, 'The employee, the department head and the school dean must sign first');
    if (a.signatures[key]) delete a.signatures[key]; else a.signatures[key] = new Date().toISOString().slice(0, 10);
    await q("UPDATE agreements SET signatures=$1, snapshot=jsonb_set(snapshot, '{signatures}', $1::jsonb) WHERE id=$2", [a.signatures, a.id]);
    if (a.signatures[key] && PRE_DIRECTOR.every((k) => a.signatures[k]) && !director && !['deputy_director', 'director'].some((k) => a.signatures[k])) {
      const msg = `Agreement of ${a.snapshot.staff.name} for ${periodName(await getPeriod(a.period_id))} is ready for your signature`;
      await toRole('deputy_director', msg, 'agreements'); await toRole('director', msg, 'agreements');
    }
    if (director && a.signatures[key]) await toStaff(a.staff_id, `${SIGNERS.find(([k]) => k === key)[1]} signed your agreement`, 'agreements');
  }
  if (b.status) {
    if (!FLOW[a.payment_status].includes(b.status)) fail(409, 'That step is not allowed from the current status');
    if (finance && !FINANCE_STEPS.includes(a.payment_status)) fail(403, 'Waiting for the department');
    const comment = text(b.comment, 'Comment', { max: 500 });
    if (b.status === 'returned' && !comment) fail(400, 'Write why it is returned');
    if (b.status === 'submitted_to_dsd' && !['employee', 'dept_head', 'school_dean', 'deputy_director', 'director'].every((k) => a.signatures[k]))
      fail(409, 'Employee, Department Head, School Dean, Deputy Scientific Director and Scientific Director must sign first');
    await q('UPDATE agreements SET payment_status=$1, comment=$2 WHERE id=$3', [b.status, comment, a.id]);
    await toStaff(a.staff_id, `Payment status: ${b.status.replaceAll('_', ' ')}${comment ? ` (${comment})` : ''}`, 'agreements');
    if (b.status === 'approved') { const m = `Agreement approved: ${a.snapshot.staff.name}`; await toRole('deputy_director', m, 'agreements'); await toRole('director', m, 'agreements'); }
    if (b.status === 'submitted_to_dsd') await toRole('finance', `Payment package submitted: ${a.snapshot.staff.name}`, 'agreements');
  }
  if (b.deduction !== undefined) {
    const d = num(b.deduction, 'Deduction');
    if (d > a.amount) fail(400, 'Deduction is larger than the gross amount');
    await q('UPDATE agreements SET deduction=$1 WHERE id=$2', [d, a.id]);
  }
  await audit(req, 'Updated agreement', `#${a.id} ${JSON.stringify(b)}`);
  res.json({ ok: true });
});

const sendDocx = async (res, name, list) => {
  res.set({ 'Content-Type': DOCX, 'Content-Disposition': `attachment; filename="${name}.docx"` });
  res.send(await agreementsDocx(list.map((a) => a.snapshot)));
};
agreements.get('/agreements/:id/docx', async (req, res) => sendDocx(res, 'Agreement', [await getAgreement(req)]));
agreements.get('/periods/:id/agreements-docx', async (req, res) => {
  if (req.user.role === 'instructor') fail(403, 'Not allowed');
  const list = await q('SELECT * FROM agreements WHERE period_id=$1 ORDER BY id', [Number(req.params.id)]);
  if (!list.length) fail(404, 'Generate the agreements first');
  await sendDocx(res, 'Agreements', list);
});
agreements.get('/agreements/:id/package', allow('department_head', 'finance', 'school_dean', 'deputy_director', 'director'), async (req, res) => {
  const a = await getAgreement(req);
  if (['awaiting_grades', 'grade_submitted', 'returned'].includes(a.payment_status)) fail(409, 'Verify the grade submission first');
  const file = await one('SELECT * FROM submissions WHERE agreement_id=$1 ORDER BY id DESC LIMIT 1', [a.id]);
  res.set({ 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="Payment package.zip"' });
  res.send(await paymentPackage(a, await getPeriod(a.period_id), file));
});

const TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', DOCX];
agreements.post('/agreements/:id/submission', allow('department_head', 'instructor'), async (req, res) => {
  const a = await getAgreement(req);
  if (!['awaiting_grades', 'grade_submitted', 'returned'].includes(a.payment_status)) fail(409, 'Grades are already verified');
  const { name, mime, data } = req.body;
  oneOf(mime, TYPES, 'file type (use PDF, image, Excel or Word)');
  const buf = Buffer.from(String(data ?? ''), 'base64');
  if (!buf.length || buf.length > 3 * 1024 * 1024) fail(400, 'File must be 3 MB or smaller');
  await q('INSERT INTO submissions (agreement_id,file_name,mime,data) VALUES ($1,$2,$3,$4)',
    [a.id, String(name).replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 120) || 'grades', mime, buf]);
  await q("UPDATE agreements SET payment_status='grade_submitted' WHERE id=$1", [a.id]);
  await toRole('department_head', `Grades submitted by ${a.snapshot.staff.name}`, 'agreements');
  await audit(req, 'Submitted grades', `agreement #${a.id}`);
  res.json({ ok: true });
});
agreements.get('/submissions/:id/file', async (req, res) => {
  const s = (await one('SELECT s.*, a.staff_id FROM submissions s JOIN agreements a ON a.id=s.agreement_id WHERE s.id=$1', [Number(req.params.id)])) ?? fail(404, 'File not found');
  own(req, s.staff_id);
  res.set({ 'Content-Type': s.mime, 'Content-Disposition': `attachment; filename="${encodeURIComponent(s.file_name)}"` });
  res.send(s.data);
});
