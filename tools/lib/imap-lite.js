'use strict';

/* A small, read-only IMAP reader for the shop's mailbox (june@ emails onto
 * Leads, 2026-12-23). Only what that needs: log in, EXAMINE a folder (which
 * opens it read-only, so nothing here can mark, move or delete a message),
 * UID SEARCH, UID FETCH with BODY.PEEK, LIST and LOGOUT.
 *
 * Written here rather than added as a package: a new runtime dependency is
 * outside what the repo's gate accepts, and this much of IMAP is a few
 * hundred lines.
 *
 * Responses are read as bytes. One response is a line plus any literals it
 * announces ({n} at a line's end, then n raw bytes), so a message body that
 * itself contains CRLFs is never split in the wrong place. */

const tls = require('tls');

const LIMITS = {
  buffer: 8 * 1024 * 1024,     // bytes held waiting for a response to finish
  commandMs: 60 * 1000,        // one command, start to tagged answer
  connectMs: 20 * 1000,
};

class ImapError extends Error {
  /** kind: 'auth' (the login was refused), 'connect' (no greeting, TLS or
   *  network), 'protocol' (an answer we could not read), 'no' (a command
   *  refused, e.g. a folder that does not exist). */
  constructor(kind, message) { super(message); this.kind = kind; }
}

/** Split one complete response off the front of `buf`: a line, and the
 *  literals it announces. { unit, rest }, or null when more bytes are needed. */
function takeUnit(buf) {
  let scan = 0;
  for (;;) {
    const crlf = buf.indexOf('\r\n', scan);
    if (crlf < 0) return null;
    const m = /\{(\d{1,10})\+?\}$/.exec(buf.toString('latin1', scan, crlf));
    if (!m) return { unit: buf.subarray(0, crlf + 2), rest: buf.subarray(crlf + 2) };
    const need = crlf + 2 + Number(m[1]);
    if (buf.length < need) return null;
    scan = need;
  }
}

const SP = 0x20, LP = 0x28, RP = 0x29, DQ = 0x22, BS = 0x5c, LB = 0x7b, RB = 0x7d, CR = 0x0d, LF = 0x0a,
  LSQ = 0x5b, RSQ = 0x5d;

/** One value at buf[i]: a list (array), a quoted string, a literal (Buffer),
 *  NIL (null) or an atom (string; BODY[...]<n> is one atom). [value, next]. */
function parseValue(buf, i) {
  const c = buf[i];
  if (c === LP) {
    const out = [];
    let j = i + 1;
    for (;;) {
      while (buf[j] === SP) j++;
      if (j >= buf.length) throw new ImapError('protocol', 'unfinished list');
      if (buf[j] === RP) return [out, j + 1];
      const [v, k] = parseValue(buf, j);
      out.push(v);
      j = k;
    }
  }
  if (c === DQ) {
    const bytes = [];
    let j = i + 1;
    for (; j < buf.length && buf[j] !== DQ; j++) {
      if (buf[j] === BS && j + 1 < buf.length) j++;
      bytes.push(buf[j]);
    }
    if (j >= buf.length) throw new ImapError('protocol', 'unfinished quoted string');
    return [Buffer.from(bytes).toString('utf8'), j + 1];
  }
  if (c === LB) {
    const close = buf.indexOf(RB, i);
    const n = Number(buf.toString('latin1', i + 1, close).replace(/\+$/, ''));
    if (close < 0 || !Number.isInteger(n) || buf[close + 1] !== CR || buf[close + 2] !== LF) {
      throw new ImapError('protocol', 'bad literal');
    }
    const start = close + 3;
    if (start + n > buf.length) throw new ImapError('protocol', 'short literal');
    return [buf.subarray(start, start + n), start + n];
  }
  let j = i, depth = 0;
  for (; j < buf.length; j++) {
    const b = buf[j];
    if (b === LSQ) depth++;
    else if (b === RSQ) depth = Math.max(0, depth - 1);
    else if (!depth && (b === SP || b === LP || b === RP || b === CR || b === LF)) break;
  }
  if (j === i) throw new ImapError('protocol', `unexpected byte ${c}`);
  const atom = buf.toString('utf8', i, j);
  return [atom.toUpperCase() === 'NIL' ? null : atom, j];
}

/** A `* n FETCH (...)` response as { seq, uid, flags, internalDate, body }.
 *  `body` is the BODY[]<0> literal (a Buffer), or null. */
