/**
 * Dynamic UPI QR Code Helper (NPCI Standard upi://pay)
 * Generates standard UPI payment URIs with exact bill amount, payee name,
 * and invoice number, and renders high-contrast scannable QR codes (>=150x150px).
 */
(function (global) {
  'use strict';

  const DEFAULT_CONFIG = {
    upiId: '9113451613-1@nyes',
    payeeName: 'Bushra Anwar'
  };

  function getConfig() {
    try {
      const saved = JSON.parse(localStorage.getItem('rc_upi_config') || 'null');
      if (saved && saved.upiId) {
        return {
          upiId: String(saved.upiId).trim(),
          payeeName: String(saved.payeeName || DEFAULT_CONFIG.payeeName).trim()
        };
      }
    } catch (_) {}
    return Object.assign({}, DEFAULT_CONFIG);
  }

  function buildUpiPayUri(opts) {
    const cfg = getConfig();
    const pa = String((opts && opts.upiId) || cfg.upiId).trim();
    const pn = String((opts && opts.payeeName) || cfg.payeeName).trim();
    const amNum = Number((opts && opts.amount) || 0);
    const am = Number.isFinite(amNum) && amNum > 0 ? amNum.toFixed(2) : '0.00';
    const tn = String((opts && opts.invoiceNumber) || 'Cinema Bill').trim();

    const encodedPa = encodeURIComponent(pa).replace(/%40/g, '@');
    const encodedPn = encodeURIComponent(pn);
    const encodedTn = encodeURIComponent(tn);

    return `upi://pay?pa=${encodedPa}&pn=${encodedPn}&am=${am}&cu=INR&tn=${encodedTn}`;
  }

  function generateQrDataUrl(text, cellSize) {
    if (typeof global.qrcode !== 'function') return '';
    try {
      const qr = global.qrcode(0, 'M');
      qr.addData(String(text || ''));
      qr.make();
      return qr.createDataURL(cellSize || 5, 4);
    } catch (_) {
      return '';
    }
  }

  function renderUpiQrToImg(imgEl, opts) {
    if (!imgEl) return '';
    const uri = buildUpiPayUri(opts);
    const dataUrl = generateQrDataUrl(uri, 5);
    if (dataUrl) {
      imgEl.src = dataUrl;
    }
    return uri;
  }

  global.RoyalUpiQr = {
    DEFAULT_CONFIG: DEFAULT_CONFIG,
    getConfig: getConfig,
    buildUpiPayUri: buildUpiPayUri,
    generateQrDataUrl: generateQrDataUrl,
    renderUpiQrToImg: renderUpiQrToImg
  };
})(window);
