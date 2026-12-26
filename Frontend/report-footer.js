(function (global) {
  'use strict';

  const LOGO_SRC = '/arteyssa-symbol.png';
  let cachedLogoDataUrl = null;
  let logoPromise = null;

  function loadLogoDataUrl() {
    if (cachedLogoDataUrl) return Promise.resolve(cachedLogoDataUrl);
    if (logoPromise) return logoPromise;
    logoPromise = (async () => {
      try {
        const res = await fetch(LOGO_SRC, { cache: 'force-cache' });
        if (!res.ok) return null;
        const blob = await res.blob();
        return await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            cachedLogoDataUrl = typeof reader.result === 'string' ? reader.result : null;
            resolve(cachedLogoDataUrl);
          };
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        });
      } catch {
        return null;
      }
    })();
    return logoPromise;
  }

  function buildFooterHtml({ attributionOnly = false, compact = false } = {}) {
    const label = 'Powered by <strong>Arteyssa IT Solutions</strong>';
    const imgSize = compact ? 13 : 16;
    const fontSize = compact ? '8px' : '9.5px';
    return (
      `<div class="rc-arteyssa-print-footer" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:${compact ? '4px 6px' : '6px 14px'};border-top:1px solid #cbd5e1;background:#ffffff;color:#475569;font-family:Inter,system-ui,-apple-system,sans-serif;font-size:${fontSize};line-height:1.2;">` +
      `<span style="display:inline-flex;align-items:center;gap:6px;">` +
      `<img src="${LOGO_SRC}" alt="Arteyssa IT Solutions" style="width:${imgSize}px;height:${imgSize}px;object-fit:contain;flex-shrink:0;" />` +
      `<span>${label}</span>` +
      `</span>` +
      `<span style="color:#64748b;font-weight:600;">Arteyssa IT Solutions</span>` +
      `</div>`
    );
  }

  function ensurePrintFooter(targetDoc, { attributionOnly = false, compact = false, printOnly = true } = {}) {
    const doc = targetDoc || document;
    if (!doc || !doc.body) return;
    if (!doc.getElementById('rcArteyssaReportFooterStyle')) {
      const style = doc.createElement('style');
      style.id = 'rcArteyssaReportFooterStyle';
      style.textContent =
        `.rc-arteyssa-print-footer--print-only{display:none!important;}` +
        `@media print{` +
        `body{padding-bottom:34px!important;}` +
        `.rc-arteyssa-print-footer,.rc-arteyssa-print-footer--print-only{` +
        `display:flex!important;position:fixed!important;left:0!important;right:0!important;bottom:0!important;z-index:99999!important;` +
        `}` +
        `}`;
      (doc.head || doc.documentElement).appendChild(style);
    }
    if (!doc.querySelector('.rc-arteyssa-print-footer')) {
      const wrap = doc.createElement('div');
      wrap.innerHTML = buildFooterHtml({ attributionOnly, compact });
      const node = wrap.firstElementChild;
      if (node) {
        if (printOnly) node.classList.add('rc-arteyssa-print-footer--print-only');
        doc.body.appendChild(node);
      }
    }
  }

  async function stampJsPdf(pdf, { attributionOnly = false, marginX = 14 } = {}) {
    if (!pdf || !pdf.internal || typeof pdf.internal.getNumberOfPages !== 'function') return pdf;
    const dataUrl = await loadLogoDataUrl();
    const totalPages = pdf.internal.getNumberOfPages();
    const text = 'Powered by Arteyssa IT Solutions';

    for (let i = 1; i <= totalPages; i++) {
      pdf.setPage(i);
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const isCompact = pageW < 260; // 80mm thermal PDF (~226pt or 80mm)
      const mx = isCompact ? 10 : marginX;
      const yLine = pageH - (isCompact ? 18 : 22);
      const yText = pageH - (isCompact ? 8 : 10);

      pdf.setDrawColor(203, 213, 225);
      pdf.setLineWidth(0.4);
      pdf.line(mx, yLine, pageW - mx, yLine);

      let textX = mx;
      if (dataUrl) {
        const iconSize = isCompact ? 9 : 11;
        try {
          pdf.addImage(dataUrl, 'PNG', mx, yLine + (isCompact ? 3 : 3.5), iconSize, iconSize);
          textX = mx + iconSize + 4;
        } catch {}
      }

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(isCompact ? 6.5 : 8);
      pdf.setTextColor(71, 85, 105);
      pdf.text(text, textX, yText);

      if (!isCompact || totalPages > 1) {
        pdf.setFont('helvetica', 'normal');
        pdf.text(`Page ${i} of ${totalPages}`, pageW - mx, yText, { align: 'right' });
      }
    }
    return pdf;
  }

  // Preload logo in background
  if (typeof window !== 'undefined') {
    loadLogoDataUrl().catch(() => {});
  }

  global.ArteyssaReportFooter = {
    LOGO_SRC,
    loadLogoDataUrl,
    buildFooterHtml,
    ensurePrintFooter,
    stampJsPdf
  };
})(typeof window !== 'undefined' ? window : globalThis);
