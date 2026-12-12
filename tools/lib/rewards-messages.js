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
].map(([date,subject,text])=>({date,subject,text,action:'Request a quote',url:'https://www.jtees.net/'}));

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
module.exports={holiday,quarters,notices,examples,previewVariants};
