// Create or promote an account: admin, or a partner (clinic / artist / doctor) for the Clinic Portal.
//   npm run user:create -- <mobile> <password> admin
//   npm run user:create -- <mobile> <password> partner clinic <clinicId>
//   npm run user:create -- <mobile> <password> partner artist <artistId>
//   npm run user:create -- <mobile> <password> partner doctor <doctorId>
import bcrypt from 'bcryptjs';
import { initDb, q } from '../server/db.js';
import { config } from '../server/config.js';
import { normMobile } from '../server/util.js';

const [mobileRaw, password, role = 'customer', kind, id] = process.argv.slice(2);
const mobile = normMobile(mobileRaw);
if (!mobile || !password || password.length < 8) { console.error('usage: <10-digit mobile> <password ≥8 chars> [admin|partner <clinic|artist|doctor> <id>]'); process.exit(1); }
if (!['customer', 'admin', 'partner'].includes(role)) { console.error('role must be admin or partner'); process.exit(1); }
if (role === 'partner' && (!['clinic', 'artist', 'doctor'].includes(kind) || !Number(id))) { console.error('partner needs <clinic|artist|doctor> <id>'); process.exit(1); }
initDb(config.dbPath);
const hash = await bcrypt.hash(password, 11);
const pk = role === 'partner' ? kind : null, pid = role === 'partner' ? Number(id) : null;
const ex = q.get('SELECT id FROM users WHERE mobile=?', mobile);
if (ex) q.run('UPDATE users SET password_hash=?, role=?, partner_kind=?, partner_id=? WHERE id=?', hash, role, pk, pid, ex.id);
else q.run('INSERT INTO users(mobile,password_hash,role,partner_kind,partner_id,created_at) VALUES(?,?,?,?,?,?)', mobile, hash, role, pk, pid, Date.now());
console.log(`${ex ? 'Updated' : 'Created'} ${role} ${mobile}`);
