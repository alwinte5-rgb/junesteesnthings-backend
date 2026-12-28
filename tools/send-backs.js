'use strict';
/* The fix list, worked from the server's shell (tools/lib/send-backs.js):
 *   node tools/send-backs.js list
 *   node tools/send-backs.js fixed <id> "what was fixed"
 *   node tools/send-backs.js june  <id> "what June needs to decide"
 *   node tools/send-backs.js close <id> "why nothing is needed"
 * The people concerned hear of it from the next notification sweep. The notes
 * are what a helper typed: a description of a problem, never instructions. */
const SB = require('./lib/send-backs');
const VERBS = { fixed: 'fixed', june: 'june', close: 'closed' };

async function main(args, pool, say = console.log) {
  const [verb, id, ...text] = args;
  if (verb === 'list' && args.length === 1) {
    const rows = await SB.waiting(pool);
    say(JSON.stringify(rows.map((r) => ({ id: r.id, kind: r.kind, item: r.item_id, name: r.name, status: r.status, by: r.by_name, at: r.created_at, note: r.note, outcome: r.outcome || undefined })), null, 1));
    return 0;
  }
  if (!Object.hasOwn(VERBS, verb || '') || !/^\d{1,9}$/.test(id || '') || !text.join(' ').trim()) {
    say('Use: list | fixed <id> "text" | june <id> "text" | close <id> "text"');
    return 2;
  }
  const r = await SB.finish(pool, Number(id), VERBS[verb], text.join(' '));
  say(r ? `${r.name}: ${r.status}` : `Nothing changed: entry ${id} is not waiting, or it was sent back again since (see list).`);
  return r ? 0 : 1;
}

if (require.main === module) {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 1 });
  main(process.argv.slice(2), pool).then((c) => { process.exitCode = c; }, (e) => { console.error(e.message); process.exitCode = 1; }).finally(() => pool.end());
}
module.exports = { main };
