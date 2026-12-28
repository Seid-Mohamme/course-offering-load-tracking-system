import express from 'express';
import { q } from '../db/db.js';
import { fail, text, audit } from '../common.js';
import { allow } from '../middleware/auth.js';

export const announcements = express.Router();
const editors = allow('committee', 'department_head');

announcements.get('/announcements', editors, async (req, res) => res.json(await q('SELECT * FROM announcements ORDER BY pinned DESC, published_on DESC, id DESC')));
announcements.post('/announcements', editors, async (req, res) => {
  const title = text(req.body.title, 'Title', { required: true, max: 140 });
  const body = text(req.body.body, 'Text', { max: 1200 });
  await q('INSERT INTO announcements (title, body, pinned, created_by) VALUES ($1,$2,$3,$4)', [title, body, req.body.pinned === true || req.body.pinned === 'true', req.user.username]);
  await audit(req, 'Published announcement', title);
  res.json({ ok: true });
});
announcements.delete('/announcements/:id', editors, async (req, res) => {
  const [gone] = await q('DELETE FROM announcements WHERE id=$1 RETURNING title', [Number(req.params.id)]);
  if (!gone) fail(404, 'Announcement not found');
  await audit(req, 'Deleted announcement', gone.title);
  res.json({ ok: true });
});
