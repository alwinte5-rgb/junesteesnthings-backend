/* "Fix the words" in the owner's browser (served by tools/lib/art-fix.js at
   /admin/art-fix.js, owner only; why it exists is written there).

   1. Read the designer's Affinity SVG (as text, through the server) and take
      out anything that could run or reach outside: scripts, embedded pages,
      event handlers, links other than inside the file and embedded pictures.
   2. Put it in a hidden frame that may not run scripts, with the fonts its
      words use, so the browser's own text engine can say where every line
      sits. Each <text> is split into lines by baseline.
   3. A line she retypes becomes one piece of text at the line's baseline,
      centred (or left/right) on where the old words were, in the same font,
      size and color. Lines she does not touch are left exactly as they were.
   4. The preview and the print file are the SAME drawing (the edited SVG as a
      picture), so what she sees is what is saved.
   5. Save uploads the print file and the fixed SVG to the art folder and
      posts their addresses; the server checks the art is still the one she
      opened before it changes the job. "Save and approve" also approves it;
      "Save, approve later" leaves it waiting for her.

   No innerHTML anywhere: every word from the file reaches the page as text. */
(function () {
  'use strict';
  const SVGNS = 'http://www.w3.org/2000/svg';
  const MAX_SOURCE = 10 * 1024 * 1024;
  const MAX_PIXELS = 50 * 1000 * 1000;
  const TEXT_MAX = 300;
  const box = document.getElementById('artfix');
  const cfgEl = document.getElementById('artfix-cfg');
  if (!box || !cfgEl) return;
  const cfg = JSON.parse(cfgEl.textContent);
  const el = (k) => box.querySelector('[data-af="' + k + '"]');
  const ui = {
    status: el('status'), fonts: el('fonts'), grid: el('grid'), after: el('after'), orig: el('orig'), before: el('before'),
    lines: el('lines'), form: el('form'), replace: el('replace'), size: el('size'), also: el('also'), others: el('others'), fontok: el('fontok'),
    fontokbox: el('fontokbox'), save: el('save'), saveonly: el('saveonly'), saving: el('saving'),
  };
  /* measured: every piece of each <text> that was measured, offered or not,
     so a retype can pin all of them where they were drawn. inches: the SVG
     page's own print size, when its width and height say one. */
  const st = { live: null, win: null, lines: [], skipped: [], missing: [], approx: [], vb: null, origAttrs: {}, size: null, dpi: null, busy: false,
    measured: new Map(), inches: null };

  function say(msg, bad) {
    ui.status.textContent = msg;
    ui.status.className = bad ? 'warn' : 'muted';
    ui.status.style.display = msg ? '' : 'none';
  }
  function fail(msg) { say(msg, true); }

  /* ── 1. Read and clean ─────────────────────────────────────────────────── */
  const DROP = ['script', 'foreignObject', 'iframe', 'object', 'embed', 'audio', 'video', 'canvas', 'handler', 'listener',
    'animate', 'animateMotion', 'animateTransform', 'set', 'discard'];
  const SAFE_HREF = /^(#|data:image\/(png|jpe?g|gif|webp);)/i;
  /* An allow-list: SVG elements only (Affinity writes nothing else), and
     attributes with no namespace, xlink:href (checked like href), xml:* and
     namespace declarations. An element from another namespace, such as an
     XHTML frame, could load a page if the preview were opened on its own. */
  const XLINK = 'http://www.w3.org/1999/xlink', XMLNS = 'http://www.w3.org/XML/1998/namespace', NSDECL = 'http://www.w3.org/2000/xmlns/';
  const URL_ATTRS = ['src', 'srcdoc', 'action', 'formaction', 'data', 'background', 'lowsrc', 'ping', 'codebase'];
  /* What would have shown in the art if it stayed: a picture linked to
     another file (or embedded as anything but png/jpeg/gif/webp), and
     embedded web content. Scripts, handlers and outside links show nothing. */
  const SHOWN_DROP = ['foreignObject', 'iframe', 'object', 'embed', 'video', 'canvas'];
  const PICTURE_REFS = ['image', 'feImage', 'use'];
  /** Cleans the file in place; returns how many visible things it took out. */
  function clean(root) {
    let lost = 0;
    const all = [root].concat(Array.prototype.slice.call(root.getElementsByTagName('*')));
    for (const e of all) {
      if (e !== root && (e.namespaceURI !== SVGNS || DROP.indexOf(e.localName) >= 0)) {
        if (e.parentNode) { if (SHOWN_DROP.indexOf(e.localName) >= 0) lost++; e.parentNode.removeChild(e); }
        continue;
      }
      for (const a of Array.prototype.slice.call(e.attributes)) {
        const n = a.localName.toLowerCase(), ns = a.namespaceURI;
        const nsOk = ns == null || ns === XMLNS || ns === NSDECL || (ns === XLINK && n === 'href');
        const v = String(a.value).replace(/[\s\u0000-\u001f]+/g, '').toLowerCase();
        if (!nsOk || n.indexOf('on') === 0 || URL_ATTRS.indexOf(n) >= 0 || /^(javascript|vbscript):/.test(v)
            || (/^data:/.test(v) && !SAFE_HREF.test(v))
            || (n === 'href' && !SAFE_HREF.test(String(a.value).trim()))) {
          if (n === 'href' && v && PICTURE_REFS.indexOf(e.localName) >= 0) lost++;
          e.removeAttributeNode(a);
        }
      }
    }
    return lost;
  }
  function viewBoxOf(root) {
    const v = String(root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if (v.length === 4 && v.every(isFinite) && v[2] > 0 && v[3] > 0) return v;
    const w = parseFloat(root.getAttribute('width')), h = parseFloat(root.getAttribute('height'));
    if (/^[\d.]+(px)?$/.test(String(root.getAttribute('width') || '')) && w > 0 && h > 0) return [0, 0, w, h];
    return null;
  }
  /* The page's print size in inches, when its width and height are written
     in print units (12in, 304.8mm, 864pt) and have the page's shape; null
     for px, %, no units or no size (Affinity's usual 100%), which say none. */
  const PER_INCH = { in: 1, cm: 2.54, mm: 25.4, pt: 72, pc: 6 };
  function inchesOf(root, vb) {
    const read = (k) => {
      const m = /^\s*(\d+(?:\.\d+)?|\.\d+)\s*(in|cm|mm|pt|pc)\s*$/i.exec(String(root.getAttribute(k) || ''));
      return m ? parseFloat(m[1]) / PER_INCH[m[2].toLowerCase()] : 0;
    };
    const w = read('width'), h = read('height');
    if (!(w > 0 && h > 0 && w <= 2000 && h <= 2000)) return null;
    return Math.abs(w / h - vb[2] / vb[3]) / (vb[2] / vb[3]) < 0.01 ? { w, h } : null;
  }

  fetch(cfg.source, { credentials: 'same-origin', cache: 'no-store' })
    .then((r) => r.text().then((t) => { if (!r.ok) throw new Error(t || 'The SVG could not be opened.'); return t; }))
    .then(prepare)
    .catch((e) => fail(e && e.message ? e.message : 'The SVG could not be opened. Reload the page.'));

  function prepare(text) {
    if (text.length > MAX_SOURCE) throw new Error('That SVG is over 10 MB. Ask for a smaller export.');
    if (/<!ENTITY/i.test(text)) throw new Error('That SVG declares entities, which an Affinity export never does. Export it again.');
    const xml = new DOMParser().parseFromString(text, 'image/svg+xml');
    const root = xml.documentElement;
    if (xml.getElementsByTagName('parsererror').length || !root || root.localName !== 'svg' || root.namespaceURI !== SVGNS) {
      throw new Error('This file could not be read as an SVG. Export it from Affinity again.');
    }
    /* A picture this page cannot keep would be missing from the print file
       she approves, so the file is refused rather than saved without it. */
    const lost = clean(root);
    if (lost) {
      throw new Error('This SVG has ' + (lost === 1 ? 'a picture' : lost + ' pictures') + ' linked to other files instead of embedded in it,'
        + ' so ' + (lost === 1 ? 'it' : 'they') + ' would be missing from your print file. Ask the designer to export the SVG again with the pictures embedded, or send the art back.');
    }
    st.vb = viewBoxOf(root);
    if (!st.vb) throw new Error('This SVG has no page size. Export it from Affinity again.');
    st.inches = inchesOf(root, st.vb);
    st.origAttrs = { width: root.getAttribute('width'), height: root.getAttribute('height') };

    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.setAttribute('aria-hidden', 'true');
    frame.setAttribute('tabindex', '-1');
    frame.style.cssText = 'position:absolute;left:-20000px;top:0;width:1200px;height:1200px;border:0;visibility:hidden';
    frame.srcdoc = '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" '
      + 'content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; font-src data:"></head><body style="margin:0"></body></html>';
    return new Promise((resolve, reject) => {
      let opened = false;
      frame.onload = () => {
        if (opened || !frame.contentDocument || !frame.contentDocument.body) return;
        opened = true;
        try {
          const doc = frame.contentDocument;
          st.win = frame.contentWindow;
          st.live = doc.importNode(root, true);
          /* Without a viewBox, a new width and height would crop, not scale. */
          if (!st.live.hasAttribute('viewBox')) st.live.setAttribute('viewBox', st.vb.join(' '));
          st.live.setAttribute('width', String(st.vb[2]));
          st.live.setAttribute('height', String(st.vb[3]));
          doc.body.appendChild(st.live);
          wrapLooseText(st.live);
          resolve(loadFonts());
        } catch (e) { reject(e); }
      };
      document.body.appendChild(frame);
    });
  }

  /* A word written straight inside <text> becomes its own <tspan>, which draws
     the same, so every piece of a line can be measured and replaced alike. */
  function wrapLooseText(svg) {
    for (const t of Array.prototype.slice.call(svg.getElementsByTagNameNS(SVGNS, 'text'))) {
      for (const n of Array.prototype.slice.call(t.childNodes)) {
        if (n.nodeType === 3 && /\S/.test(n.nodeValue)) {
          const s = t.ownerDocument.createElementNS(SVGNS, 'tspan');
          t.insertBefore(s, n);
          s.appendChild(n);
        }
      }
    }
  }

  /* ── 2. Fonts ──────────────────────────────────────────────────────────── */
  const GENERIC = ['serif', 'sans-serif', 'cursive', 'fantasy', 'monospace', 'system-ui', 'emoji', 'math', 'fangsong',
    'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'inherit', 'initial', 'unset', 'default'];
  /* The server's rule (art-fix.js FONT_NAME_RE): real names carry
     apostrophes, brackets, + and symbols. */
  const NAME_OK = /^(?!\s)[^\p{Cc}|<>"\\]{1,100}(?<!\s)$/u;
  /* A font name without its CSS quotes, as the server takes them off
     (art-fix.js unquote): a matching pair goes, then a stray opening quote,
     and a stray closing double quote. A closing apostrophe with no opening
     one stays: "Wizards'" is a real name. */
  const unquote = (part) => String(part).trim().replace(/^(['"])([^]*)\1$/, '$2').replace(/^(['"])(?![^]*\1$)/, '')
    .replace(/"$/, '').trim();
  /* Every non-generic name in a font-family list, usable or not. */
  function families(css) {
    const out = [];
    for (const part of String(css || '').match(/("[^"]*"|'[^']*'|[^,]+)/g) || []) {
      const s = unquote(part);
      if (s && GENERIC.indexOf(s.toLowerCase()) < 0 && out.indexOf(s) < 0) out.push(s);
    }
    return out;
  }
  const textNodes = () => Array.prototype.slice.call(st.live.querySelectorAll('tspan, textPath'));
  const hiddenPlace = (n) => !!n.closest('defs, clipPath, mask, pattern, symbol, marker');
  /* The face a text is drawn in; { unusable } when it names only fonts that
     cannot be asked for, so the page warns instead of drawing it in a
     stand-in font with no word said; null for generic fonts only. */
  function faceOf(n) {
    const cs = st.win.getComputedStyle(n);
    const all = families(cs.fontFamily);
    const names = all.filter((s) => NAME_OK.test(s)).slice(0, 4);
    if (!names.length) return all.length ? { unusable: all[0].slice(0, 100) } : null;
    const w = String(Math.min(900, Math.max(100, Math.round((parseFloat(cs.fontWeight) || 400) / 100) * 100)));
    const italic = /italic|oblique/.test(cs.fontStyle) ? 1 : 0;
    return { key: names[0] + '|' + w + '|' + italic, names, weight: w, italic };
  }
  const cssString = (s) => '"' + String(s).replace(/[\\"]/g, '\\$&').replace(/[\r\n\f]/g, ' ') + '"';
  const asDataUrl = (blob) => new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(new Error('A font could not be read.'));
    fr.readAsDataURL(blob);
  });

  function loadFonts() {
    say('Loading the fonts…');
    const faces = {};
    /* Every text, also one only used as a clip or mask: the print file is
       redrawn whole, so all of it must be in its own font. */
    for (const n of textNodes()) {
      const f = faceOf(n);
      if (f && f.unusable) { if (st.missing.indexOf(f.unusable) < 0) st.missing.push(f.unusable); }
      else if (f) faces[f.key] = f;
    }
    const list = Object.keys(faces).map((k) => faces[k]);
    return Promise.all(list.map((f) => fetch(cfg.font + '?n=' + encodeURIComponent(f.names.join('|')) + '&w=' + f.weight + '&i=' + f.italic,
      { credentials: 'same-origin' })
      .then((r) => {
        if (r.status === 404 || r.status === 400) return null;
        if (!r.ok) throw new Error('The fonts could not be fetched just now. Reload the page in a minute.');
        f.approx = r.headers.get('X-Font-Approx') === '1';
        return r.blob().then(asDataUrl);
      })
      .then((url) => { f.url = url; })))
      .then(() => {
        let css = '';
        for (const f of list) {
          const label = f.names[0] + (f.weight !== '400' ? ' (weight ' + f.weight + ')' : '') + (f.italic ? ' italic' : '');
          if (!f.url) { st.missing.push(label); continue; }
          /* Only the regular file of a bold or italic face: declared as
             regular, so the browser thickens or slants it, and she is told. */
          if (f.approx) st.approx.push(label);
          css += '@font-face{font-family:' + cssString(f.names[0]) + ';font-style:' + (f.italic && !f.approx ? 'italic' : 'normal')
            + ';font-weight:' + (f.approx ? '400' : f.weight) + ';src:url(' + f.url + ')}';
        }
        const style = st.live.ownerDocument.createElementNS(SVGNS, 'style');
        style.setAttribute('data-jt-fonts', '1');
        style.textContent = css;
        st.live.insertBefore(style, st.live.firstChild);
        const fonts = st.live.ownerDocument.fonts;
        return Promise.all(list.filter((f) => f.url).map((f) => fonts.load((f.italic ? 'italic ' : '') + f.weight + ' 40px ' + cssString(f.names[0]))))
          .then(() => fonts.ready);
      })
      .then(findLines);
  }

  /* ── 3. Lines ──────────────────────────────────────────────────────────── */
  /* A line's look, piece by piece: a word in another color, weight or font
     is its own part, retyped on its own, so no fix redraws it in its
     neighbour's style. */
  const LOOK = ['fill', 'fillOpacity', 'stroke', 'strokeWidth', 'strokeOpacity', 'fontFamily', 'fontWeight', 'fontStyle', 'fontSize',
    'fontVariant', 'fontStretch', 'textDecoration', 'letterSpacing', 'wordSpacing', 'opacity', 'baselineShift', 'paintOrder', 'filter'];
  const lookOf = (n) => { const cs = st.win.getComputedStyle(n); return LOOK.map((k) => cs[k]).join('|'); };
  const hasLists = (t) => ['x', 'y', 'dx', 'dy', 'rotate'].some((k) => String(t.getAttribute(k) || '').trim().split(/[\s,]+/).length > 1)
    || t.hasAttribute('textLength');
  function textOf(nodes) {
    return nodes.map((p) => (p.gap ? p.node.nodeValue : p.node.textContent)).join('')
      .replace(/[\r\n]/g, '').replace(/\t/g, ' ').replace(/ {2,}/g, ' ').trim();
  }
  function findLines() {
    for (const t of Array.prototype.slice.call(st.live.getElementsByTagNameNS(SVGNS, 'text'))) {
      if (hiddenPlace(t)) {
        /* Drawn where a <use> or a fill puts it, so it shows in the art; this
           page cannot follow it there. Named, so she knows it was not offered.
           Text that only shapes a clip or mask is no words to read. */
        if (!t.closest('clipPath, mask') && /\S/.test(t.textContent)) st.skipped.push(textOf([{ node: t }]));
        continue;
      }
      const paths = t.getElementsByTagNameNS(SVGNS, 'textPath');
      if (paths.length) {
        const p = paths[0];
        if (paths.length === 1 && !p.children.length && /\S/.test(p.textContent) && textOf([{ node: p }]).length <= TEXT_MAX) {
          st.lines.push({ t, path: p, text: textOf([{ node: p }]), anchor: null });
        } else if (/\S/.test(t.textContent)) st.skipped.push(textOf([{ node: t }]));
        continue;
      }
      const parts = [];
      let ok = true;
      for (const n of Array.prototype.slice.call(t.childNodes)) {
        if (n.nodeType === 3) parts.push({ gap: true, node: n });
        else if (n.nodeType === 1 && n.localName === 'tspan') { if (n.children.length) ok = false; parts.push({ node: n }); }
        else if (n.nodeType === 1 && (n.localName === 'title' || n.localName === 'desc' || n.localName === 'style')) continue;
        else if (n.nodeType === 1) ok = false;
      }
      if (!ok) { if (/\S/.test(t.textContent)) st.skipped.push(textOf([{ node: t }])); continue; }
      let cur = null;
      const first = st.lines.length;
      const measured = [];
      st.measured.set(t, measured);
      /* Every line or styled part with words, long ones left as they are too. */
      let pieces = 0;
      const done = () => {
        if (!cur || !/\S/.test(textOf(cur.nodes))) return;
        pieces++;
        cur.text = textOf(cur.nodes);
        /* Longer than a box takes: offered as it is, never cut short. */
        if (cur.text.length > TEXT_MAX) st.skipped.push(cur.text.slice(0, 60) + '…');
        else st.lines.push(cur);
      };
      for (const p of parts) {
        const count = p.gap ? 0 : p.node.getNumberOfChars();
        if (!count) { if (cur) cur.pending.push(p); continue; }
        const a = p.node.getStartPositionOfChar(0), b = p.node.getEndPositionOfChar(count - 1);
        p.x = a.x; p.y = a.y;
        measured.push(p);
        const size = parseFloat(st.win.getComputedStyle(p.node).fontSize) || 10;
        const look = lookOf(p.node);
        const sameLine = cur && Math.abs(a.y - cur.y) <= Math.max(0.5, size * 0.1);
        if (sameLine && look === cur.look) {
          cur.nodes = cur.nodes.concat(cur.pending, [p]);
          cur.pending = [];
          cur.x0 = Math.min(cur.x0, a.x, b.x);
          cur.x1 = Math.max(cur.x1, a.x, b.x);
        } else {
          const prev = sameLine ? cur : null;
          done();
          const anchor = st.win.getComputedStyle(p.node).textAnchor;
          cur = { t, nodes: [p], pending: [], y: a.y, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), look,
            anchor: anchor === 'end' ? 'right' : 'center' };
          /* A part of a line in its own style: both parts say so. */
          if (prev) { prev.part = true; cur.part = true; }
        }
      }
      done();
      /* Letter-by-letter positions on the <text> itself cover all its lines
         and parts. Retyping one would have to rewrite them and move the
         others, so a <text> like that with more than one line or styled part
         (a long one left as it is counts too) is left as it is. */
      if (hasLists(t) && pieces > 1) {
        const mine = st.lines.splice(first);
        if (mine.length) st.skipped.push(mine.map((L) => L.text).join(' / '));
      }
    }
    if (!st.lines.length) {
      throw new Error(st.skipped.length
        ? 'The words in this SVG are laid out in a way this page cannot change. Send it back to the designer.'
        : 'This SVG has no live words: they were turned into shapes. In Affinity, export the SVG again with "Text as curves" off, or send it back to the designer.');
    }
    build();
  }

  const SKIP_ATTR = { x: 1, y: 1, dx: 1, dy: 1, rotate: 1, textLength: 1, lengthAdjust: 1, 'text-anchor': 1 };
  const num = (v) => String(Math.round(v * 1000) / 1000);
  function setStyle(node, prop, value) {
    const parts = String(node.getAttribute('style') || '').split(';')
      .filter((p) => p.trim() && p.split(':')[0].trim().toLowerCase() !== prop);
    parts.push(prop + ':' + value);
    node.setAttribute('style', parts.join(';'));
    node.removeAttribute(prop);
  }
  /* Before the first edit in a <text>, every piece of it with no start of
     its own gets the start it was measured at: such a piece begins where the
     one before it ended, and a retyped line ends somewhere else. Its dx/dy
     are already in that start, so they go (a list keeps its rest, from 0).
     A <text> carrying a list of letter positions would also place the new
     letters by their number in that list, so the list is cut to its first
     value. All of it is put back once no line in it is edited. */
  function pin(n, axis, v, saved) {
    const d = 'd' + axis;
    saved.push([n, axis, n.getAttribute(axis), d, n.getAttribute(d)]);
    n.setAttribute(axis, num(v));
    const parts = String(n.getAttribute(d) || '').trim().split(/[\s,]+/).filter(Boolean);
    if (parts.length > 1) { parts[0] = '0'; n.setAttribute(d, parts.join(' ')); } else n.removeAttribute(d);
  }
  function looseText(t) {
    if (t.__jt) return;
    t.__jt = { edits: 0, attrs: null, saved: [] };
    /* Every measured piece, also those of a long line that is not offered:
       it flows on from the line before it just the same. */
    for (const p of st.measured.get(t) || []) {
      if (p.gap || p.x == null) continue;
      if (!p.node.hasAttribute('x')) pin(p.node, 'x', p.x, t.__jt.saved);
      if (!p.node.hasAttribute('y')) pin(p.node, 'y', p.y, t.__jt.saved);
    }
    if (!hasLists(t)) return;
    t.__jt.attrs = {};
    for (const k of ['x', 'y', 'dx', 'dy', 'rotate', 'textLength', 'lengthAdjust']) t.__jt.attrs[k] = t.getAttribute(k);
    for (const k of ['x', 'y']) { const v = t.getAttribute(k); if (v) t.setAttribute(k, v.trim().split(/[\s,]+/)[0]); }
    for (const k of ['dx', 'dy', 'rotate', 'textLength', 'lengthAdjust']) t.removeAttribute(k);
  }
  function putBackText(t) {
    if (!t.__jt || t.__jt.edits) return;
    const back = (n, k, v) => { if (v == null) n.removeAttribute(k); else n.setAttribute(k, v); };
    if (t.__jt.attrs) for (const k of Object.keys(t.__jt.attrs)) back(t, k, t.__jt.attrs[k]);
    for (const [n, axis, was, d, dWas] of t.__jt.saved.reverse()) { back(n, axis, was); back(n, d, dWas); }
    t.__jt = null;
  }

  function setLine(L, value, align) {
    if (L.path) {
      if (!L.edited) { L.removed = Array.prototype.slice.call(L.path.childNodes); L.edited = true; }
      L.path.textContent = value;
      return;
    }
    if (!L.edited) {
      looseText(L.t);
      const first = L.nodes.filter((p) => !p.gap)[0].node;
      const doc = L.t.ownerDocument;
      const node = doc.createElementNS(SVGNS, 'tspan');
      for (const a of Array.prototype.slice.call(first.attributes)) {
        if (!SKIP_ATTR[a.localName]) node.setAttributeNS(a.namespaceURI, a.name, a.value);
      }
      L.t.insertBefore(node, L.nodes[0].node);
      L.removed = L.nodes.map((p) => p.node);
      for (const n of L.removed) L.t.removeChild(n);
      L.node = node;
      L.edited = true;
      L.t.__jt.edits++;
    }
    const x = align === 'left' ? L.x0 : align === 'right' ? L.x1 : (L.x0 + L.x1) / 2;
    L.node.textContent = value;
    L.node.setAttribute('x', num(x));
    L.node.setAttribute('y', num(L.y));
    setStyle(L.node, 'text-anchor', align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle');
  }
  function undoLine(L) {
    if (!L.edited) return;
    if (L.path) {
      L.path.textContent = '';
      for (const n of L.removed) L.path.appendChild(n);
    } else {
      for (const n of L.removed) L.t.insertBefore(n, L.node);
      L.t.removeChild(L.node);
      L.node = null;
      L.t.__jt.edits--;
      putBackText(L.t);
    }
    L.edited = false;
  }

  /* ── 4. The page ───────────────────────────────────────────────────────── */
  const make = (tag, attrs, text) => {
    const n = document.createElement(tag);
    for (const k of Object.keys(attrs || {})) n.setAttribute(k, attrs[k]);
    if (text != null) n.textContent = text;
    return n;
  };
  function build() {
    say('');
    ui.grid.style.display = '';
    ui.form.style.display = '';
    if (st.missing.length || st.approx.length) {
      ui.fonts.style.display = '';
      ui.fonts.textContent = (st.missing.length ? 'Not in the designer\'s fonts or Google Fonts: ' + st.missing.join(', ')
        + '. The preview uses this computer\'s copy if it has one. ' : '')
        + (st.approx.length ? 'Only the regular style is on the designer\'s Fonts page for: ' + st.approx.join(', ')
        + ', so the browser thickens or slants it. ' : '')
        + 'The print file will look exactly like the preview. '
        + 'If those words look wrong, add the font on the designer\'s Fonts page (design.jtees.net) and open this page again.';
      ui.fontok.style.display = '';
    }
    st.lines.forEach((L, i) => {
      const row = make('div', { class: 'af-line' });
      row.appendChild(make('div', { class: 'af-was' }, 'Line ' + (i + 1) + (L.path ? ' (on a curve)' : '')
        + (L.part ? ' (part of a line, in its own style)' : '')));
      const input = make('input', { type: 'text', maxlength: String(TEXT_MAX), 'aria-label': 'Line ' + (i + 1) });
      input.value = L.text;
      row.appendChild(input);
      const tools = make('div', { class: 'af-tools', style: 'display:none' });
      const was = make('span', { class: 'af-was' }, 'Was: ' + L.text + ' ');
      tools.appendChild(was);
      let select = null;
      if (!L.path) {
        const lab = make('label', {}, 'Line up ');
        select = make('select');
        for (const [v, t] of [['center', 'Centered'], ['left', 'Left'], ['right', 'Right']]) select.appendChild(make('option', { value: v }, t));
        select.value = L.anchor;
        lab.appendChild(select);
        tools.appendChild(lab);
      }
      const undo = make('button', { type: 'button', class: 'btn btn-ghost' }, 'Undo');
      tools.appendChild(undo);
      row.appendChild(tools);
      ui.lines.appendChild(row);
      const apply = () => {
        const v = input.value.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, TEXT_MAX);
        if (v === L.text && !L.edited) return;
        if (v === L.text) undoLine(L);
        else setLine(L, v, select ? select.value : null);
        tools.style.display = L.edited ? '' : 'none';
        refresh();
      };
      input.addEventListener('input', apply);
      if (select) select.addEventListener('change', apply);
      undo.addEventListener('click', () => { input.value = L.text; undoLine(L); tools.style.display = 'none'; refresh(); });
    });
    if (st.skipped.length) {
      ui.lines.appendChild(make('p', { class: 'muted', style: 'font-size:13px' },
        'Laid out in a way this page cannot change, so left as they are: ' + st.skipped.map((s) => '"' + s + '"').join(', ')));
    }
    st.before = svgUrl(st.vb[2], st.vb[3], true);
    showOriginal();
    ui.before.addEventListener('change', () => {
      ui.orig.style.display = ui.before.checked ? '' : 'none';
      ui.after.style.display = ui.before.checked ? 'none' : '';
    });
    ui.replace.addEventListener('change', sizeUp);
    ui.fontokbox.addEventListener('change', canSave);
    ui.save.addEventListener('click', () => save(true));
    ui.saveonly.addEventListener('click', () => save(false));
    sizeUp();
    draw();
  }

  /* Compared as the server compares them (cleanLine): spacing alone is no change. */
  const same = (s) => String(s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  const changes = () => st.lines.filter((L) => L.edited).map((L) => ({ from: L.text, to: L.path ? L.path.textContent : L.node.textContent }))
    .filter((c) => same(c.from) !== same(c.to));
  function canSave() {
    ui.save.disabled = ui.saveonly.disabled = st.busy || !changes().length || !st.size
      || ((st.missing.length > 0 || st.approx.length > 0) && !ui.fontokbox.checked);
    ui.replace.disabled = st.busy;
  }

  let drawTimer = null;
  function refresh() { canSave(); clearTimeout(drawTimer); drawTimer = setTimeout(draw, 200); }
  /* The edited SVG as a picture: with the fonts for drawing, or without them
     (and with its own size back) for the file that is saved. */
  function svgText(w, h, withFonts) {
    const c = st.live.cloneNode(true);
    if (withFonts) { c.setAttribute('width', String(w)); c.setAttribute('height', String(h)); }
    else {
      const f = c.querySelector('style[data-jt-fonts]');
      if (f) f.parentNode.removeChild(f);
      for (const k of ['width', 'height']) { if (st.origAttrs[k] == null) c.removeAttribute(k); else c.setAttribute(k, st.origAttrs[k]); }
    }
    return new XMLSerializer().serializeToString(c);
  }
  const svgUrl = (w, h) => URL.createObjectURL(new Blob([svgText(w, h, true)], { type: 'image/svg+xml' }));
  function draw() {
    const old = ui.after.src;
    ui.after.src = svgUrl(st.vb[2], st.vb[3]);
    if (old && old.indexOf('blob:') === 0) setTimeout(() => URL.revokeObjectURL(old), 1000);
  }
  /* The designer's own picture when one is chosen to be replaced: what she is
     comparing against is what would otherwise be printed. */
  function showOriginal() {
    const pic = picture();
    ui.orig.onerror = () => { ui.orig.onerror = null; ui.orig.src = st.before; };
    ui.orig.src = pic ? pic.url : st.before;
  }
  /* The file chosen to be replaced; null for "Nothing" and for no choice yet. */
  function picture() {
    if (ui.replace.value === '') return null;
    const i = Number(ui.replace.value);
    return cfg.pictures.filter((p) => p.i === i)[0] || null;
  }
  /* The other print files named like the SVG (its own exports, with the old
     words): set aside with the one hers replaces, as the server does
     (art-fix.js alsoFor); none until she chooses. */
  function alsoSet() {
    if (ui.replace.value === '') return [];
    const r = Number(ui.replace.value);
    return (cfg.same || []).filter((i) => i !== r).map((i) => cfg.pictures.filter((p) => p.i === i)[0]).filter(Boolean);
  }
  /* The job's other final files stay as they are; if one of them still has
     the old words, that is what would be approved beside hers. */
  function showOthers() {
    const i = ui.replace.value === '' ? null : Number(ui.replace.value);
    const also = alsoSet();
    ui.also.style.display = also.length ? '' : 'none';
    ui.also.textContent = also.length ? 'Also taken off the job, as copies of this SVG with the old words (they stay in the History): '
      + also.map((p) => p.name).join(', ') + '.' : '';
    const gone = also.map((p) => p.i);
    const stay = (cfg.files || []).filter((f) => f.i !== i && gone.indexOf(f.i) < 0).map((f) => f.name);
    ui.others.style.display = stay.length ? '' : 'none';
    ui.others.textContent = stay.length ? 'Staying on the job as they are: ' + stay.join(', ')
      + '. If any of them has the words you fixed, choose it above, or send the art back instead.' : '';
  }

  /* The print file's size: the picture it replaces, when that has the same
     shape (Affinity's own export of the same page); else the SVG page at its
     own print size when it says one; else the page made as long as that
     picture, or at least cfg.minLong pixels, so a page written in small
     numbers never becomes a small print file. A size that is a guess, or
     that carries no print size (dpi), is said under the menu. */
  function sizeUp() {
    showOriginal();
    showOthers();
    const vw = st.vb[2], vh = st.vb[3];
    if (ui.replace.value === '') {
      st.size = null;
      ui.size.textContent = 'Choose which file your print file replaces.';
      canSave();
      return;
    }
    const pic = picture();
    let opened = false;   // his picture was opened, so its missing dpi is known, not a failed read
    /* dpi: the print resolution, so the fixed file prints at the size meant;
       scaled with the pixels. warn: said after the size when it is a guess. */
    const fit = (w, h, why, dpi, warn) => {
      let s = 1;
      if (w * h > MAX_PIXELS) s = Math.sqrt(MAX_PIXELS / (w * h));
      st.size = { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
      st.dpi = dpi ? dpi * (st.size.w / w) : null;
      const inches = st.dpi ? ', ' + (st.size.w / st.dpi).toFixed(2) + ' x ' + (st.size.h / st.dpi).toFixed(2) + ' in at ' + Math.round(st.dpi) + ' dpi' : '';
      /* With no dpi, print software guesses 72 and prints it far too big. */
      const noDpi = st.dpi ? '' : pic && opened ? ' ' + pic.name + ' carries no print size (dpi), so this file will not either.'
        : ' It carries no print size (dpi), so set its size when you print it.';
      ui.size.textContent = 'Your print file: ' + st.size.w + ' x ' + st.size.h + ' pixels' + inches + (why ? ' (' + why + ')' : '')
        + (s < 1 ? '. Made smaller to fit, as the page is very large' : '') + '.' + noDpi + (warn || '');
      canSave();
    };
    /* The SVG page at `long` pixels on its long side (never smaller than it
       is); `dpi` is the resolution at `long`, scaled to the side it gets. */
    const page = (long, why, dpi, warn) => {
      const k = Math.max(1, long / Math.max(vw, vh)), got = Math.max(vw, vh) * k;
      fit(vw * k, vh * k, why, dpi ? dpi * got / long : null, warn);
    };
    const minLong = cfg.minLong > 0 ? cfg.minLong : 3600;
    const big = 'the SVG page, made ' + minLong + ' pixels on its long side to print sharp';
    /* The SVG page at the print size it says (st.inches): at `dpi` (300 when
       none is known), and never under minLong pixels, so it prints that size. */
    const ownSize = 'the SVG page at its own print size';
    const own = (why, dpi) => {
      const longIn = Math.max(st.inches.w, st.inches.h);
      const px = Math.max(minLong, longIn * (dpi > 0 ? dpi : 300));
      page(px, why, px / longIn);
    };
    if (!pic) return st.inches ? own(ownSize) : page(minLong, big);
    if (!pic.picture) {
      const why = pic.name + ' cannot be measured here, so ';
      return st.inches ? own(why + ownSize) : page(minLong, why + big);
    }
    st.size = null;
    canSave();
    ui.size.textContent = 'Working out the size…';
    const img = new Image();
    img.onload = () => {
      if (picture() !== pic) return;
      opened = true;
      const nw = img.naturalWidth, nh = img.naturalHeight;
      const same = Math.abs(nw / nh - vw / vh) / (vw / vh) < 0.01;
      /* His dpi; else, when the page says its print size, the dpi that puts
         his pixels across it. */
      if (same && pic.dpi > 0) return fit(nw, nh, 'the same as ' + pic.name, pic.dpi);
      if (same && st.inches) {
        return fit(nw, nh, 'the same as ' + pic.name, nw / st.inches.w, ' ' + pic.name
          + ' carries no print size (dpi), so its dpi is worked out from the size the SVG page says; check it before it is printed.');
      }
      if (same) return fit(nw, nh, 'the same as ' + pic.name, null);
      /* Another shape (a bleed, a crop): the page at its own print size when
         it says one. Else the page as long as his picture, at his dpi, never
         under minLong; a bleed or crop can make that a little off, so she
         is told to check it. */
      if (st.inches) return own(pic.name + ' is a different shape, so ' + ownSize, pic.dpi > 0 ? pic.dpi : null);
      const long = Math.max(nw, nh), to = Math.max(long, minLong);
      page(to, pic.name + ' is a different shape, so the SVG page, as long as ' + pic.name, pic.dpi > 0 ? pic.dpi * to / long : null,
        ' The two may not line up exactly (a bleed or a crop), so check the print size before it is printed.');
    };
    img.onerror = () => {
      if (picture() !== pic) return;
      const why = pic.name + ' could not be opened, so ';
      if (st.inches) own(why + ownSize); else page(minLong, why + big);
    };
    img.src = pic.url;
  }

  /* ── 5. Save ───────────────────────────────────────────────────────────── */
  /* The PNG with its print resolution written in (a pHYs chunk right after
     IHDR, any other dropped): a canvas writes none, and print software then
     guesses 72 dpi and prints it four times too big. */
  const CRC = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (u8) => { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function withDpi(blob, dpi) {
    if (!(dpi > 0)) return Promise.resolve(blob);
    return blob.arrayBuffer().then((ab) => {
      const b = new Uint8Array(ab), dv = new DataView(ab);
      if (b.length < 33 || dv.getUint32(12) !== 0x49484452) return blob;
      const ppm = Math.round(dpi / 0.0254);
      const phys = new Uint8Array(21), pv = new DataView(phys.buffer);
      pv.setUint32(0, 9); phys.set([0x70, 0x48, 0x59, 0x73], 4); pv.setUint32(8, ppm); pv.setUint32(12, ppm); phys[16] = 1;
      pv.setUint32(17, crc32(phys.subarray(4, 17)));
      const parts = [b.subarray(0, 33), phys];
      for (let p = 33; p + 12 <= b.length;) {
        const len = dv.getUint32(p), end = p + 12 + len;
        if (end > b.length) return blob;
        if (dv.getUint32(p + 4) !== 0x70485973) parts.push(b.subarray(p, end));
        p = end;
      }
      return new Blob(parts, { type: 'image/png' });
    });
  }
  /* Some browsers say a picture has loaded before the fonts inside it are
     drawn. It is drawn small until two drawings a moment apart match, so
     the print file is made only once its words are in their own fonts. */
  function settled(img, w, h) {
    const k = Math.min(1, 480 / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    const ctx = c.getContext('2d');
    if (!ctx) return Promise.resolve();
    const look = () => { ctx.clearRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height); return ctx.getImageData(0, 0, c.width, c.height).data; };
    const alike = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
    return new Promise((resolve, reject) => {
      let last, tries = 0;
      const step = () => {
        let now;
        try { now = look(); } catch (e) { return resolve(); }
        if (last && alike(last, now)) return resolve();
        last = now;
        if (++tries >= 12) return reject(new Error('fonts'));
        setTimeout(() => requestAnimationFrame(step), 150);
      };
      step();
    });
  }
  function printFile(w, h) {
    return new Promise((resolve, reject) => {
      const url = svgUrl(w, h);
      const img = new Image();
      img.onload = () => {
        (img.decode ? img.decode().catch(() => {}) : Promise.resolve()).then(() => settled(img, w, h)).then(() => {
          try {
            const c = document.createElement('canvas');
            c.width = w; c.height = h;
            const ctx = c.getContext('2d');
            if (!ctx) throw new Error('too-big');
            ctx.drawImage(img, 0, 0, w, h);
            c.toBlob((b) => { URL.revokeObjectURL(url); b ? resolve(b) : reject(new Error('too-big')); }, 'image/png');
          } catch (e) { URL.revokeObjectURL(url); reject(e); }
        }, (e) => { URL.revokeObjectURL(url); reject(e); });
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('draw')); };
      img.src = url;
    });
  }
  function upload(blob, name) {
    return fetch(cfg.signature, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then((r) => { if (!r.ok) throw new Error('The upload could not start. Reload the page and try again.'); return r.json(); })
      .then((sig) => {
        const fd = new FormData();
        fd.append('file', blob, name);
        fd.append('api_key', sig.apiKey); fd.append('timestamp', sig.timestamp);
        fd.append('folder', sig.folder); fd.append('signature', sig.signature);
        return window.jtCldUpload(sig.cloud, fd, name);
      })
      .then((r) => r.json())
      .then((d) => {
        if (!d || !d.secure_url) throw new Error('The upload did not work' + (d && d.error && d.error.message ? ' (' + d.error.message + ')' : '') + '. Try again.');
        return d.secure_url;
      });
  }
  const baseName = (s) => String(s || 'art').replace(/\.[A-Za-z0-9]{2,5}$/, '').replace(/\s*\((fixed|edited)\)$/i, '').trim().slice(0, 100) || 'art';
  const CHANGES_MAX = 60;
  /* A save's progress, and why it stopped, sit next to the buttons, where she
     is looking (the line at the top may be off the screen). */
  function near(msg, bad) {
    ui.saving.textContent = msg;
    ui.saving.style.color = bad ? '#b71c1c' : '';
    ui.saving.style.fontWeight = bad ? '600' : '';
  }
  /* Before anything is uploaded: would the server take this save now? */
  function preCheck(fields) {
    const body = new URLSearchParams(Object.assign({ check: '1' }, fields));
    return fetch(ui.form.action, { method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: body.toString() })
      .then((r) => r.json().catch(() => null).then((j) => {
        if (r.ok && j && j.ok) return;
        throw new Error(j && j.msg ? j.msg : 'That did not save. Try again.');
      }), () => { throw new Error('The server could not be reached, so nothing was saved. Try again.'); });
  }
  function save(approve) {
    const list = changes();
    if (st.busy || !list.length || !st.size) return;
    if (list.length > CHANGES_MAX) {
      near('More than ' + CHANGES_MAX + ' lines are changed. Undo some, save, then open the page again for the rest.', true);
      return;
    }
    /* Everything the save is made from is fixed here: the menu is locked
       while it runs, and the choice it started with is the one posted. */
    const pic = picture();
    const replace = ui.replace.value;
    /* The files shown as also taken off: the server checks they still are. */
    const alsoWas = JSON.stringify(alsoSet().map((p) => p.url));
    const size = { w: st.size.w, h: st.size.h }, dpi = st.dpi;
    st.busy = true;
    canSave();
    near('Checking…');
    const pngName = baseName(pic ? pic.name : cfg.svgName) + ' (fixed).png';
    const svgName = baseName(cfg.svgName) + ' (fixed).svg';
    const f = ui.form;
    preCheck({ svg_was: f.elements.svg_was.value, replace, replace_was: pic ? pic.url : '', also_was: alsoWas, changes: JSON.stringify(list) })
      .then(() => {
        near('Making the print file…');
        return printFile(size.w, size.h).catch((e) => {
          throw new Error(e && e.message === 'too-big'
            ? 'This browser could not make a picture that big. Open this page in Chrome and try again.'
            : e && e.message === 'fonts'
              ? 'The fonts had not finished drawing, so the print file was not made. Try again; if it keeps happening, use Chrome.'
              : 'The print file could not be made. Try again; if it keeps failing, send the art back to the designer.');
        });
      })
      .then((png) => withDpi(png, dpi))
      .then((png) => {
        /* Both files are checked before either goes up, so a refused upload
           never leaves the other stored for nothing. */
        const svg = new Blob([svgText(0, 0, false)], { type: 'image/svg+xml' });
        const tooBig = (b, what) => 'The ' + what + ' is ' + (b.size / 1048576).toFixed(1) + ' MB, more than the 10 MB our file storage takes. Nothing was saved.';
        if (png.size > cfg.maxBytes) throw new Error(tooBig(png, 'print file'));
        if (svg.size > cfg.maxBytes) throw new Error(tooBig(svg, 'fixed SVG') + ' Ask the designer for a smaller export.');
        near('Uploading…');
        return upload(png, pngName).then((pngUrl) => upload(svg, svgName).then((svgUrl) => ({ pngUrl, svgUrl })));
      })
      .then((r) => {
        near('Saving…');
        f.elements.png_url.value = r.pngUrl;
        f.elements.png_name.value = pngName;
        f.elements.svg_url.value = r.svgUrl;
        f.elements.svg_name.value = svgName;
        f.elements.replace.value = replace;
        f.elements.replace_was.value = pic ? pic.url : '';
        f.elements.also_was.value = alsoWas;
        f.elements.changes.value = JSON.stringify(list);
        f.elements.approve.value = approve ? '1' : '';
        f.submit();
      })
      .catch((e) => {
        st.busy = false;
        near(e && e.message ? e.message : 'That did not save. Try again.', true);
        canSave();
      });
  }
})();
