'use strict';
const policy = require('./rewards-policy');
const { CHRISTMAS, START } = policy;
const enabled = () => process.env.JT_REWARDS === 'on';
const holiday = () => enabled() && process.env.JT_REWARDS_CHRISTMAS === 'on';
const money = n => {
  const c = Math.round(Number(n) * 100);
  if (n == null || !Number.isSafeInteger(c) || c < 0) throw new RangeError('Invalid amount');
  return c;
};
function day(value) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone:'America/Chicago', year:'numeric', month:'2-digit', day:'2-digit'
  }).formatToParts(new Date(value));
  const p = Object.fromEntries(parts.map(x => [x.type,x.value]));
  return p.year + '-' + p.month + '-' + p.day;
}
function priorYear(date) {
  const y = Number(date.slice(0,4)) - 1;
  return y + (date.endsWith('-02-29') ? '-02-28' : date.slice(4));
}
function campaign(start, end, today) {
  for (const d of [start,end]) {
    if (typeof d !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(d) ||
        new Date(d+'T00:00Z').toISOString().slice(0,10) !== d) throw new RangeError('Invalid date');
  }
  if (start < START || start <= today || end < start) throw new RangeError('Invalid window');
}

// All inputs here are locked shop records. Never accept balances or rates from a browser.
function reconcile(account, orders, windows, today, totals) {
  let balance = 0;
  const ledger = [];
  function qualifying(asOf) {
    const cutoff = priorYear(asOf);
    return ledger.reduce((sum,x) => sum + (x.date > cutoff && x.date <= asOf ? x.spend : 0),0);
  }
  // SQL supplies delivery order, with undelivered reservations last.
  for (const q of orders) {
    const date = day(q.created_at);
    const completed = q.delivered_at && day(q.delivered_at);
    const t = totals(q);
    const refund = money(q.refunds);
    const voided = !!q.cancelled_at || (money(t.total)>0 && refund >= money(t.total));
    const paid = money(Math.max(0,Number(q.paid_amount))) + refund;
    const eligible = q.rewards_allowed === true && !q.disputed && !voided &&
      date >= START && date <= today && completed && completed <= today &&
      paid >= money(t.total) && money(t.total)>0 && !Number(q.written_off);
    const spend = eligible ? Math.max(0,money(t.subtotal)-money(t.discount)-refund) : 0;
    const double = windows.some(w => w.starts <= date && date <= w.ends);
    const earned = spend ? policy.rewardCents({
      account, qualifyingCents:qualifying(completed), netEligibleCents:spend,
      orderDate:date, paidInFull:true, completed:true, excluded:false, doubleRewards:double
    }) : 0;
    const used = !voided && q.benefit === 'redeem' ? q.cents : 0;
    balance += earned - used;
    ledger.push({code:q.code,date:completed,spend,earned,used});
  }
  const spend = qualifying(today);
  return {ledger, balance, spend, tier:policy.tierFor(account,spend)};
}

// Preview only. The shop's ordinary contact list includes quote requests,
// so only a separately confirmed marketing list counts as permission.
function campaignPreview(contacts,suppressed,listId,monthUsed,dayUsed,dailyLimit) {
  const id=Number(listId);
  const configured=Number.isSafeInteger(id) && id>0;
  const blocked=new Set(suppressed.map(r=>String(r.email).trim().toLowerCase()));
  const candidates=new Set();
  const approved=new Set();
  for (const c of contacts) {
    const email=String(c?.email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+[.][^@\s]+$/.test(email)) continue;
    if (c.emailBlacklisted!==false) blocked.add(email);
    candidates.add(email);
    if (configured && Array.isArray(c.listIds) && c.listIds.includes(id)) approved.add(email);
  }
  for (const email of blocked) {
    candidates.delete(email);
    approved.delete(email);
  }
  const room=[monthUsed,dayUsed,dailyLimit].every(n=>Number.isSafeInteger(n) && n>=0)
    ? Math.max(0,Math.min(10000-monthUsed,dailyLimit-dayUsed)) : 0;
  return {configured,contacts:candidates.size,approved:approved.size,batch:Math.min(room,approved.size)};
}

