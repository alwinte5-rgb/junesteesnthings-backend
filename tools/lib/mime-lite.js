'use strict';

/* Enough of MIME to read a customer's email (june@ emails onto Leads,
 * 2026-12-23): the headers (with =?utf-8?...?= words decoded), the sender and
 * recipients, the first plain-text part (or the HTML one turned into text),
 * and the names of attached files. Nothing is executed or fetched: HTML is
 * only ever stripped to text.
 *
 * Bytes in, strings out. A message cut short (the reader fetches only the
 * first few hundred KB) still gives whatever text it got. */

const LIMITS = { depth: 6, parts: 60, text: 20000, files: 10, fileName: 120 };

/** Decode bytes in a named charset; unknown names fall back to UTF-8. */
function decodeCharset(bytes, charset) {
  const cs = String(charset || 'utf-8').trim().toLowerCase().replace(/\*.*$/, '');
  try { return new TextDecoder(cs === 'us-ascii' || cs === 'ascii' ? 'utf-8' : cs, { fatal: false }).decode(bytes); }
  catch (e) { return new TextDecoder('utf-8', { fatal: false }).decode(bytes); }
}

/** RFC 2047 encoded words (=?utf-8?B?...?= and =?iso-8859-1?Q?...?=) as text.
 *  The space between two encoded words is not part of the text. */
function decodeWords(s) {
  return String(s || '')
    .replace(/(\?=)\s+(?==\?)/g, '$1')
    .replace(/=\?([^?\s]+)\?([BbQq])\?([^?]*)\?=/g, (all, cs, enc, data) => {
      try {
        const bytes = enc.toUpperCase() === 'B'
          ? Buffer.from(data, 'base64')
          : Buffer.from(data.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (x, h) => String.fromCharCode(parseInt(h, 16))), 'latin1');
        return decodeCharset(bytes, cs);
      } catch (e) { return all; }
    });
}

/** The header block, unfolded, as a Map of lower-case name -> [values]. */
function parseHeaders(head) {
  const text = Buffer.isBuffer(head) ? head.toString('utf8') : String(head || '');
  const map = new Map();
  for (const line of text.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i < 1) continue;
    const name = line.slice(0, i).trim().toLowerCase();
    if (!/^[!-9;-~]+$/.test(name)) continue;
    if (!map.has(name)) map.set(name, []);
    map.get(name).push(line.slice(i + 1).trim());
  }
  return map;
}

const first = (h, name) => ((h.get(name) || [])[0] || '');

/** Split a message (or a part) into its header block and body. */
function splitMessage(buf) {
  let i = buf.indexOf('\r\n\r\n'), skip = 4;
  const j = buf.indexOf('\n\n');
  if (i < 0 || (j >= 0 && j < i)) { i = j; skip = 2; }
  if (i < 0) return { head: buf, body: Buffer.alloc(0) };
  return { head: buf.subarray(0, i), body: buf.subarray(i + skip) };
}

/** "text/plain; charset=utf-8; name*=UTF-8''a%20b.pdf" as { value, params }.
 *  RFC 2231 continuations (name*0, name*1) and charset'lang'value are read. */
