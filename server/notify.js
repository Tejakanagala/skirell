import { q } from './db.js';
export function notify(userId, title, body, link = null, dedupe = null) {
  try {
    q.run('INSERT INTO notifications(user_id,title,body,link,created_at,dedupe_key) VALUES(?,?,?,?,?,?)', userId, title, body, link, Date.now(), dedupe);
  } catch (e) {
    if (!/UNIQUE/.test(String(e.message))) throw e; // duplicate dedupe key = already sent
  }
}
