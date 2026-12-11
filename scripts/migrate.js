// npm run migrate -- status | up | down      (down rolls back ONE migration and DROPS its tables – back up first)
import { initDb, db } from '../server/db.js';
import { config } from '../server/config.js';
import { MIGRATIONS, appliedVersions, migrateUp, migrateDown } from '../server/migrations/index.js';
const cmd = process.argv[2] || 'status';
initDb(config.dbPath); // runs pending up-migrations on open
if (cmd === 'status') { const done = appliedVersions(db); for (const m of MIGRATIONS) console.log(`${String(m.version).padStart(3, '0')} ${m.name}  ${done.has(m.version) ? 'applied' : 'PENDING'}`); }
else if (cmd === 'up') console.log('applied:', migrateUp(db));
else if (cmd === 'down') {
  if (process.argv[3] !== '--yes') { console.error('This drops the tables of the latest migration. Re-run with: npm run migrate -- down --yes'); process.exit(1); }
  console.log('rolled back version:', migrateDown(db));
} else { console.error('usage: migrate.js status|up|down --yes'); process.exit(1); }