const schema = `
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS rewards_allowed boolean;
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS rewards_closing text;
  CREATE TABLE IF NOT EXISTS jt_members (
    email text PRIMARY KEY, account text NOT NULL, enrolled_at timestamptz DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS jt_members_account ON jt_members(account);
  CREATE TABLE IF NOT EXISTS jt_double (
    starts date NOT NULL, ends date NOT NULL CHECK(ends>=starts), PRIMARY KEY(starts,ends)
  );
  CREATE TABLE IF NOT EXISTS jt_benefits (
    code text PRIMARY KEY REFERENCES quotes(code), account text NOT NULL,
    benefit text NOT NULL CHECK(benefit IN ('redeem','welcome','JTEES25')),
    cents integer NOT NULL CHECK(cents>0), created_at timestamptz DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS jt_history (
    id bigserial PRIMARY KEY, account text NOT NULL, code text NOT NULL,
    spend bigint NOT NULL, earned bigint NOT NULL, used bigint NOT NULL,
    recorded_at timestamptz DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS jt_history_latest ON jt_history(account,code,id DESC);
  CREATE OR REPLACE FUNCTION jt_lock_benefit() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF lower(trim(NEW.email)) IS DISTINCT FROM lower(trim(OLD.email))
       AND EXISTS(SELECT 1 FROM jt_history WHERE code=OLD.code)
    THEN RAISE EXCEPTION 'Review rewards before changing customer'; END IF;
    IF EXISTS(SELECT 1 FROM jt_benefits WHERE code=OLD.code) AND
       (NEW.email,NEW.items,NEW.discount_value,NEW.discount_kind,NEW.promo_code,NEW.rewards_allowed,NEW.rush_pct)
       IS DISTINCT FROM
       (OLD.email,OLD.items,OLD.discount_value,OLD.discount_kind,OLD.promo_code,OLD.rewards_allowed,OLD.rush_pct)
    THEN RAISE EXCEPTION 'Cancel and reissue reward quote before editing'; END IF;
    IF OLD.cancelled_at IS NOT NULL AND NEW.cancelled_at IS NULL AND
       EXISTS(SELECT 1 FROM jt_benefits WHERE code=OLD.code)
    THEN RAISE EXCEPTION 'Reissue cancelled reward quote'; END IF;
    RETURN NEW;
  END $$;
  DROP TRIGGER IF EXISTS jt_lock_benefit ON quotes;
  CREATE TRIGGER jt_lock_benefit BEFORE UPDATE ON quotes FOR EACH ROW EXECUTE FUNCTION jt_lock_benefit();
`;

