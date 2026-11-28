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
    lines: el('lines'), form: el('form'), replace: el('replace'), size: el('size'), fontok: el('fontok'),
    fontokbox: el('fontokbox'), save: el('save'), saveonly: el('saveonly'), saving: el('saving'),
  };
  const st = { live: null, win: null, lines: [], skipped: [], missing: [], vb: null, origAttrs: {}, size: null, busy: false };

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
  function clean(root) {
    const all = [root].concat(Array.prototype.slice.call(root.getElementsByTagName('*')));
    for (const e of all) {
      if (DROP.indexOf(e.localName) >= 0) { if (e.parentNode) e.parentNode.removeChild(e); continue; }
      for (const a of Array.prototype.slice.call(e.attributes)) {
        const n = a.localName.toLowerCase();
        if (n.indexOf('on') === 0 || (n === 'href' && !SAFE_HREF.test(String(a.value).trim()))) e.removeAttributeNode(a);
      }
    }
  }
  function viewBoxOf(root) {
    const v = String(root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if (v.length === 4 && v.every(isFinite) && v[2] > 0 && v[3] > 0) return v;
    const w = parseFloat(root.getAttribute('width')), h = parseFloat(root.getAttribute('height'));
    if (/^[\d.]+(px)?$/.test(String(root.getAttribute('width') || '')) && w > 0 && h > 0) return [0, 0, w, h];
    return null;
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
    clean(root);
    st.vb = viewBoxOf(root);
    if (!st.vb) throw new Error('This SVG has no page size. Export it from Affinity again.');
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
    'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'inherit', 'initial', 'unset'];
  const NAME_OK = /^[\p{L}\p{N} ._'-]{1,100}$/u;
  function families(css) {
    const out = [];
    for (const part of String(css || '').match(/("[^"]*"|'[^']*'|[^,]+)/g) || []) {
      const s = part.trim().replace(/^["']|["']$/g, '').trim();
      if (s && GENERIC.indexOf(s.toLowerCase()) < 0 && NAME_OK.test(s) && out.indexOf(s) < 0) out.push(s);
    }
    return out.slice(0, 4);
  }
  const textNodes = () => Array.prototype.slice.call(st.live.querySelectorAll('tspan, textPath'));
  const hiddenPlace = (n) => !!n.closest('defs, clipPath, mask, pattern, symbol, marker');
  function faceOf(n) {
    const cs = st.win.getComputedStyle(n);
    const names = families(cs.fontFamily);
    if (!names.length) return null;
    const w = String(Math.round((parseFloat(cs.fontWeight) || 400) / 100) * 100);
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
    for (const n of textNodes()) {
      if (hiddenPlace(n)) continue;
      const f = faceOf(n);
      if (f) faces[f.key] = f;
    }
    const list = Object.keys(faces).map((k) => faces[k]);
    return Promise.all(list.map((f) => fetch(cfg.font + '?n=' + encodeURIComponent(f.names.join('|')) + '&w=' + f.weight + '&i=' + f.italic,
      { credentials: 'same-origin' })
      .then((r) => {
        if (r.status === 404) return null;
        if (!r.ok) throw new Error('The fonts could not be fetched just now. Reload the page in a minute.');
        return r.blob().then(asDataUrl);
      })
      .then((url) => { f.url = url; })))
      .then(() => {
        let css = '';
        for (const f of list) {
          if (!f.url) { st.missing.push(f.names[0] + (f.weight !== '400' ? ' (weight ' + f.weight + ')' : '') + (f.italic ? ' italic' : '')); continue; }
          css += '@font-face{font-family:' + cssString(f.names[0]) + ';font-style:' + (f.italic ? 'italic' : 'normal')
            + ';font-weight:' + f.weight + ';src:url(' + f.url + ')}';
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
  function textOf(nodes) {
    return nodes.map((p) => (p.gap ? p.node.nodeValue : p.node.textContent)).join('')
      .replace(/[\r\n]/g, '').replace(/\t/g, ' ').replace(/ {2,}/g, ' ').trim();
  }
  function findLines() {
    for (const t of Array.prototype.slice.call(st.live.getElementsByTagNameNS(SVGNS, 'text'))) {
      if (hiddenPlace(t)) continue;
      const paths = t.getElementsByTagNameNS(SVGNS, 'textPath');
      if (paths.length) {
        const p = paths[0];
        if (paths.length === 1 && !p.children.length && /\S/.test(p.textContent)) {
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
      const done = () => { if (cur && /\S/.test(textOf(cur.nodes))) { cur.text = textOf(cur.nodes); st.lines.push(cur); } };
      for (const p of parts) {
        const count = p.gap ? 0 : p.node.getNumberOfChars();
        if (!count) { if (cur) cur.pending.push(p); continue; }
        const a = p.node.getStartPositionOfChar(0), b = p.node.getEndPositionOfChar(count - 1);
        p.x = a.x; p.y = a.y;
        const size = parseFloat(st.win.getComputedStyle(p.node).fontSize) || 10;
        if (cur && Math.abs(a.y - cur.y) <= Math.max(0.5, size * 0.1)) {
          cur.nodes = cur.nodes.concat(cur.pending, [p]);
          cur.pending = [];
          cur.x0 = Math.min(cur.x0, a.x, b.x);
          cur.x1 = Math.max(cur.x1, a.x, b.x);
        } else {
          done();
          const anchor = st.win.getComputedStyle(p.node).textAnchor;
          cur = { t, nodes: [p], pending: [], y: a.y, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x),
            anchor: anchor === 'end' ? 'right' : 'center' };
        }
      }
      done();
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
  /* A <text> carrying a list of letter positions would place the new letters
     by their number in that list. Before its first edit, every piece of it
     gets its own start, and the list is cut to its first value. Put back once
     no line in it is edited. */
  function looseText(t) {
    if (t.__jt) return;
    const many = ['x', 'y', 'dx', 'dy', 'rotate'].some((k) => String(t.getAttribute(k) || '').trim().split(/[\s,]+/).length > 1)
      || t.hasAttribute('textLength');
    t.__jt = { edits: 0, attrs: null, added: [] };
    if (!many) return;
    t.__jt.attrs = {};
    for (const k of ['x', 'y', 'dx', 'dy', 'rotate', 'textLength', 'lengthAdjust']) t.__jt.attrs[k] = t.getAttribute(k);
    for (const L of st.lines) {
      if (L.t !== t || L.path) continue;
      for (const p of L.nodes) {
        if (p.gap || p.x == null || p.node.hasAttribute('x')) continue;
        p.node.setAttribute('x', num(p.x));
        p.node.setAttribute('y', num(p.y));
        t.__jt.added.push(p.node);
      }
    }
    for (const k of ['x', 'y']) { const v = t.getAttribute(k); if (v) t.setAttribute(k, v.trim().split(/[\s,]+/)[0]); }
    for (const k of ['dx', 'dy', 'rotate', 'textLength', 'lengthAdjust']) t.removeAttribute(k);
  }
  function putBackText(t) {
    if (!t.__jt || t.__jt.edits || !t.__jt.attrs) return;
    for (const k of Object.keys(t.__jt.attrs)) { if (t.__jt.attrs[k] == null) t.removeAttribute(k); else t.setAttribute(k, t.__jt.attrs[k]); }
    for (const n of t.__jt.added) { n.removeAttribute('x'); n.removeAttribute('y'); }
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
    if (st.missing.length) {
      ui.fonts.style.display = '';
      ui.fonts.textContent = 'Not in the designer\'s fonts or Google Fonts: ' + st.missing.join(', ')
        + '. The preview uses this computer\'s copy if it has one, and the print file will look exactly like the preview. '
        + 'If those words look wrong, add the font on the designer\'s Fonts page (design.jtees.net) and open this page again.';
      ui.fontok.style.display = '';
    }
    st.lines.forEach((L, i) => {
      const row = make('div', { class: 'af-line' });
      row.appendChild(make('div', { class: 'af-was' }, 'Line ' + (i + 1) + (L.path ? ' (on a curve)' : '')));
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

  const changes = () => st.lines.filter((L) => L.edited).map((L) => ({ from: L.text, to: L.path ? L.path.textContent : L.node.textContent }))
    .filter((c) => c.from !== c.to);
  function canSave() {
    ui.save.disabled = ui.saveonly.disabled = st.busy || !changes().length || !st.size || (st.missing.length > 0 && !ui.fontokbox.checked);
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
  function picture() {
    const i = Number(ui.replace.value);
    return cfg.pictures.filter((p) => p.i === i)[0] || null;
  }

  /* The print file's size: the picture it replaces, when that has the same
     shape (Affinity's own export of the same page), else the SVG's own page. */
  function sizeUp() {
    showOriginal();
    const vw = st.vb[2], vh = st.vb[3];
    const fit = (w, h, why) => {
      let s = 1;
      if (w * h > MAX_PIXELS) s = Math.sqrt(MAX_PIXELS / (w * h));
      st.size = { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
      ui.size.textContent = 'Your print file: ' + st.size.w + ' x ' + st.size.h + ' pixels' + (why ? ' (' + why + ')' : '')
        + (s < 1 ? '. Made smaller to fit, as the page is very large' : '') + '.';
      canSave();
    };
    const pic = picture();
    if (!pic) return fit(vw, vh, 'the size of the SVG page');
    st.size = null;
    canSave();
    ui.size.textContent = 'Working out the size…';
    const img = new Image();
    img.onload = () => {
      const same = Math.abs(img.naturalWidth / img.naturalHeight - vw / vh) / (vw / vh) < 0.01;
      if (same) fit(img.naturalWidth, img.naturalHeight, 'the same as ' + pic.name);
      else fit(vw, vh, pic.name + ' is a different shape, so the size of the SVG page');
    };
    img.onerror = () => fit(vw, vh, 'the size of the SVG page');
    img.src = pic.url;
  }

  /* ── 5. Save ───────────────────────────────────────────────────────────── */
  function printFile(w, h) {
    return new Promise((resolve, reject) => {
      const url = svgUrl(w, h);
      const img = new Image();
      img.onload = () => {
        (img.decode ? img.decode().catch(() => {}) : Promise.resolve()).then(() => {
          try {
            const c = document.createElement('canvas');
            c.width = w; c.height = h;
            const ctx = c.getContext('2d');
            if (!ctx) throw new Error('canvas');
            ctx.drawImage(img, 0, 0, w, h);
            c.toBlob((b) => { URL.revokeObjectURL(url); b ? resolve(b) : reject(new Error('canvas')); }, 'image/png');
          } catch (e) { URL.revokeObjectURL(url); reject(e); }
        });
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
  function save(approve) {
    const list = changes();
    if (st.busy || !list.length || !st.size) return;
    st.busy = true;
    canSave();
    ui.saving.textContent = 'Making the print file…';
    const pic = picture();
    const pngName = baseName(pic ? pic.name : cfg.svgName) + ' (fixed).png';
    const svgName = baseName(cfg.svgName) + ' (fixed).svg';
    const f = ui.form;
    printFile(st.size.w, st.size.h)
      .catch(() => { throw new Error('This browser could not make a picture that big. Open this page in Chrome and try again.'); })
      .then((png) => {
        if (png.size > cfg.maxBytes) {
          throw new Error('The print file is ' + (png.size / 1048576).toFixed(1) + ' MB, more than the 10 MB our file storage takes. Nothing was saved.');
        }
        ui.saving.textContent = 'Uploading…';
        return upload(png, pngName).then((pngUrl) => {
          const svg = new Blob([svgText(0, 0, false)], { type: 'image/svg+xml' });
          return upload(svg, svgName).then((svgUrl) => ({ pngUrl, svgUrl }));
        });
      })
      .then((r) => {
        ui.saving.textContent = 'Saving…';
        f.elements.png_url.value = r.pngUrl;
        f.elements.png_name.value = pngName;
        f.elements.svg_url.value = r.svgUrl;
        f.elements.svg_name.value = svgName;
        f.elements.replace_was.value = pic ? pic.url : '';
        f.elements.changes.value = JSON.stringify(list);
        f.elements.approve.value = approve ? '1' : '';
        f.submit();
      })
      .catch((e) => {
        st.busy = false;
        ui.saving.textContent = '';
        fail(e && e.message ? e.message : 'That did not save. Try again.');
        canSave();
      });
  }
})();
