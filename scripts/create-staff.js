// Create a back-office login (run on the server):
//   node scripts/create-staff.js <email> '<password ≥10 chars>' <employee|superadmin> ["Full Name"]
import bcrypt from 'bcryptjs';
import { initDb, q } from '../server/db.js';
import { config } from '../server/config.js';

const [email, password, role, name] = process.argv.slice(2);
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email || '') || (password || '').length < 10 || !['employee', 'superadmin'].includes(role)) {
  console.error("usage: create-staff.js <email> '<password ≥10 chars>' <employee|superadmin> [name]"); process.exit(1);
}
initDb(config.dbPath);
const hash = await bcrypt.hash(password, 11);
const ex = q.get('SELECT id FROM staff WHERE email=?', email.toLowerCase());
if (ex) q.run('UPDATE staff SET password_hash=?, role=?, name=COALESCE(?,name), active=1 WHERE id=?', hash, role, name || null, ex.id);
else q.run('INSERT INTO staff(email,name,password_hash,role,created_at) VALUES(?,?,?,?,?)', email.toLowerCase(), name || null, hash, role, Date.now());
console.log(`${ex ? 'Updated' : 'Created'} ${role}: ${email}`);