function service({pool,quoteTotals,quoteWithDiscount,isValidEmail,partners,studioOrders,clock=()=>new Date()}) {
  async function transaction(fn) {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      // One short checkout section across all replicas, including the global holiday cap.
      await db.query('SELECT pg_advisory_xact_lock(6222027)');
      const result = await fn(db,day(clock()));
      await db.query('COMMIT');
      return result;
    } catch (e) {
      await db.query('ROLLBACK');
      throw e;
    } finally { db.release(); }
  }

  async function sync(db,account,today) {
    const type = account.startsWith('business:') ? 'business' : 'retail';
    const {rows:orders} = await db.query(`
      SELECT q.*, b.benefit,b.cents,
        EXISTS(SELECT 1 FROM stripe_disputes d WHERE d.quote_code=q.code AND d.status NOT IN ('won','warning_closed')) disputed,
        GREATEST(0,(SELECT -SUM(p.amount) FROM quote_payments p
          WHERE p.quote_code=q.code AND (p.kind='refund' OR p.ext_ref ~ '^(ch|py)_[A-Za-z0-9_]+:'))) refunds
      FROM quotes q JOIN jt_members m ON m.email=lower(trim(q.email))
      LEFT JOIN jt_benefits b ON b.code=q.code
      WHERE m.account=$1 ORDER BY q.delivered_at NULLS LAST,q.id FOR UPDATE OF q`,[account]);
    const {rows:windows} = await db.query('SELECT starts::text,ends::text FROM jt_double');
    const state = reconcile(type,orders,windows,today,quoteTotals);
    const {rows:last} = await db.query(`SELECT DISTINCT ON(code) code,spend,earned,used FROM jt_history
      WHERE account=$1 ORDER BY code,id DESC`,[account]);
    const previous = new Map(last.map(x=>[x.code,x]));
    for (const line of state.ledger) {
      const old = previous.get(line.code);
      if (!old && !line.spend && !line.used) continue;
      if (old && ['spend','earned','used'].every(k=>Number(old[k])===line[k])) continue;
      await db.query('INSERT INTO jt_history(account,code,spend,earned,used) VALUES($1,$2,$3,$4,$5)',
        [account,line.code,line.spend,line.earned,line.used]);
    }
    return {state,orders,type};
  }

  // Do not keep a SQL lock while another service answers. Recheck the
  // account after acquiring the lock so a reassignment cannot inherit approval.
  async function firstOrderAccount(code,directory) {
    const {rows:[member]}=await pool.query(`SELECT m.account FROM quotes q JOIN jt_members m
      ON m.email=lower(trim(q.email)) WHERE q.code=$1`,[code]);
    const partner=directory?.businesses?.find(b=>'business:'+b.id===member?.account);
    if (!partner || directory.error || partner.status==='removed' || partner.dup_of ||
        !Array.isArray(partner.members) || !partner.members.length) throw new Error('Verify business');
    const addresses=new Set(partner.members.map(m=>String(m.email||'').trim().toLowerCase()));
    for (const address of addresses) {
      if (!isValidEmail(address) || address.length>254) throw new Error('Verify membership');
      const result=await studioOrders(address);
      if (result?.error || !Array.isArray(result?.orders) || result.orders.length>=500 ||
          result.orders.some(o=>o?.paid==null || !/^0+(?:[.]0+)?$/.test(String(o.paid)))) {
        throw new Error('First order unconfirmed');
      }
    }
    const prior=await pool.query(`SELECT 1 FROM quotes WHERE lower(trim(email))=ANY($1::text[])
      AND paid_amount>0 AND cancelled_at IS NULL LIMIT 1`,[[...addresses]]);
    if (prior.rows.length) throw new Error('Existing customer');
    return member.account;
  }

  // A card page can take seconds to create. Only expose it if the quote still
  // matches the price and payment state used to build that page.
  async function attachCheckout(q,session) {
    const result=await pool.query(`UPDATE quotes SET stripe_session=$1
      WHERE id=$2 AND stripe_session IS NULL AND rewards_closing IS NULL AND cancelled_at IS NULL AND requested_items IS NULL
      AND status NOT IN ('held','draft','expired')
      AND (items,discount_kind,discount_value,rush_pct,tax,shipping_fee,delivery_fee,paid_amount,written_off)
      IS NOT DISTINCT FROM ($3::jsonb,$4::text,$5::numeric,$6::numeric,$7::numeric,$8::numeric,
        $9::numeric,$10::numeric,$11::numeric) RETURNING id`,
      [session,q.id,JSON.stringify(q.items),q.discount_kind,q.discount_value,q.rush_pct,q.tax,
       q.shipping_fee,q.delivery_fee,q.paid_amount,q.written_off]);
    return result.rows.length===1;
  }

  async function run({action,code,business,start,end,verified}) {
    // Fetch outside the transaction. A partner outage must never grant a benefit.
    const directory=['business','redeem','welcome'].includes(action) && partners ? await partners() : null;
    const first=action==='welcome' && verified==='yes' ? await firstOrderAccount(code,directory) : null;
    return transaction(async (db,today)=>{
      if (action==='schedule' || action==='unschedule') {
        campaign(start,end,today);
        await db.query(action==='schedule' ?
          'INSERT INTO jt_double VALUES($1,$2) ON CONFLICT DO NOTHING' :
          'DELETE FROM jt_double WHERE starts=$1 AND ends=$2',[start,end]);
        return;
      }
      const {rows:[q]} = await db.query('SELECT *, valid_until < $2::date AS past_due FROM quotes WHERE code=$1 FOR UPDATE',[code,today]);
      const email = String(q?.email || '').trim().toLowerCase();
      if (!isValidEmail(email) || email.length>320) throw new Error('Missing email');
      await db.query('INSERT INTO jt_members(email,account) VALUES($1,$2) ON CONFLICT DO NOTHING',[email,'retail:'+email]);
      let {rows:[{account}]} = await db.query('SELECT account FROM jt_members WHERE email=$1',[email]);
      if (action==='business' || (account.startsWith('business:') && ['welcome','redeem'].includes(action))) {
        const id=action==='business' ? business : account.slice('business:'.length);
        const partner=directory?.businesses?.find(b=>String(b.id)===id);
        if (directory?.error || !partner || partner.status==='removed' || partner.dup_of ||
            !partner.members?.some(m=>String(m.email).trim().toLowerCase()===email) ||
            (action==='welcome' && partner.uses?.some(u=>u.code==='MAIL15'))) throw new Error('Verify partnership');
      }
      if (action==='business') {
        if (!/^[1-9]\d{0,12}$/.test(business) || verified!=='yes' || account.startsWith('business:')) throw new Error('Verify business');
        const {rows} = await db.query(`SELECT 1 FROM jt_benefits WHERE account=$1
          UNION ALL SELECT 1 FROM jt_history WHERE account=$1 LIMIT 1`,[account]);
        if (rows.length) throw new Error('Existing ledger');
        account='business:'+business;
        await db.query('UPDATE jt_members SET account=$1 WHERE email=$2',[account,email]);
      }
      if (action==='allow' || action==='exclude') {
        await db.query('UPDATE quotes SET rewards_allowed=$1 WHERE code=$2',[action==='allow',code]);
      }
      const {state,type,orders} = await sync(db,account,today);
      if (['lookup','allow','exclude','business'].includes(action)) return {...state,account};
      if (q.status==='expired' || q.past_due || day(q.created_at)>today || q.rewards_allowed!==true || q.cancelled_at || q.accepted_at || q.stripe_session || q.rewards_closing ||
          q.requested_items || q.promo_code || Number(q.discount_value) || Number(q.paid_amount) ||
          ['held','draft'].includes(q.status) || q.items.some(i=>i.optional) ||
          orders.some(o=>o.code===code && (o.benefit || o.disputed || Number(o.refunds)))) throw new Error('Unavailable');
      const subtotal=money(quoteTotals(q).subtotal);
      let cents=0;
      if (action===CHRISTMAS.code && holiday() && today>=CHRISTMAS.starts_at &&
          today<=CHRISTMAS.expires && subtotal>=CHRISTMAS.min_order*100) {
        const {rows:[counts]} = await db.query(`SELECT count(*) AS uses,
          count(*) FILTER(WHERE b.account=$1) AS personal FROM jt_benefits b JOIN quotes q USING(code)
          WHERE benefit=$2 AND q.cancelled_at IS NULL`,[account,action]);
        if (!Number(counts.personal) && Number(counts.uses)<CHRISTMAS.max_uses) cents=CHRISTMAS.value*100;
      } else if (verified==='yes' && today>=START && action==='redeem') {
        cents=policy.redemptionLimitCents(subtotal,Math.max(0,state.balance));
      } else if (verified==='yes' && today>=START && action==='welcome' && type==='business' && first===account &&
          !orders.some(o=>!o.cancelled_at && (Number(o.paid_amount)>0 || o.benefit==='welcome'))) {
        cents=policy.firstBusinessDiscountCents(subtotal);
      }
      if (!cents) throw new Error('Unavailable');
      const d={kind:'amt',value:cents/100};
      const t=quoteWithDiscount(q,d);
      const note=action==='redeem'?'Rewards credit':action==='welcome'?'Business welcome':CHRISTMAS.code;
      await db.query(`UPDATE quotes SET discount_kind='amt',discount_value=$2,discount_note=$3,
        subtotal=$4,tax=$5,total=$6,deposit=$7 WHERE code=$1`,[code,d.value,note,t.subtotal,t.tax,t.total,t.deposit]);
      await db.query('INSERT INTO jt_benefits(code,account,benefit,cents) VALUES($1,$2,$3,$4)',[code,account,action,cents]);
      return {...(await sync(db,account,today)).state,account};
    });
  }
  async function sweep() {
    try {
      // Enrollment never adds a marketing subscription or changes an opt-out.
      await pool.query(`INSERT INTO jt_members(email,account)
        SELECT DISTINCT lower(trim(email)), 'retail:'||lower(trim(email)) FROM quotes
        WHERE length(trim(email))<=320 AND trim(email) ~ '^[^[:space:]@]{1,64}@[^[:space:]@]+[.][^[:space:]@]{2,}$'
        AND created_at >= '2026-12-14 00:00 America/Chicago' AND status NOT IN ('draft','held')
        ON CONFLICT DO NOTHING`);
      const {rows}=await pool.query(`SELECT DISTINCT m.account FROM jt_members m
        JOIN quotes q ON lower(trim(q.email))=m.email
        WHERE q.rewards_allowed IS NOT NULL OR EXISTS(SELECT 1 FROM jt_history h WHERE h.account=m.account)`);
      let failures=0;
      for (const {account} of rows) {
        try { await transaction((db,today)=>sync(db,account,today)); }
        catch { failures++; }
      }
      if (failures) throw new Error('Reconciliation incomplete');
    } catch { throw new Error('Rewards sweep incomplete. Review the rewards ledger.'); }
  }
  return {run,sweep,attachCheckout};
}
module.exports={enabled,holiday,day,campaign,campaignPreview,reconcile,schema,service};