function parseFetch(unit) {
  const m = /^\* (\d+) FETCH /i.exec(unit.toString('latin1', 0, Math.min(unit.length, 40)));
  if (!m) return null;
  const [list] = parseValue(unit, m[0].length);
  if (!Array.isArray(list)) throw new ImapError('protocol', 'FETCH without a list');
  const out = { seq: Number(m[1]), uid: null, flags: [], internalDate: null, body: null };
  for (let k = 0; k + 1 < list.length; k += 2) {
    const key = String(list[k] || '').toUpperCase(), v = list[k + 1];
    if (key === 'UID') out.uid = Number(v);
    else if (key === 'FLAGS') out.flags = Array.isArray(v) ? v.map(String) : [];
    else if (key === 'INTERNALDATE') out.internalDate = internalDate(v);
    else if (key.startsWith('BODY[')) out.body = Buffer.isBuffer(v) ? v : v == null ? null : Buffer.from(String(v));
  }
  return out;
}

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

/** "17-Dec-2026 10:00:00 -0600" as a Date, or null. */
function internalDate(v) {
  const m = /^\s*(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})\s*$/.exec(String(v || ''));
  if (!m || !(m[2].toLowerCase() in MONTHS)) return null;
  const offset = (m[7] === '-' ? -1 : 1) * (Number(m[8]) * 60 + Number(m[9]));
  const utc = Date.UTC(Number(m[3]), MONTHS[m[2].toLowerCase()], Number(m[1]), Number(m[4]), Number(m[5]), Number(m[6]));
  return new Date(utc - offset * 60000);
}

/** The date as IMAP's SEARCH SINCE wants it: 23-Nov-2026. */
function searchDate(d) {
  const t = new Date(d);
  const mon = Object.keys(MONTHS)[t.getUTCMonth()];
  return `${t.getUTCDate()}-${mon[0].toUpperCase()}${mon.slice(1)}-${t.getUTCFullYear()}`;
}

/** A string as an IMAP quoted string. Refuses what a quoted string cannot
 *  carry (line breaks, NUL, non-ASCII), so a login never sends something the
 *  server will read differently from what was meant. */
function quote(s) {
  const v = String(s);
  if (/[\u0000\r\n]/.test(v) || /[^\x20-\x7e]/.test(v)) throw new ImapError('protocol', 'value cannot be sent as a quoted string');
  return '"' + v.replace(/[\\"]/g, (ch) => '\\' + ch) + '"';
}

/** Open a connection and read the greeting. */
function connect({ host, port = 993, timeoutMs = LIMITS.connectMs, connectImpl = tls.connect } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (err) => { if (!settled) { settled = true; reject(err); } try { sock.destroy(); } catch (e) { /* closed */ } };
    const sock = connectImpl({ host, port, servername: host });
    const conn = new Conn(sock);
    const timer = setTimeout(() => fail(new ImapError('connect', `no greeting from ${host} within ${timeoutMs}ms`)), timeoutMs);
    sock.once('error', (e) => { clearTimeout(timer); fail(new ImapError('connect', `${host}: ${e.message}`)); });
    /* Closed before any greeting: how a server that has blocked this address
       usually looks (TLS ends at once). Said now, not after the timeout. */
    sock.once('close', () => { clearTimeout(timer); fail(new ImapError('connect', `${host} closed the connection before greeting`)); });
    conn.onGreeting = (line) => {
      clearTimeout(timer);
      if (settled) return;
      if (!/^\* (OK|PREAUTH)\b/i.test(line)) return fail(new ImapError('connect', `${host} refused the connection: ${line.slice(0, 120)}`));
      settled = true;
      resolve(conn);
    };
  });
}

class Conn {
  constructor(sock) {
    this.sock = sock;
    this.buf = Buffer.alloc(0);
    this.n = 0;
    this.pending = null;      // { tag, untagged: [], resolve, reject, timer }
    this.onGreeting = null;
    this.dead = null;
    sock.on('data', (chunk) => this.onData(chunk));
    sock.on('error', (e) => this.die(new ImapError('connect', e.message)));
    sock.on('close', () => this.die(new ImapError('connect', 'connection closed')));
  }

  onData(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    if (this.buf.length > LIMITS.buffer) return this.die(new ImapError('protocol', 'response too large'));
    for (;;) {
      const got = takeUnit(this.buf);
      if (!got) return;
      this.buf = got.rest;
      this.onUnit(got.unit);
    }
  }

  onUnit(unit) {
    const head = unit.toString('latin1', 0, Math.min(unit.length, 200)).replace(/\r\n$/, '');
    if (this.onGreeting) { const g = this.onGreeting; this.onGreeting = null; return g(head); }
    const p = this.pending;
    if (!p) return;                                   // an unsolicited update between commands
    if (head.startsWith('* ')) { p.untagged.push(unit); return; }
    if (head.startsWith('+')) return this.die(new ImapError('protocol', 'unexpected continuation request'));
    const m = /^(\S+) (OK|NO|BAD)\b ?(.*)$/i.exec(head);
    if (!m || m[1] !== p.tag) return;
    clearTimeout(p.timer);
    this.pending = null;
    p.resolve({ status: m[2].toUpperCase(), text: m[3], untagged: p.untagged });
  }

