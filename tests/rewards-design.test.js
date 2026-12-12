'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const mail=require('../tools/lib/rewards-messages');
test('all rewards emails follow the campaign template and use the shop sender footer',()=>{
  const drafts=[...mail.holiday,...mail.quarters,...mail.examples()];
  assert.equal(drafts.length,10);
  for (const m of drafts) {
    const {html,subject,marketing,promo}=mail.render(m);
    assert.equal(subject,m.subject);
    assert.equal(marketing,true);
    assert.equal(promo,false);
    assert.match(html,/logo-current-900.png/);
    assert.equal((html.match(/<img /g)||[]).length,4);
    assert.equal((html.match(/alt="[^"]+"/g)||[]).length,4);
    assert.ok(html.includes('href="'+m.url+'"'));
    assert.doesNotMatch(html,/undefined|unsubscribe\?|<script/i);
    assert.equal(html.includes('JTEES25'),mail.holiday.includes(m));
  }
  assert.throws(()=>mail.render({...drafts[0],url:'https://example.test/'}));
  assert.match(mail.render({...drafts[4],text:'<img>'}).html,/&lt;img&gt;/);
});
