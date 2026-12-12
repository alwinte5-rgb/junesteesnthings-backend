'use strict';
const {CHRISTMAS,START,TIERS}=require('./rewards-policy');
const dates=[
  [CHRISTMAS.starts_at,'A $25 thank-you from June’s Tees & Things',
   'From family reunion shirts to the first hoodie with your business logo, you’ve trusted us with designs that mean something to you. Thank you for supporting our Chicago shop. Here’s $25 toward your next project.'],
  ['2027-01-17','Two weeks left to use your $25 offer',
   'Need fresh uniforms for your team or shirts for a school event? Send us your idea, sizes and deadline. We’ll help you plan the order.'],
  ['2027-01-29','Your $25 offer ends Sunday, January 31',
   'Already picked the design for your next order? There’s still time to save $25. If you’re working toward an event date, check with us about turnaround before ordering.']
];
const holiday=dates.map(([date,subject,intro],i)=>({
  id:i===0?'jtees25-2026':'jtees25-'+date,date,subject,
  text:intro+' Use '+CHRISTMAS.code+' on an eligible order of $'+CHRISTMAS.min_order+
    ' or more through January 31, 2027, Chicago time. One use per customer, limited to '+
    CHRISTMAS.max_uses.toLocaleString('en-US')+' uses overall. Cannot be combined with another discount.',
  action:'Start an order',url:'https://www.jtees.net/'
}));
const quarters=[
  ['January','Put your logo to work','Outfitting new hires or refreshing your uniforms? Send us your logo and team sizes for a print or embroidery quote.'],
  ['April','Who’s cheering for your graduate?','Bring us a favorite photo, school colors and the ceremony date. We’ll help you plan matching shirts for everyone showing up for your graduate.'],
  ['July','Get the whole crew together','From the smallest cousin to the family historian, everyone gets a shirt. Send your reunion date and a rough headcount to get started.'],
  ['October','Make your holiday gifts personal','Embroidered names and custom mugs make thoughtful gifts for a team. Share your quantity and gift date so we can plan ahead.']
].map(([date,subject,text])=>({date,subject,text,action:'Request a quote',url:'https://www.jtees.net/contact'}));