function parseParams(v) {
  const parts = [];
  let cur = '', q = false;
  for (const ch of String(v || '')) {
    if (ch === '"') q = !q;
    if (ch === ';' && !q) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  const value = parts.shift().trim().toLowerCase();
  const raw = {};
  for (const p of parts) {
    const i = p.indexOf('=');
    if (i < 1) continue;
    raw[p.slice(0, i).trim().toLowerCase()] = p.slice(i + 1).trim().replace(/^"(.*)"$/s, '$1').replace(/\\(.)/g, '$1');
  }
  const params = {};
  const pieces = {};
  for (const [k, val] of Object.entries(raw)) {
    const m = /^([^*]+)\*(\d+)?(\*)?$/.exec(k);
    if (!m) { params[k] = decodeWords(val); continue; }
    (pieces[m[1]] ||= []).push({ n: Number(m[2] || 0), val, enc: !!m[3] || (m[2] === undefined) });
  }
  for (const [name, list] of Object.entries(pieces)) {
    list.sort((a, b) => a.n - b.n);
    let charset = 'utf-8';
    const bytes = [];
    list.forEach((p, idx) => {
      let val = p.val;
      if (idx === 0 && p.enc) {
        const m = /^([^']*)'[^']*'(.*)$/s.exec(val);
        if (m) { charset = m[1] || charset; val = m[2]; }
      }
      const b = p.enc ? Buffer.from(val.replace(/%([0-9A-Fa-f]{2})/g, (x, h) => String.fromCharCode(parseInt(h, 16))), 'latin1')
        : Buffer.from(val, 'utf8');
      bytes.push(b);
    });
    params[name] = decodeCharset(Buffer.concat(bytes), charset);
  }
  return { value, params };
}

/** A body's bytes with its transfer encoding undone. */
function decodeTransfer(body, cte) {
  const enc = String(cte || '').trim().toLowerCase();
  if (enc === 'base64') return Buffer.from(body.toString('latin1').replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
  if (enc === 'quoted-printable') {
    return Buffer.from(body.toString('latin1').replace(/=\r?\n/g, '')
      .replace(/=([0-9A-Fa-f]{2})/g, (x, h) => String.fromCharCode(parseInt(h, 16))), 'latin1');
  }
  return body;
}

const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", rsquo: '’', lsquo: '‘',
  rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', bull: '•', middot: '·', copy: '©', reg: '®', trade: '™' };

/** HTML as plain text: blocks become lines, tags go, entities are decoded. */
function htmlToText(html) {
  return String(html || '')
    .replace(/<(head|style|script|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<blockquote\b[^>]*>/gi, '\n> ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|tr|li|h[1-6]|table|ul|ol|blockquote)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z0-9]{2,8});/gi, (all, e) => {
      const k = e.toLowerCase();
      if (k[0] === '#') {
        const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
        return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
      }
      return Object.prototype.hasOwnProperty.call(ENTITIES, k) ? ENTITIES[k] : all;
    })
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Walk the parts. Collects the first plain and HTML text that are not
 *  attachments, and the attached files' names. */
function walk(buf, out, depth) {
  if (depth > LIMITS.depth || out.count++ > LIMITS.parts) return;
  const { head, body } = splitMessage(buf);
  const h = parseHeaders(head);
  const ct = parseParams(first(h, 'content-type') || 'text/plain');
  const cd = parseParams(first(h, 'content-disposition'));
  const fileName = (cd.params.filename || ct.params.name || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, LIMITS.fileName);
  if (ct.value.startsWith('multipart/') && ct.params.boundary) {
    for (const part of splitMultipart(body, ct.params.boundary)) walk(part, out, depth + 1);
    return;
  }
  const attached = cd.value === 'attachment' || (!!fileName && !ct.value.startsWith('text/'));
  if (attached || ct.value === 'message/rfc822') {
    if (out.files.length < LIMITS.files) out.files.push(fileName || (ct.value === 'message/rfc822' ? 'forwarded message' : 'attachment'));
    return;
  }
  if (ct.value === 'text/vnd.google.email-reaction+json') { out.reaction = true; return; }
  if (ct.value === 'text/plain' && out.text == null) {
    out.text = decodeCharset(decodeTransfer(body, first(h, 'content-transfer-encoding')), ct.params.charset);
  } else if (ct.value === 'text/html' && out.html == null) {
    out.html = decodeCharset(decodeTransfer(body, first(h, 'content-transfer-encoding')), ct.params.charset);
  }
}

/** The parts of a multipart body. Tolerates a missing closing boundary (a
 *  message cut short). */
function splitMultipart(body, boundary) {
  const marker = Buffer.from('--' + boundary);
  const parts = [];
  let pos = 0, start = -1;
  for (;;) {
    const at = body.indexOf(marker, pos);
    if (at < 0) break;
    const atLineStart = at === 0 || body[at - 1] === 0x0a;
    pos = at + marker.length;
    if (!atLineStart) continue;
    if (start >= 0) {
      let end = at;
      if (body[end - 1] === 0x0a) end--;
      if (body[end - 1] === 0x0d) end--;
      parts.push(body.subarray(start, Math.max(start, end)));
    }
    if (body[pos] === 0x2d && body[pos + 1] === 0x2d) { start = -1; break; }   // closing --boundary--
    const eol = body.indexOf('\n', pos);
    if (eol < 0) { start = -1; break; }
    start = eol + 1;
  }
  if (start >= 0 && start < body.length) parts.push(body.subarray(start));
  return parts.slice(0, LIMITS.parts);
}

/** "Name <a@b.c>" (or a bare address) as { name, address }; the address is
 *  lower case and '' when there is none. */
function parseAddress(v) {
  const s = decodeWords(v);
  const angle = /<\s*([^<>\s@]+@[^<>\s@]+)\s*>/.exec(s);
  const bare = /([A-Za-z0-9._%+'=-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/.exec(s);
  const address = String(angle ? angle[1] : bare ? bare[1] : '').toLowerCase();
  let name = angle ? s.slice(0, angle.index) : '';
  name = name.replace(/^[\s"']+|[\s"',]+$/g, '').replace(/\s+/g, ' ').trim();
  if (name.includes('@')) name = '';
  return { name: name.slice(0, 200), address: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ? address : '' };
}

/** Every address in To/Cc-style headers, lower case, without repeats. */
function addressList(values) {
  const out = new Set();
  for (const v of values || []) {
    for (const m of decodeWords(v).matchAll(/[A-Za-z0-9._%+'=-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) out.add(m[0].toLowerCase());
  }
  return [...out];
}

/** A whole message as what the shop needs from it. */
function parseMessage(raw) {
  const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw || ''), 'utf8');
  const { head } = splitMessage(buf);
  const h = parseHeaders(head);
  const out = { count: 0, text: null, html: null, files: [], reaction: false };
  walk(buf, out, 0);
  const from = parseAddress(first(h, 'from'));
  const replyTo = parseAddress(first(h, 'reply-to'));
  let text = out.text != null && out.text.trim() ? out.text : out.html != null ? htmlToText(out.html) : (out.text || '');
  /* Some senders put HTML in the plain-text part. */
  if ((text.match(/<\/?(table|tr|td|div|p|br|span|html|body)\b/gi) || []).length >= 5) text = htmlToText(text);
  text = text.replace(/\r\n?/g, '\n').replace(/\u0000/g, '').trim().slice(0, LIMITS.text);
  const date = Date.parse(first(h, 'date'));
  return {
    headers: h,
    messageId: first(h, 'message-id').replace(/\s+/g, '').slice(0, 300),
    subject: decodeWords(first(h, 'subject')).replace(/[\r\n\t]+/g, ' ').trim().slice(0, 300),
    from, replyTo,
    to: addressList([...(h.get('to') || []), ...(h.get('cc') || [])]),
    date: Number.isFinite(date) ? new Date(date) : null,
    text,
    files: out.files,
    reaction: out.reaction,
  };
}

/* Where quoted history starts in a reply: "On <date>, <name> wrote:" (also
   folded onto two lines), Outlook's "-----Original Message-----" or its
   From:/Sent: block, and the "> " quoted lines. */
const QUOTE_STARTS = [
  /^On [^\n]{1,250}\n?[^\n]{0,250}wrote:\s*$/m,
  /^>\s*On [^\n]{1,250}wrote:\s*$/m,
  /^-{2,}\s*Original Message\s*-{2,}/mi,
  /^_{8,}\s*\n\s*From: /m,
  /^From: [^\n]+\n(Sent|Date): /m,
  /^Sent from my (iPhone|iPad|Android|Galaxy|phone)[^\n]*$/mi,
  /^Get Outlook for /mi,
];

/** A reply without the history it quotes and without a "-- " signature.
 *  The whole text when cutting would leave nothing. */
function stripQuoted(text) {
  const t = String(text || '').replace(/\r\n?/g, '\n');
  /* A forward is the message: what was forwarded is what they are sending. */
  const fwd = /^\s*-{5,}\s*Forwarded message\s*-{5,}|^\s*Begin forwarded message:/mi.exec(t);
  if (fwd && !t.slice(0, fwd.index).trim()) return t.trim();
  let cut = t.length;
  for (const re of QUOTE_STARTS) {
    const m = re.exec(t);
    if (m && m.index < cut) cut = m.index;
  }
  const sig = t.search(/\n-- \n/);
  if (sig >= 0 && sig < cut) cut = sig;
  let kept = t.slice(0, cut);
  /* Trailing quoted lines ("> ...") with nothing after them. */
  kept = kept.replace(/(^|\n)>[^\n]*(\n>[^\n]*)*\s*$/, '');
  kept = kept.replace(/\n{3,}/g, '\n\n').trim();
  /* Only history, nothing new (a reply that just attaches a file): '' rather
     than the old messages passed off as new ones. */
  return kept;
}

module.exports = { LIMITS, decodeCharset, decodeWords, parseHeaders, splitMessage, parseParams, decodeTransfer, htmlToText,
                   splitMultipart, parseAddress, addressList, parseMessage, stripQuoted };
