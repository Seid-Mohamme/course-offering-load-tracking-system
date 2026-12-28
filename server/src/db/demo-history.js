// Invented extension/summer history, only for trying out the priority ranking.
// Remove with: npm run db:demo-history -- --remove
import '../env.js';
import { closePool, q } from './db.js';

await q("DELETE FROM past_loads WHERE note = 'DEMO'");
if (!process.argv.includes('--remove')) {
  const staff = await q("SELECT id FROM staff WHERE status IN ('active','requested') ORDER BY id");
  const terms = [[2018, 1], [2018, 2], [2018, 3]];
  for (const [i, s] of staff.entries()) {
    for (const [j, [y, t]] of terms.entries()) {
      if ((i + j) % 3 === 0) continue;
      await q("INSERT INTO past_loads (staff_id, year, term, load, courses, note) VALUES ($1,$2,$3,$4,1,'DEMO')",
        [s.id, y, t, [4.01, 6.02, 2][(i * 2 + j) % 3]]);
    }
  }
  console.log('Demo history added. It is invented, so remove it before real use.');
} else console.log('Demo history removed.');
await closePool();
