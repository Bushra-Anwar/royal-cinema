'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('DCR report stays open across background hydration, refresh, and Revenue Dashboard separation', () => {
  const boPath = path.resolve(__dirname, '../../Frontend/workspaces/city_lite_cinema_erp_multi_counter_role_login.html');
  const boHtml = fs.readFileSync(boPath, 'utf8');

  // 1. openModule must return immediately after opening inline DCR/Tax/MIS/Food reports
  assert.match(
    boHtml,
    /if\s*\(subFilter\s*===\s*'Daily Collection \(DCR\)'\s*\|\|\s*subFilter\s*===\s*'Printable DCR \(PDF\)'\)\s*\{\s*openInlineDcrReport\('dcr'\);\s*return;\s*\}/,
    'openModule must return after openInlineDcrReport("dcr") so renderMergedCommandCenterModule does not overwrite the DCR iframe'
  );

  // 2. openInlineDcrReport must update activeModule/activeSubFilter/activeInlineReport and keep Open in New Tab safe
  assert.match(boHtml, /state\.activeInlineReport\s*=\s*reportType;/);
  assert.match(boHtml, /target="_blank"\s+rel="noopener noreferrer"/);

  // 3. hydrateLiveTenantData must NOT call openModule when an inline DCR report is open
  assert.match(
    boHtml,
    /const\s+inlineDcrOpen\s*=\s*Boolean\(state\.activeInlineReport\s*\|\|\s*document\.querySelector\('#view-dynamic-module iframe\[src\*="dcr-report\.html"\]'\)\);\s*if\s*\(!inlineDcrOpen\s*&&\s*state\.activeModule\s*&&\s*state\.activeModule\s*!==\s*'owner'\)\s*\{\s*openModule\(state\.activeModule,\s*state\.activeSubFilter\s*\|\|\s*null,\s*\{\s*preserveState:\s*true\s*\}\);\s*\}/,
    'hydrateLiveTenantData must not close/reset an active DCR report'
  );

  // 4. window.onload must restore savedSub with preserveState: true
  assert.match(
    boHtml,
    /openModule\(savedMod,\s*savedSub,\s*\{\s*preserveState:\s*true\s*\}\)/,
    'window.onload must pass savedSub and preserveState so browser refresh keeps DCR open'
  );
});
