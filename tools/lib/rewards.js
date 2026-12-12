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
  // A personal purchase keeps its original earning rules after a transfer.
  // It cannot change the business rate on an earlier or subsequent order.
  const personal=new Map();
  function qualifying(asOf,group) {
    const cutoff = priorYear(asOf);
    return ledger.reduce((sum,x) => sum + (personal.get(x.code)===group && x.date > cutoff && x.date <= asOf ? x.spend : 0),0);
  }
  // SQL supplies delivery order, with undelivered reservations last.
  for (const q of orders) {
    const date = day(q.created_at);
    const completed = q.delivered_at && day(q.delivered_at);
    const t = totals(q);
    const refund = money(q.refunds);
    const voided = !!q.cancelled_at || (money(t.total)>0 && refund >= money(t.total));
    const paid = q.ref ? q.paid : money(Math.max(0,Number(q.paid_amount))) + refund;
    const eligible = q.rewards_allowed === true && !q.disputed && !voided &&
      date >= START && date <= today && completed && completed <= today &&
      paid >= money(t.total) && money(t.total)>0 && !Number(q.written_off);
    const spend = eligible ? Math.max(0,money(t.subtotal)-money(t.discount)-refund) : 0;
    const double = windows.some(w => w.starts <= date && date <= w.ends);
    if (q.personal_email) personal.set(q.code,q.personal_email);
    const earned = spend ? policy.rewardCents({
      account:q.personal_email?'retail':account, qualifyingCents:qualifying(completed,personal.get(q.code)), netEligibleCents:spend,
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
  ALTER TABLE jt_members ADD COLUMN IF NOT EXISTS paused boolean NOT NULL DEFAULT false;
  CREATE TABLE IF NOT EXISTS jt_studio_rewards (
    ref uuid PRIMARY KEY, email text NOT NULL REFERENCES jt_members(email),account text NOT NULL,
    order_id integer UNIQUE,benefit text NOT NULL,cents integer NOT NULL,net integer NOT NULL,total integer NOT NULL,
    paid integer NOT NULL DEFAULT 0,refunded integer NOT NULL DEFAULT 0,eligible boolean DEFAULT true,
    created_at timestamptz NOT NULL, delivered_at timestamptz,cancelled_at timestamptz,checked_at timestamptz
  );
  -- NULL is also the safe default for reservations from the older checkout.
  ALTER TABLE jt_studio_rewards ADD COLUMN IF NOT EXISTS claim_by timestamptz;
  CREATE INDEX IF NOT EXISTS jt_studio_claim_by ON jt_studio_rewards(claim_by)
    WHERE claim_by IS NOT NULL AND cancelled_at IS NULL;
  CREATE TABLE IF NOT EXISTS jt_studio_cursor(id integer PRIMARY KEY,last_id integer NOT NULL);
  INSERT INTO jt_studio_cursor VALUES(1,0) ON CONFLICT DO NOTHING;
  CREATE INDEX IF NOT EXISTS jt_studio_account ON jt_studio_rewards(account);
  CREATE INDEX IF NOT EXISTS jt_members_account ON jt_members(account);
  CREATE TABLE IF NOT EXISTS jt_double (
    starts date NOT NULL, ends date NOT NULL CHECK(ends>=starts), PRIMARY KEY(starts,ends)
  );
  CREATE TABLE IF NOT EXISTS jt_benefits (
    code text PRIMARY KEY REFERENCES quotes(code), account text NOT NULL,
    benefit text NOT NULL CHECK(benefit IN ('redeem','welcome','JTEES25')),
    cents integer NOT NULL CHECK(cents>0), created_at timestamptz DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS jt_notice_state (
    email text PRIMARY KEY REFERENCES jt_members(email), account text NOT NULL,
    tier text NOT NULL, last_month text, draft_day date, draft jsonb
  );
  CREATE TABLE IF NOT EXISTS jt_personal_orders (
    code text PRIMARY KEY, email text NOT NULL REFERENCES jt_members(email)
  );
  CREATE TABLE IF NOT EXISTS jt_history (
    id bigserial PRIMARY KEY, account text NOT NULL, code text NOT NULL,
    spend bigint NOT NULL, earned bigint NOT NULL, used bigint NOT NULL,
    recorded_at timestamptz DEFAULT now()
  );
  ALTER TABLE jt_history ADD COLUMN IF NOT EXISTS completed date;
  CREATE TABLE IF NOT EXISTS jt_reward_events (
    request_id uuid PRIMARY KEY, account text NOT NULL, email text NOT NULL,
    action text NOT NULL, reason text NOT NULL, delta integer NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
  );
  CREATE INDEX IF NOT EXISTS jt_events_account ON jt_reward_events(account);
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

function service({pool,quoteTotals,quoteWithDiscount,isValidEmail,partners,studioOrders,studioFeed,clock=()=>new Date()}) {
  async function transaction(fn) {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      // One short checkout section across all replicas, including the global holiday cap.
      await db.query('SELECT pg_advisory_xact_lock(6222027)');
      // A preflight cannot be used to create an order until claim succeeds.
      // A claimed reservation never expires on a timer.
      await db.query(`UPDATE jt_studio_rewards SET cancelled_at=$1
        WHERE claim_by IS NOT NULL AND claim_by <= $1 AND order_id IS NULL
        AND cancelled_at IS NULL`,[clock()]);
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
    const {rows:online}=await db.query(`SELECT s.*, 'studio-'||s.ref::text AS code,
      (s.paid-s.refunded)/100.0 AS paid_amount,s.refunded/100.0 AS refunds,s.eligible AS rewards_allowed,
      EXISTS(SELECT 1 FROM stripe_disputes d WHERE d.order_ref=s.order_id::text
        AND d.status NOT IN ('won','warning_closed')) AS disputed
      FROM jt_studio_rewards s WHERE s.account=$1 ORDER BY s.created_at,s.ref`,[account]);
    orders.push(...online);
    if (type==='business') {
      const {rows}=await db.query(`SELECT p.code,p.email FROM jt_personal_orders p
        JOIN jt_members m USING(email) WHERE m.account=$1`,[account]);
      const prior=new Map(rows.map(p=>[p.code,p.email]));
      for (const o of orders) o.personal_email=prior.get(o.code);
    }
    orders.sort((a,b)=>(a.delivered_at ? +new Date(a.delivered_at) : Infinity)-
      (b.delivered_at ? +new Date(b.delivered_at) : Infinity));
    const {rows:windows} = await db.query('SELECT starts::text,ends::text FROM jt_double');
    const state = reconcile(type,orders,windows,today,q=>q.ref ?
      {subtotal:q.net/100,discount:0,total:q.total/100} : quoteTotals(q));
    const {rows:last} = await db.query(`SELECT DISTINCT ON(code) code,spend,earned,used,completed::text FROM jt_history
      WHERE account=$1 ORDER BY code,id DESC`,[account]);
    const previous = new Map(last.map(x=>[x.code,x]));
    for (const line of state.ledger) {
      const old = previous.get(line.code);
      if (!old && !line.spend && !line.used) continue;
      if (old && old.completed===(line.date||null) && ['spend','earned','used'].every(k=>Number(old[k])===line[k])) continue;
      await db.query('INSERT INTO jt_history(account,code,spend,earned,used,completed) VALUES($1,$2,$3,$4,$5,$6)',
        [account,line.code,line.spend,line.earned,line.used,line.date||null]);
    }
    const {rows:[events]}=await db.query('SELECT COALESCE(sum(delta),0) AS net FROM jt_reward_events WHERE account=$1',[account]);
    state.balance+=Number(events.net);
    return {state,orders,type};
  }

  // Do not keep a SQL lock while another service answers. Recheck the
  // account after acquiring the lock so a reassignment cannot inherit approval.
  async function member(db,email,create=true) {
    if (!isValidEmail(email) || email.length>254) throw new Error('Invalid member');
    if (create) await db.query('INSERT INTO jt_members(email,account) VALUES($1,$2) ON CONFLICT DO NOTHING',[email,'retail:'+email]);
    const {rows:[m]}=await db.query('SELECT account,paused FROM jt_members WHERE email=$1',[email]);
    return m;
  }

  async function holidayAvailable(db,account,today,subtotal) {
    if (!holiday() || today<CHRISTMAS.starts_at || today>CHRISTMAS.expires || subtotal<CHRISTMAS.min_order*100) return false;
    const {rows:[r]}=await db.query(`SELECT count(*) AS uses,count(*) FILTER(WHERE account=$1) AS personal FROM (
      SELECT b.account FROM jt_benefits b JOIN quotes q USING(code) WHERE b.benefit=$2 AND q.cancelled_at IS NULL
      UNION ALL SELECT account FROM jt_studio_rewards WHERE benefit=$2 AND cancelled_at IS NULL
    ) active`,[account,CHRISTMAS.code]);
    return !Number(r.personal) && Number(r.uses)<CHRISTMAS.max_uses;
  }

  // Only the authenticated designer server supplies identity. A customer
  // response deliberately contains neither capability URLs nor order codes.
  async function profile({email,business,owner=false,action='view',verified,order,requestId,account,amount,reason,direction,transfer}) {
    email=String(email||'').trim().toLowerCase();
    let match;
    if (action==='match') {
      if (!owner || typeof order!=='string' || !/^[1-9]\d{0,9}$/.test(order)) throw new Error('Invalid order');
      const batch=await studioFeed({ids:order});
      if (!Array.isArray(batch) || batch.length!==1 || batch[0]?.id!==Number(order) ||
          batch[0].meta?.email!==email || !batch[0].meta.ref) throw new Error('Order unavailable');
      match=batch[0];
    }
    const directory=owner && action==='link' ? await partners() : null;
    return transaction(async(db,today)=>{
      if (!owner && !isValidEmail(email)) throw new Error('Invalid identity');
      const m=await member(db,email,!owner || action==='enroll');
      if (!m) {
        if (match || action==='adjust') throw new Error('Account unavailable');
        return null;
      }
      if (match) {
        const pending=await db.query(`SELECT 1 FROM jt_studio_rewards WHERE ref=$1 AND email=$2 AND account=$3
          AND order_id IS NULL AND cancelled_at IS NULL AND claim_by IS NULL FOR UPDATE`,[match.meta.ref,email,m.account]);
        if (!pending.rows.length) throw new Error('No pending match');
        await applyStudioOrders(db,[match]);
      }
      if (owner && action==='link') {
        const partner=directory?.businesses?.find(b=>String(b.id)===business);
        if (!partner || directory.error || partner.dup_of || partner.status!=='active' || verified!=='yes' ||
            !partner.members?.some(x=>String(x.email).trim().toLowerCase()===email)) throw new Error('Verify membership');
        await link(db,m.account,email,business,today,transfer==='yes');
        m.account='business:'+business;
      }
      if (owner && ['pause','resume'].includes(action)) {
        m.paused=action==='pause';
        await db.query('UPDATE jt_members SET paused=$1 WHERE email=$2',[m.paused,email]);
      }
      if (owner && ['include','exclude'].includes(action)) {
        const r=await db.query('UPDATE jt_studio_rewards SET eligible=$1 WHERE email=$2 AND order_id=$3 RETURNING ref',
          [action==='include',email,order]);
        if (!r.rows.length) throw new Error('Order unavailable');
      }
      const shared=m.account.startsWith('business:');
      if (!owner && shared && m.account!=='business:'+business) throw new Error('Membership changed');
      const {state,orders,type}=await sync(db,m.account,today);
      const next=policy.TIERS[type].find(t=>t.minimum>state.spend);
      const info={shared,paused:m.paused,tier:state.tier.name,rate:state.tier.rate,
        balance:state.balance,spend:state.spend,next:next?.name||null,
        remaining:next ? next.minimum-state.spend : 0,
        activity:state.ledger.filter(x=>x.used || x.spend).slice(-8).reverse()
          .map(({date,earned,used})=>({date,earned,used}))};
      if (owner) {
        if (action==='adjust') {
          if (verified!=='yes' || account!==m.account || typeof amount!=='string' ||
              !/^\d{1,7}(?:[.]\d{1,2})?$/.test(amount) || !money(amount) ||
              !['credit','debit'].includes(direction) || typeof reason!=='string' ||
              !reason.trim() || reason.length>300 || typeof requestId!=='string' ||
              !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(requestId))
            throw new Error('Invalid adjustment');
          const delta=money(amount)*(direction==='credit'?1:-1);
          const result=await db.query(`INSERT INTO jt_reward_events(request_id,account,email,action,reason,delta)
            VALUES($1,$2,$3,'adjust',$4,$5) ON CONFLICT DO NOTHING RETURNING delta`,
            [requestId,m.account,email,reason.trim(),delta]);
          if (!result.rows.length) {
            const prior=await db.query(`SELECT 1 FROM jt_reward_events WHERE request_id=$1 AND account=$2
              AND email=$3 AND reason=$4 AND delta=$5 AND action='adjust'`,[requestId,m.account,email,reason.trim(),delta]);
            if (!prior.rows.length) throw new Error('Request already used');
          } else {
            if (delta<0 && state.balance+delta<0) throw new Error('Insufficient credit');
            info.balance+=delta;
          }
        } else if (['pause','resume','include','exclude','enroll','match'].includes(action)) {
          await db.query('INSERT INTO jt_reward_events(request_id,account,email,action,reason,delta) VALUES($1,$2,$3,$4,$5,0)',
            [require('node:crypto').randomUUID(),m.account,email,action,order?'Studio '+order:'']);
        }
        info.requestId=require('node:crypto').randomUUID();
        info.history=(await db.query(`SELECT recorded_at,code AS label,
            earned-used-lag(earned-used,1,0) OVER(PARTITION BY code ORDER BY id) AS delta
          FROM jt_history WHERE account=$1
          UNION ALL SELECT recorded_at,action||' · '||email||' '||reason,delta FROM jt_reward_events
          WHERE account=$1 ORDER BY recorded_at DESC`,[m.account])).rows;
        info.account=m.account;
        info.pending=orders.filter(o=>o.ref && !o.order_id && !o.cancelled_at && o.email===email).length;
        const byCode=new Map(state.ledger.map(l=>[l.code,l]));
        info.orders=orders.filter(o=>(!o.ref || o.order_id) && String(o.email).trim().toLowerCase()===email && !o.cancelled_at)
          .reverse().map(o=>({code:o.code,studio:o.order_id,eligible:o.rewards_allowed,
            earned:byCode.get(o.code).earned,used:byCode.get(o.code).used,
            open:!o.benefit && !o.accepted_at && !Number(o.paid_amount) && !Number(o.discount_value)}));
      }
      return info;
    });
  }

  async function link(db,account,email,business,today,transfer=false) {
    if (!/^[1-9]\d{0,12}$/.test(business) || account!=='retail:'+email) throw new Error('Invalid business');
    const target='business:'+business;
    const {orders,state}=await sync(db,account,today);
    const existing=await db.query(`SELECT 1 FROM jt_benefits WHERE account=$1
      UNION ALL SELECT 1 FROM jt_reward_events WHERE account=$1 AND delta<>0
      UNION ALL SELECT 1 FROM jt_history WHERE account=$1
      UNION ALL SELECT 1 FROM jt_studio_rewards WHERE account=$1 AND cancelled_at IS NULL LIMIT 1`,[account]);
    if (existing.rows.length && !transfer) throw new Error('Confirm transfer');
    if (state.balance<0 || orders.some(o=>!o.cancelled_at && (o.ref ? !o.order_id || !o.delivered_at :
        o.rewards_closing || (o.benefit && !o.delivered_at)))) throw new Error('Resolve open orders');
    const destination=await sync(db,target,today);
    const used=list=>list.some(o=>!o.cancelled_at && o.benefit===CHRISTMAS.code);
    if (destination.state.balance<0 || (used(orders) && used(destination.orders))) throw new Error('Review accounts');
    const codes=orders.filter(o=>o.delivered_at || o.benefit).map(o=>o.code);
    if (codes.length) await db.query('INSERT INTO jt_personal_orders(code,email) SELECT unnest($1::text[]),$2',[codes,email]);
    for (const table of ['jt_history','jt_benefits','jt_studio_rewards','jt_reward_events']) {
      await db.query('UPDATE '+table+' SET account=$1 WHERE account=$2',[target,account]);
    }
    await db.query('UPDATE jt_members SET account=$1 WHERE email=$2',[target,email]);
    const merged=await sync(db,target,today);
    if (merged.state.balance!==destination.state.balance+state.balance ||
        merged.state.spend!==destination.state.spend) throw new Error('Transfer mismatch');
    await db.query(`INSERT INTO jt_reward_events(request_id,account,email,action,reason,delta)
      VALUES($1,$2,$3,'link',$4,0)`,[require('node:crypto').randomUUID(),target,email,
      'Personal credit shared $'+(state.balance/100).toFixed(2)]);
  }

  async function welcomeOpen(db,account,addresses) {
    if (!account.startsWith('business:') || !Array.isArray(addresses) || !addresses.length ||
        addresses.some(e=>typeof e!=='string' || !isValidEmail(e))) return false;
    const {rows}=await db.query(`SELECT 1 FROM quotes q LEFT JOIN jt_benefits b ON b.code=q.code
      WHERE q.cancelled_at IS NULL AND (
        (b.account=$1 AND b.benefit='welcome') OR
        (q.promo_code='MAIL15' AND q.promo_business_id::text=$2) OR
        (lower(trim(q.email))=ANY($3::text[]) AND (q.paid_amount>0 OR q.promo_code='MAIL15')))
      UNION ALL SELECT 1 FROM jt_studio_rewards WHERE account=$1 AND cancelled_at IS NULL
        AND (paid>0 OR benefit='welcome') LIMIT 1`,
      [account,account.slice(9),addresses.map(e=>e.trim().toLowerCase())]);
    return rows.length===0;
  }

  async function studio({email,business,addresses,action,benefit,subtotal,expected,ref,order,total,net,verified}) {
    email=String(email||'').trim().toLowerCase();
    return transaction(async(db,today)=>{
      if (action==='abort') {
        // Only the authenticated order writer can report a pre-insert abort
        // or confirmed failed insert. Never undo a bound or imported order.
        const stopped=await db.query(`UPDATE jt_studio_rewards SET cancelled_at=COALESCE(cancelled_at,$3)
          WHERE ref=$1 AND email=$2 AND order_id IS NULL AND paid=0 AND delivered_at IS NULL
          RETURNING ref`,[ref,email,clock()]);
        if (!stopped.rows.length) throw new Error('Reservation already used');
        return {ok:true};
      }
      if (action==='claim') {
        const r=await db.query(`UPDATE jt_studio_rewards s SET claim_by=NULL
          FROM jt_members m WHERE s.ref=$1 AND s.email=$2 AND s.email=m.email
          AND s.account=m.account AND NOT m.paused AND s.cancelled_at IS NULL
          AND s.claim_by>$3 AND s.order_id IS NULL AND s.cents=$4 AND s.total=$5
          AND s.benefit=$6 AND (s.benefit='JTEES25' OR ($7::boolean AND
            (s.account NOT LIKE 'business:%' OR s.account=$8))) RETURNING s.ref`,
          [ref,email,clock(),expected,total,benefit,verified===true,'business:'+business]);
        if (!r.rows.length) throw new Error('Reservation unavailable');
        return {ok:true};
      }
      if (action==='bind') {
        if (!/^[1-9]\d{0,8}$/.test(String(order))) throw new Error('Invalid order');
        const r=await db.query(`UPDATE jt_studio_rewards SET order_id=$1 WHERE ref=$2 AND email=$3
          AND claim_by IS NULL AND cancelled_at IS NULL AND (order_id IS NULL OR order_id=$1) RETURNING ref`,[order,ref,email]);
        if (!r.rows.length) throw new Error('Unknown reservation');
        return {ok:true};
      }
      if (!['preview','reserve'].includes(action) || !['redeem','welcome',CHRISTMAS.code].includes(benefit) ||
          !Number.isSafeInteger(subtotal) || subtotal<1 || subtotal>999999999) throw new Error('Invalid request');
      const {account,paused}=await member(db,email);
      let cents=0;
      if (benefit) {
        if (paused) throw new Error('Account paused');
        if (benefit==='redeem' && verified===true && today>=START &&
            (!account.startsWith('business:') || account==='business:'+business)) {
          const {state}=await sync(db,account,today);
          cents=policy.redemptionLimitCents(subtotal,Math.max(0,state.balance));
        } else if (benefit==='welcome' && verified===true && today>=START &&
            account==='business:'+business && Array.isArray(addresses) && addresses.includes(email) &&
            await welcomeOpen(db,account,addresses)) {
          cents=policy.firstBusinessDiscountCents(subtotal);
        } else if (benefit===CHRISTMAS.code && await holidayAvailable(db,account,today,subtotal)) {
          cents=CHRISTMAS.value*100;
        }
        if (!cents) throw new Error('Unavailable');
      }
      if (action==='preview') return {cents};
      if (expected!==cents || !Number.isSafeInteger(net) || net<0 || net>subtotal-cents ||
          (benefit && net!==subtotal-cents) || !Number.isSafeInteger(total) || total<net || total>2147483647) {
        throw new Error('Reprice');
      }
      const token=require('node:crypto').randomUUID();
      await db.query(`INSERT INTO jt_studio_rewards(ref,email,account,benefit,cents,net,total,created_at,claim_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8::timestamptz + interval '5 minutes')`,[token,email,account,benefit,cents,net,total,clock()]);
      return {ref:token,cents};
    });
  }

  async function applyStudioOrders(db,batch) {
    for (const o of batch) {
      const {ref,email,net,created}=o.meta||{};
      const total=money(o.total);
      if (!Number.isSafeInteger(o.id) || o.id<=0 || typeof email!=='string' ||
          email!==email.trim().toLowerCase() || !Number.isSafeInteger(net) || net<0 || net>total ||
          !o.status || !Number.isFinite(Date.parse(created))) throw new Error('Invalid order');
      const m=await member(db,email);
      if (!ref) {
        await db.query(`INSERT INTO jt_studio_rewards(ref,order_id,email,account,benefit,cents,net,total,created_at)
          VALUES($1,$2,$3,$4,'',0,$5,$6,$7) ON CONFLICT(order_id) DO NOTHING`,
          [require('node:crypto').randomUUID(),o.id,email,m.account,net,total,created]);
      }
      const done=['complete','completed'].includes(o.status);
      const cancelled=['cancel','cancelled'].includes(o.status);
      const updated=await db.query(`UPDATE jt_studio_rewards SET order_id=$1,paid=$2,refunded=$3,
        delivered_at=CASE WHEN $4 THEN COALESCE(delivered_at,$10) ELSE NULL END,
        cancelled_at=CASE WHEN $5 THEN COALESCE(cancelled_at,$10) ELSE NULL END,checked_at=now()
        WHERE email=$6 AND net=$7 AND total=$8 AND claim_by IS NULL AND (order_id IS NOT NULL OR cancelled_at IS NULL) AND
        (($9::uuid IS NULL AND order_id=$1 AND benefit='') OR (ref=$9 AND (order_id IS NULL OR order_id=$1)))
        RETURNING ref`,[o.id,money(o.paid),money(o.refunded),done,cancelled,email,net,total,ref||null,clock()]);
      if (!updated.rows.length) throw new Error('Order mismatch');
    }
  }

  async function refreshStudio() {
    if (!studioFeed) return 0;
    // Complete one pass of new records before moving the cursor. A retry
    // upserts the same order, including a reservation whose bind call failed.
    const {rows:[cursor]}=await pool.query('SELECT last_id FROM jt_studio_cursor WHERE id=1');
    let after=cursor.last_id;
    async function apply(batch) {
      if (!Array.isArray(batch) || batch.length>100) throw new Error('Invalid feed');
      await transaction(db=>applyStudioOrders(db,batch));
    }

    for (let page=0;page<10;page++) {
      const batch=await studioFeed({after});
      if (!Array.isArray(batch) || !batch.length) {
        if (!Array.isArray(batch)) throw new Error('Missing orders');
        break;
      }
      await apply(batch);
      after=batch.at(-1).id;
      await pool.query('UPDATE jt_studio_cursor SET last_id=GREATEST(last_id,$1) WHERE id=1',[after]);
      if (batch.length<100) break;
    }
    const {rows}=await pool.query(`SELECT order_id FROM jt_studio_rewards WHERE order_id IS NOT NULL
      ORDER BY checked_at NULLS FIRST,created_at LIMIT 100`);
    if (rows.length) {
      const ids=rows.map(x=>x.order_id);
      const batch=await studioFeed({ids:ids.join(',')});
      if (!Array.isArray(batch) || !ids.every(id=>batch.some(o=>o.id===id))) throw new Error('Incomplete feed');
      await apply(batch);
    }
    return 0;
  }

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
    return {account:member.account,addresses:[...addresses]};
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

  async function run({action,code,business,start,end,verified,customer}) {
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
      if (customer!==undefined && customer.trim().toLowerCase()!==email) throw new Error('Customer mismatch');
      if (!isValidEmail(email) || email.length>320) throw new Error('Missing email');
      let {account,paused}=await member(db,email);
      if (paused && ['welcome','redeem',CHRISTMAS.code].includes(action)) throw new Error('Account paused');
      if (action==='business' || (account.startsWith('business:') && ['welcome','redeem'].includes(action))) {
        const id=action==='business' ? business : account.slice('business:'.length);
        const partner=directory?.businesses?.find(b=>String(b.id)===id);
        if (directory?.error || !partner || partner.status==='removed' || partner.dup_of ||
            !partner.members?.some(m=>String(m.email).trim().toLowerCase()===email) ||
            (action==='welcome' && partner.uses?.some(u=>u.code==='MAIL15'))) throw new Error('Verify partnership');
      }
      if (action==='business') {
        if (!/^[1-9]\d{0,12}$/.test(business) || verified!=='yes' || account.startsWith('business:')) throw new Error('Verify business');
        await link(db,account,email,business,today);
        account='business:'+business;
      }
      if (action==='allow' || action==='exclude') {
        await db.query('UPDATE quotes SET rewards_allowed=$1 WHERE code=$2',[action==='allow',code]);
      }
      if (['allow','exclude'].includes(action)) {
        await db.query('INSERT INTO jt_reward_events(request_id,account,email,action,reason,delta) VALUES($1,$2,$3,$4,$5,0)',
          [require('node:crypto').randomUUID(),account,email,action,code]);
      }
      const {state,type,orders} = await sync(db,account,today);
      if (['lookup','allow','exclude','business'].includes(action)) return {...state,account};
      if (q.status==='expired' || q.past_due || day(q.created_at)>today || q.rewards_allowed!==true || q.cancelled_at || q.accepted_at || q.stripe_session || q.rewards_closing ||
          q.requested_items || q.promo_code || Number(q.discount_value) || Number(q.paid_amount) ||
          ['held','draft'].includes(q.status) || q.items.some(i=>i.optional) ||
          orders.some(o=>o.code===code && (o.benefit || o.disputed || Number(o.refunds)))) throw new Error('Unavailable');
      const subtotal=money(quoteTotals(q).subtotal);
      let cents=0;
      if (action===CHRISTMAS.code && await holidayAvailable(db,account,today,subtotal)) {
        cents=CHRISTMAS.value*100;
      } else if (verified==='yes' && today>=START && action==='redeem') {
        cents=policy.redemptionLimitCents(subtotal,Math.max(0,state.balance));
      } else if (verified==='yes' && today>=START && action==='welcome' && type==='business' && first?.account===account &&
          await welcomeOpen(db,account,first.addresses) &&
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
      let failures=0;
      try { await refreshStudio(); } catch { failures++; }
      const {rows}=await pool.query(`SELECT DISTINCT m.account FROM jt_members m
        JOIN quotes q ON lower(trim(q.email))=m.email
        WHERE q.rewards_allowed IS NOT NULL OR EXISTS(SELECT 1 FROM jt_history h WHERE h.account=m.account) UNION SELECT account FROM jt_studio_rewards`);
      for (const {account} of rows) {
        try { await transaction((db,today)=>sync(db,account,today)); }
        catch { failures++; }
      }
      if (failures) throw new Error('Reconciliation incomplete');
      await prepareNotices();
    } catch { throw new Error('Rewards sweep incomplete. Review the rewards ledger.'); }
  }
  // Drafts only. Advance the baseline on a successful sweep, never on a page view.
  async function prepareNotices() {
    if (day(clock())<START) return;
    const {notices}=require('./rewards-messages');
    await transaction(async(db,today)=>{
      const {members}=await overview(db);
      const prior=new Map((await db.query('SELECT *,draft_day::text AS prepared FROM jt_notice_state')).rows.map(r=>[r.email,r]));
      const changes=[];
      for (const m of members) {
        const old=prior.get(m.email);
        const shared=m.account.startsWith('business:');
        const previous=old && {tier:old.tier,shared:old.account.startsWith('business:'),lastReminder:old.last_month};
        const same=old?.account===m.account && old.tier===m.tier;
        const already=old?.prepared===today;
        const draft=already && same ? (!m.paused && (!old.draft?.balanceNotice || m.balance>=500) ? old.draft : null)
          : notices(today,{...m,shared},previous)[0] || null;
        const balanceNotice=draft && !already && same;
        if (balanceNotice) draft.balanceNotice=true;
        if (same && draft===old.draft) continue;
        changes.push({email:m.email,account:m.account,tier:m.tier,
          last_month:balanceNotice?today.slice(0,7):old?.last_month||null,
          draft_day:already || draft ? today : null,draft});
      }
      if (changes.length) await db.query(`INSERT INTO jt_notice_state(email,account,tier,last_month,draft_day,draft)
        SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(email text,account text,tier text,last_month text,draft_day date,draft jsonb)
        ON CONFLICT(email) DO UPDATE SET account=excluded.account,tier=excluded.tier,last_month=excluded.last_month,
          draft_day=excluded.draft_day,draft=excluded.draft`,[JSON.stringify(changes)]);
    });
  }
  async function noticeDrafts() {
    const today=day(clock());
    const {rows}=await pool.query(`SELECT n.email,n.tier,n.account,n.draft FROM jt_notice_state n
      JOIN jt_members m USING(email,account) WHERE n.draft_day=$1 AND n.draft IS NOT NULL AND NOT m.paused`,[today]);
    if (!rows.length) return [];
    const members=new Map((await overview()).members.map(m=>[m.email,m]));
    return rows.filter(r=>{
      const m=members.get(r.email);
      return m && !m.paused && r.account===m.account && r.tier===m.tier && (!r.draft.balanceNotice || m.balance>=500);
    });
  }
  async function overview(db=pool) {
    const today=day(clock());
    const {rows}=await db.query(`WITH latest AS (
      SELECT DISTINCT ON(account,code) account,code,earned,used,spend,completed FROM jt_history ORDER BY account,code,id DESC
    ), totals AS (
      SELECT account,sum(earned-used) AS balance,sum(spend) FILTER(WHERE NOT EXISTS(SELECT 1 FROM jt_personal_orders p WHERE p.code=latest.code) AND completed>$1 AND completed<=$2) AS spend
      FROM latest GROUP BY account
    ), adjustments AS (SELECT account,sum(delta) AS net FROM jt_reward_events GROUP BY account)
    SELECT m.email,m.account,m.paused,EXISTS(SELECT 1 FROM jt_studio_rewards s
      WHERE s.email=m.email AND s.order_id IS NULL AND s.cancelled_at IS NULL) AS pending,coalesce(balance,0)+coalesce(net,0) AS balance,coalesce(spend,0) AS spend
    FROM jt_members m LEFT JOIN totals USING(account) LEFT JOIN adjustments USING(account) ORDER BY m.email`,
    [priorYear(today),today]);
    const accounts=new Map();
    for (const r of rows) {
      r.balance=Number(r.balance);
      r.tier=policy.tierFor(r.account.startsWith('business:')?'business':'retail',Number(r.spend)).name;
      accounts.set(r.account,r.balance);
    }
    return {members:rows,outstanding:[...accounts.values()].reduce((sum,n)=>sum+Math.max(0,n),0)};
  }
  return {noticeDrafts,overview,run,sweep,attachCheckout,profile,studio,refreshStudio};
}
module.exports={enabled,holiday,day,campaign,campaignPreview,reconcile,schema,service};