// Return draft copy only. Do not put a balance, email address or sign-in
// token into an email subject or link.
function notices(today,member,previous) {
  const tiers=TIERS[member.shared?'business':'retail'];
  const index=tiers.findIndex(t=>t.name===member.tier);
  if (today<START || member.paused || index<0) return [];
  const msg=(subject,text)=>({subject,text,action:'View my rewards',url:'https://design.jtees.net/account.php#rewards'});
  const rate=tiers[index].rate;
  if (!previous) return [msg('Welcome to June’s Tees rewards',
    'You earn '+rate+'% back on eligible purchases once your order is complete and paid in full. Sign in with the email you used for your order to see your progress.')];
  const prior=tiers.findIndex(t=>t.name===previous.tier);
  if (prior>=0 && index>prior && member.shared===previous.shared) return [msg('You reached '+member.tier+'!',
    'Your new rate is '+rate+'% back on eligible purchases. Your tier follows your qualifying spend over the last 12 months.')];
  if (member.balance>=500 && today.endsWith('-01') && previous.lastReminder!==today.slice(0,7)) {
    return [msg('You have rewards ready to use',
      'Sign in before checkout to see your '+(member.shared?'shared business':'available')+' credit. Use at least $5 and up to 20% of an eligible purchase. Choose one offer per order.')];
  }
  return [];
}
const sample={shared:false,tier:'Member',balance:1000};
function examples() {
  return [...notices(START,sample,null),...notices('2027-02-01',sample,sample),
    ...notices('2027-02-01',{...sample,tier:'Gold'},sample)];
}
// The same subject may describe different retail and business rates.
function previewVariants(rows) {
  return [...new Map(rows.map(({draft})=>[
    JSON.stringify([draft.subject,draft.text,draft.action,draft.url]),draft
  ])).values()];
}
// Match the shop's reintroduction campaign. The shared sendEmail function
// owns recipient-specific unsubscribe links, opt-outs and postal footers.
const themes={
  'jtees25-2026':['A holiday thank-you','embroidery','family-aint','tumblers'],
  'jtees25-2027-01-17':['Your January offer','work-kennedy','school-team','embroidery'],
  'jtees25-2027-01-29':['Final weekend','work-stacks','tumblers','work-meaq'],
  January:['Business essentials','embroidery','work-kennedy','work-meaq'],
  April:['Graduation season','school-kinder','designer-print','school-team'],
  July:['Reunion season','work-meaq','family-aint','print-press'],
  October:['Holiday gifts','work-meaq','tumblers','embroidery']
};
const descriptions={
  'work-kennedy':'Company hoodies','school-team':'School team apparel','work-stacks':'Printed apparel order',
  'work-meaq':'Coordinated branded apparel',
  embroidery:'Embroidery','school-kinder':'Kindergarten design',
  'designer-print':'Printed owl mascot',
  'family-aint':'Family design',tumblers:'Custom tumblers','print-press':'Printing at June’s Tees'
};
function photoRotation(photos) {
  if(photos==null) return ()=>null;
  const remaining=photos.slice();
  return ()=>remaining.splice(0,3);
}
function render(message,approved=null) {
  const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const site='https://www.jtees.net/';
  const url=new URL(message.url);
  if (![site,'https://design.jtees.net/'].includes(url.origin+'/') || url.username || url.password) throw Error('Invalid shop link');
  const offer=holiday.findIndex(m=>m.id && m.id===message.id);
  const [label,...images]=themes[message.id||message.date] || ['Member rewards','print-press','work-meaq','embroidery'];
  const gallery=approved??images.map(file=>({alt:descriptions[file],url:site+'assets/images/email/'+file+'.jpg'}));
  const photos=gallery.map(p=>`<td width="33%" style="padding:4px"><img width="164" alt="${esc(p.alt)}" src="${esc(p.url)}" style="width:100%;max-width:164px;height:auto;display:block;border-radius:10px"></td>`).join('');
  const headline=offer===0?'$25 off your next order':message.subject;
  const copy=offer>=0?dates[offer][2]:message.text;
  const terms=offer<0?'':`<tr><td style="padding:0 24px 18px">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#fdeef6;border:1px dashed #ef77af;border-radius:12px"><tr>
    <td align="center" style="padding:14px;color:#0b1f4b;font-size:15px">
    Eligible orders of <b>$${CHRISTMAS.min_order}+</b> &nbsp; · &nbsp; Use code
    <div style="font-size:27px;color:#b90058;font-weight:900;letter-spacing:3px">${esc(CHRISTMAS.code)}</div>
    Through January 31, 2027, Chicago time</td></tr></table></td></tr>`;
  const html=`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6fb"><tr><td align="center" style="padding:18px 8px">
    <table role="presentation" width="560" cellspacing="0" cellpadding="0" style="width:100%;max-width:560px;background:#fff;font-family:Inter,Arial,sans-serif;border-radius:16px;color:#374151">
    <tr><td align="center" style="padding:18px"><a href="${site}"><img width="172" style="display:block;max-width:100%" alt="June’s Tees &amp; Things" src="${site}assets/images/brand/logo-current-900.png"></a></td></tr>
    <tr><td align="center" style="background:#0b1f4b;color:white;padding:20px 18px;border-bottom:4px solid #ff007f">
    <div style="color:#a8ddff;font-size:12px;letter-spacing:2px;font-weight:bold;text-transform:uppercase">${esc(label)}</div>
    <h1 style="color:#fff;font:800 28px/1.15 Arial,sans-serif;margin:7px 0 0">${esc(headline)}</h1></td></tr>
    <tr><td style="padding:14px 18px 0"><table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr>${photos}</tr></table></td></tr>
    <tr><td style="padding:16px 26px;font-size:16px;line-height:1.5;color:#253956">${esc(copy)}</td></tr>
    ${terms}
    <tr><td align="center" style="padding:0 24px 20px"><a href="${esc(url.href)}" style="display:inline-block;padding:14px 30px;text-decoration:none;border-radius:100px;color:white;background:#bb0059;font-size:16px;font-weight:bold">${esc(message.action)} &rarr;</a>
    ${offer<0?'':`<p style="margin:14px 0 0;font-size:13px;line-height:1.45;color:#46556c">One use per customer, up to ${CHRISTMAS.max_uses.toLocaleString('en-US')} uses overall. Cannot be combined with another discount or rewards credit.</p>`}</td></tr>
    <tr><td align="center" style="border-top:1px solid #dae5f3;color:#0b1f4b;font-size:14px;font-weight:bold;padding:16px">Your Vision. Our Craft.</td></tr></table>
    </td></tr></table>`;
  return {subject:message.subject,html,marketing:true,promo:false};
}
module.exports={photoRotation,render,holiday,quarters,notices,examples,previewVariants};
