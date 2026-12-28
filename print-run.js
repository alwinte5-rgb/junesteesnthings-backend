'use strict';

const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const template = readFileSync(join(__dirname, 'print-run.html'), 'utf8');

// No public page or API. Only the existing board supplies job identifiers.
module.exports = function printRun(ids, escapeHtml, orders = []) {
  const counts = new Map();
  const names = new Map();
  orders = orders.map(order => {
    const customer = String(order.customer || '').trim() || 'Customer name missing';
    const key = customer.toLowerCase();
    const number = (counts.get(key) || 0) + 1;
    counts.set(key, number);
    const label = number === 1 ? customer : customer + ' · Job ' + number;
    names.set(order.id, label);
    return {...order, label};
  });
  const options = [...new Set(ids)].map(id => {
    const safe = escapeHtml(id);
    return `<option value="${safe}">${escapeHtml(names.get(id) || 'Customer name missing')}</option>`;
  });
  return template.replace("/*ORDERS*/[]", () => JSON.stringify(orders).replaceAll("<", "\\u003c")).replace('<!--ACTIVE_ORDERS-->', () => options.join('\n'));
};

function groupFor(raw, garment, oversized) {
  const size = raw.toUpperCase().replace(/[\s-]/g, '').replace(/^ADULT/, '');
  if (/^[2345]T$/.test(size)) return +size[0] <= 3 ? 0 : 1;
  const youth = /^(YOUTH|Y)/.test(size) || /\b(youth|kids?|children)\b/i.test(garment);
  const key = size.replace(/^Y(OUTH)?/, '').replace(/^X{2,5}L$/, x => (x.length - 1) + 'XL');
  if (youth) return /^(XS|S)$/.test(key) ? 2 : /^(M|L|XL)$/.test(key) ? 3 : null;
  if (/\b(infant|toddler|baby)\b/i.test(garment)) return null;
  if (/^[2-5]XL$/.test(key)) return oversized ? 8 : 5;
  if (oversized && /^(XS|S|M|L|XL)$/.test(key)) return /^(L|XL)$/.test(key) ? 7 : 6;
  return /^(S|M|L|XL)$/.test(key) ? 4 : null;
}

function plan(items, catalog, printsFor, team = {}) {
  const result = [];
  if (!Array.isArray(items)) return result;
  items.forEach((item, index) => {
    if (!item || item.optional || item.sign || item.untaxed) return;
    const product = catalog?.products?.find(p => String(p.id) === String(item.product_id));
    const garment = product?.name || item.description || item.name || '';
    const name = '#' + (index + 1) + ' ' + garment + ' ' + (item.colour || '');
    const qty = Number(item.qty ?? item.quantity);
    const singleSize = item.size || item.gooten?.size;
    const saved = Object.keys(item.size_mix || {}).length ? item.size_mix : item.sizes || (singleSize ? { [singleSize]: qty } : null);
    const mix = saved || team[index] || {};
    const fromTeam = !saved && Boolean(team[index]);
    const sizes = Object.entries(mix).filter(([,n]) => Number(n) !== 0);
    const assets = (Array.isArray(item.files) ? item.files : [])
      .filter(f => f && /^https:\/\/res\.cloudinary\.com\//.test(f.url) && /\.(png|svg|pdf)$/i.test(f.name))
      .map(({name,url}) => ({name,url}));
    const prints = printsFor(item, catalog);
    if (!prints.length) prints.push({loc:item.placement, method:{title:item.method}});
    for (const {loc, method} of prints) {
      const title = String(method?.title || '');
      const process = /^dtf\b/i.test(title) && !/table cover/i.test(title) ? 'DTF'
        : /screen\s*print/i.test(title) ? 'Screen print' : '';
      let place = ({back:'Full back',left:'Short sleeve',right:'Short sleeve',
        'left chest':'Left chest',front:/chest logo|left chest/i.test(title) ? 'Left chest'
          : /hood/i.test(garment) ? 'Pullover hoodie front'
          : /crewneck|sweatshirt/i.test(garment) && !/tee|t-shirt/i.test(garment) ? 'Crewneck front' : 'Tee front'
      })[String(loc).toLowerCase()];
      if (loc === 'front' && process === 'DTF' && (item.method_id != null || Array.isArray(item.prints)) &&
          !item.named_front && place !== 'Left chest') place = '';
      if (typeof place !== 'string') place = '';
      const groups = new Map();
      for (const [size, count] of sizes) {
        const key = groupFor(size, garment, /oversized/i.test(garment + ' ' + title));
        const row = groups.get(key) || {group:key, qty:0, sizes:[]};
        row.qty += Number(count);
        row.sizes.push(size + ' × ' + count);
        groups.set(key,row);
      }
      const valid = sizes.length && sizes.every(([,n]) => Number.isInteger(+n) && +n > 0)
        && sizes.reduce((n,[,v]) => n + Number(v),0) === qty && qty <= 999 && !groups.has(null);
      result.push({name, fromTeam, assets, loc, title, process, place, qty, rows:[...groups.values()],
        sizesVerified:Boolean(valid), ready:Boolean(valid && process)});
    }
  });
  return result;
}
module.exports.plan = plan;
