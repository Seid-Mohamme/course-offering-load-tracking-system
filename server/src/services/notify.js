import { q } from '../db/db.js';

export const toStaff = (staffId, message, link = '', run = q) => staffId &&
  run('INSERT INTO notifications (user_id, message, link) SELECT id, $2, $3 FROM users WHERE staff_id=$1 AND active', [staffId, message, link]);
export const toRole = (role, message, link = '', run = q) =>
  run('INSERT INTO notifications (user_id, message, link) SELECT id, $2, $3 FROM users WHERE role=$1 AND active', [role, message, link]);
export const toDeptHead = (dept, message, link = '', run = q) =>
  run("INSERT INTO notifications (user_id, message, link) SELECT id, $2, $3 FROM users WHERE role='department_head' AND dept_code=$1 AND active", [dept, message, link]);
