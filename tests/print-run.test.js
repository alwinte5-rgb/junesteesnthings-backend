'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const render = require('../print-run');
const html = render(['Quote A', 'Studio 4', 'Quote A'], String);
const script = html.split('<script>')[1].split('</script>')[0];

function desk() {
  const fields = {};
  const document = {
    getElementById(id) {
      return fields[id] ||= {
        value: ({ place: 'Tee front', method: 'DTF', sw: 22, sh: 24, gap: .25, edge: .25 })[id],
        add() {}, replaceChildren() {}, append() {}, setAttribute() {},
      };
    },
    createElement() { return { append() {}, setAttribute() {} }; },
  };
  const context = vm.createContext({ document, Option: class {}, TextEncoder, TextDecoder, Blob });
  vm.runInContext(script, context);
  return { fields, run: code => vm.runInContext(code, context) };
}

test('active job options are distinct and escaped inside the frame', () => {
  assert.equal(html.split('value="Quote A"').length, 2);
  assert.ok(html.includes('value="Studio 4"'));
  const page = render(['</option><img src=x>'], s => s.replaceAll('<', '&lt;'));
  assert.ok(!page.includes('<img src=x>'));
});

test('mixed placements preserve counts, spacing, boundaries and map numbers', () => {
  const { run } = desk();
  const pages = run('pack([{id:"A",w:3300,h:3000,qty:3},{id:"B",w:900,h:800,qty:6}],6600,7200,75,75)');
  const all = Array.from(pages).flatMap(p => p.items);
  assert.equal(all.length, 9);
  assert.equal(all.filter(x => x.id === 'B').length, 6);
  assert.equal(new Set(all.map(x => x.n)).size, 9);
  assert.equal(pages.length, 2);
  for (const p of pages) for (const i of p.items) {
    assert.ok(i.x >= 75 && i.y >= 75 && i.x+i.w+75 <= p.W && i.y+i.h+75 <= p.H && p.H <= 7200);
    for (const j of p.items) if (i !== j)
      assert.ok(i.x+i.w+75 <= j.x || j.x+j.w+75 <= i.x || i.y+i.h+75 <= j.y || j.y+j.h+75 <= i.y);
  }
  assert.throws(() => run('pack([{w:6600,h:1,qty:1}],6600,7200,75,75)'), /exceeds/);
});

test('screen runs reject PNG, preserve SVG and PDF, and exclude unchecked jobs', async () => {
  const { fields, run } = desk();
  fields.method.value = 'Screen print';
  run("document.getElementById('qty').value = 2");
  const submit = async (id, name, data) => {
    fields.order.value = id;
    fields.art.files = [Object.assign(new Blob([data]), { name })];
    await fields.add.onsubmit({preventDefault() {}});
  };
  await submit('Quote A', 'bad.png', 'png');
  assert.match(fields.msg.textContent, /SVG or PDF/);
  await submit('Quote A', 'logo.svg', '<svg></svg>');
  await submit('Studio 4', 'art.pdf', '%PDF-1.5');
  await submit('Studio 5', 'hold.pdf', '%PDF-1.4');
  run("jobs[2].on=false;plan();save=files=>globalThis.result=files; document.querySelector=()=>({})");
  assert.equal(fields.dtf.disabled, true);
  await fields.sp.onclick();
  const result = run('result');
  assert.equal(result.length, 3);
  assert.equal(Buffer.from(result[0][1]).toString(), '<svg></svg>');
  assert.equal(Buffer.from(result[1][1]).toString(), '%PDF-1.5');
  assert.doesNotMatch(Buffer.from(result[2][1]).toString(), /Studio 5/);
});

test('mixed sizes split once per placement and skip optional items', () => {
  const items = [{optional:true}, {qty:10, size_mix:{'3T':1,YS:2,M:2,XL:1,'2XL':4}, named_front:true}];
  const lines = render.plan(items,null,()=>[
    {loc:'front',method:{title:'DTF Chest Logo'}},
    {loc:'back',method:{title:'Screen Printing'}}
  ]);
  assert.deepEqual(lines.map(l=>l.place),['Left chest','Full back']);
  for (const line of lines) {
    assert.ok(line.ready);
    assert.deepEqual(line.rows.map(r=>[r.group,r.qty]),[[0,1],[2,2],[4,3],[5,4]]);
  }
});
test('mismatches and unknown sizes need review, legacy fronts need confirmation', () => {
  const lines = render.plan([{qty:4,size_mix:{S:2}}, {qty:1,size:'6XL'},
    {qty:1,size:'M',method_id:1}],null,()=>[{loc:'front',method:{title:'DTF'}}]);
  assert.deepEqual(lines.map(l=>l.ready),[false,false,true]);
  assert.equal(lines[2].place,'');
});
test('order data cannot close the script or include arbitrary file hosts', () => {
  const lines = render.plan([{name:'</script><img>',qty:2,size:'YM',method:'DTF',placement:'back',
    files:[{url:'https://example.org/test.png',name:'test.png'}]}],null,()=>[]);
  assert.deepEqual(lines[0].assets,[]);
  assert.ok(!render([],String,lines).includes('</script><img>'));
});

test('names distinguish repeated customers without exposing codes in picker labels', () => {
  const ids = ['Quote A','Studio 2'];
  const page = render(ids, s=>s.replaceAll('<','&lt;'),ids.map(id=>({id,customer:'Pat <D>'})));
  assert.ok(page.includes('value="Quote A">Pat &lt;D></option>'));
  assert.ok(page.includes('value="Studio 2">Pat &lt;D> · Job 2</option>'));
});

test('team sizes only fill missing breakdowns with matching totals', () => {
  const items = [{qty:4}, {qty:4,size_mix:{XL:4}}, {qty:5}];
  const tally = {YS:1,M:3};
  const lines = render.plan(items,null,()=>[{loc:'back',method:{title:'DTF'}}],[tally,tally,tally]);
  assert.deepEqual(lines.map(l=>l.fromTeam),[true,false,true]);
  assert.deepEqual(lines.map(l=>l.ready),[true,true,false]);
  assert.deepEqual(lines[0].rows.map(r=>r.qty),[1,3]);
  assert.equal(lines[1].rows[0].qty,4);
});
