'use strict';

const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const template = readFileSync(join(__dirname, 'print-run.html'), 'utf8');

// No public page or API. Only the existing board supplies job identifiers.
module.exports = function printRun(ids, escapeHtml) {
  const options = [...new Set(ids)].map(id => {
    const safe = escapeHtml(id);
    return `<option value="${safe}">${safe}</option>`;
  });
  return template.replace('<!--ACTIVE_ORDERS-->', () => options.join('\n'));
};
