'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '../..');

test('Arteyssa official branding assets & report footer integration across all ERP modules', async () => {
  const requiredAssets = [
    'Frontend/arteyssa-symbol.png',
    'Frontend/arteyssa-logo-full.png',
    'Frontend/arteyssa-app.ico',
    'Frontend/report-footer.js',
    'legacy-desktop/electron-app/resources/app/arteyssa-symbol.png',
    'legacy-desktop/electron-app/resources/app/arteyssa-app.ico'
  ];
  for (const rel of requiredAssets) {
    const full = path.join(repoRoot, rel);
    assert.ok(fs.existsSync(full) && fs.statSync(full).size > 0, `Missing asset: ${rel}`);
  }

  const reportPages = [
    'Frontend/dcr-report.html',
    'Frontend/client-portal.html',
    'Frontend/e-invoice.html',
    'Frontend/legal-centre.html',
    'Frontend/super-admin-portal.html',
    'Frontend/workspaces/city_lite_cinema_erp_multi_counter_role_login.html',
    'Frontend/workspaces/city_lite_f_b_counter_pos_role_login.html',
    'Frontend/workspaces/customer-ticket-booking.html'
  ];
  for (const rel of reportPages) {
    const html = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.ok(html.includes('/report-footer.js'), `Missing /report-footer.js in ${rel}`);
  }

  // Test ArteyssaReportFooter helper directly including multi-page jsPDF stamping
  const footerModPath = path.join(repoRoot, 'Frontend/report-footer.js');
  const prevWindow = global.window;
  global.window = {};
  try {
    require(footerModPath);
    const helper = global.window.ArteyssaReportFooter || global.ArteyssaReportFooter;
    assert.ok(helper, 'ArteyssaReportFooter not exported');
    const html = helper.buildFooterHtml({ attributionOnly: false });
    assert.ok(html.includes('Arteyssa IT Solutions'));
    assert.ok(html.includes('/arteyssa-symbol.png'));

    const stampedPages = [];
    const mockPdf = {
      internal: {
        getNumberOfPages: () => 3,
        pageSize: { getWidth: () => 595, getHeight: () => 842 }
      },
      setPage: (p) => stampedPages.push({ page: p, texts: [] }),
      setDrawColor: () => {},
      setLineWidth: () => {},
      line: () => {},
      setFont: () => {},
      setFontSize: () => {},
      setTextColor: () => {},
      text: (txt) => stampedPages[stampedPages.length - 1]?.texts.push(txt)
    };
    await helper.stampJsPdf(mockPdf, { marginX: 40 });
    assert.equal(stampedPages.length, 3);
    assert.ok(stampedPages[0].texts.some(t => t.includes('Arteyssa IT Solutions')));
    assert.ok(stampedPages[2].texts.some(t => t.includes('Page 3 of 3')));
  } finally {
    global.window = prevWindow;
  }
});