  die(err) {
    if (this.dead) return;
    this.dead = err;
    const p = this.pending;
    this.pending = null;
    if (p) { clearTimeout(p.timer); p.reject(err); }
    try { this.sock.destroy(); } catch (e) { /* closed */ }
  }

  /** Send one command; resolves with { status, text, untagged } once its
   *  tagged answer arrives. One command at a time. */
  command(text, { timeoutMs = LIMITS.commandMs } = {}) {
    if (this.dead) return Promise.reject(this.dead);
    if (this.pending) return Promise.reject(new ImapError('protocol', 'a command is already running'));
    const tag = 'J' + (++this.n);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.die(new ImapError('connect', `no answer within ${timeoutMs}ms`)), timeoutMs);
      this.pending = { tag, untagged: [], resolve, reject, timer };
      this.sock.write(`${tag} ${text}\r\n`);
    });
  }

  async ok(text, opts) {
    const r = await this.command(text, opts);
    if (r.status !== 'OK') throw new ImapError('no', `${text.split(' ')[0]} refused: ${r.text.slice(0, 200)}`);
    return r;
  }

  /** LOGIN. A NO is the password (or the account) being refused: kind 'auth'. */
  async login(user, pass) {
    const r = await this.command(`LOGIN ${quote(user)} ${quote(pass)}`);
    if (r.status !== 'OK') throw new ImapError('auth', `login refused: ${r.text.slice(0, 200)}`);
  }

  /** EXAMINE (read-only). { validity, uidNext, exists }. */
  async examine(folder) {
    const r = await this.ok(`EXAMINE ${quote(folder)}`);
    const out = { validity: null, uidNext: null, exists: 0 };
    for (const u of r.untagged) {
      const line = u.toString('latin1');
      let m;
      if ((m = /\[UIDVALIDITY (\d+)\]/i.exec(line))) out.validity = Number(m[1]);
      if ((m = /\[UIDNEXT (\d+)\]/i.exec(line))) out.uidNext = Number(m[1]);
      if ((m = /^\* (\d+) EXISTS/i.exec(line))) out.exists = Number(m[1]);
    }
    if (!out.validity) throw new ImapError('protocol', `no UIDVALIDITY for ${folder}`);
    return out;
  }

  /** UID SEARCH; the UIDs, ascending. */
  async uidSearch(criteria) {
    const r = await this.ok(`UID SEARCH ${criteria}`);
    const uids = [];
    for (const u of r.untagged) {
      const m = /^\* SEARCH((?: \d+)*)/i.exec(u.toString('latin1'));
      if (m) for (const x of m[1].trim().split(/\s+/)) if (x) uids.push(Number(x));
    }
    return [...new Set(uids)].sort((a, b) => a - b);
  }

  /** One message: flags, arrival time and its first `maxBytes` bytes, read
   *  with BODY.PEEK so it is not marked read. null when it has gone. */
  async fetchMessage(uid, maxBytes = 300000) {
    if (!Number.isInteger(uid) || uid < 1) throw new ImapError('protocol', 'bad uid');
    const r = await this.ok(`UID FETCH ${uid} (UID FLAGS INTERNALDATE BODY.PEEK[]<0.${Math.floor(maxBytes)}>)`);
    for (const u of r.untagged) {
      const f = parseFetch(u);
      if (f && f.uid === uid) return f;
    }
    return null;
  }

  /** The folder carrying a special-use flag (\Sent), or null. */
  async specialUse(flag) {
    const r = await this.ok('LIST "" "*"');
    for (const u of r.untagged) {
      const line = u.toString('latin1', 0, u.length);
      const m = /^\* LIST \(([^)]*)\) /i.exec(line);
      if (!m || !m[1].split(/\s+/).some((a) => a.toLowerCase() === flag.toLowerCase())) continue;
      const [, after] = parseValue(u, m[0].length);           // the delimiter
      let i = after; while (u[i] === SP) i++;
      const [name] = parseValue(u, i);
      return Buffer.isBuffer(name) ? name.toString('utf8') : name;
    }
    return null;
  }

  async logout() {
    try { await this.command('LOGOUT', { timeoutMs: 5000 }); } catch (e) { /* closing anyway */ }
    try { this.sock.end(); } catch (e) { /* closed */ }
  }
}

module.exports = { ImapError, LIMITS, takeUnit, parseValue, parseFetch, internalDate, searchDate, quote, connect, Conn };
