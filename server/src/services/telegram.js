// Posts the approved offering to a Telegram channel or group. Optional: needs TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID (for example @ddu_soc).
import { q } from '../db/db.js';
import { periodName } from '../common.js';

export const telegramReady = () => !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);

export async function offeringText(period) {
  const rows = await q(`SELECT o.school_dept AS dept, o.class_year, o.title, s.name FROM offerings o LEFT JOIN staff s ON s.id=o.staff_id
    WHERE o.period_id=$1 ORDER BY o.school_dept, o.class_year NULLS LAST, o.title`, [period.id]);
  const out = [`📚 Course offering approved: ${periodName(period)}`];
  for (const d of [...new Set(rows.map((r) => r.dept))]) {
    out.push(`\n${d}`);
    for (const r of rows.filter((x) => x.dept === d)) out.push(`• Year ${r.class_year ?? '-'} · ${r.title}${r.name ? ` — ${r.name}` : ''}`);
  }
  if (process.env.PUBLIC_URL) out.push(`\n${process.env.PUBLIC_URL}`);
  return out.join('\n');
}

/** Returns { sent, error }. Never throws: the approval must not fail because Telegram is unreachable. */
export async function shareOffering(period) {
  if (!telegramReady()) return { sent: false, error: 'Telegram is not set up (TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID)' };
  try {
    const base = process.env.TELEGRAM_API_BASE || 'https://api.telegram.org';
    const text = await offeringText(period);
    const parts = []; let cur = '';
    for (const line of text.split('\n')) { if ((cur + line).length > 3800) { parts.push(cur); cur = ''; } cur += `${line}\n`; }
    parts.push(cur);
    for (const t of parts) {
      const r = await fetch(`${base}/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, text: t, disable_web_page_preview: true }), signal: AbortSignal.timeout(8000) });
      if (!r.ok) return { sent: false, error: `Telegram answered ${r.status}` };
    }
    return { sent: true };
  } catch (e) { return { sent: false, error: e.message }; }
}
