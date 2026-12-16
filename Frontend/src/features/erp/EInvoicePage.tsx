import React, { useEffect, useState } from 'react';
import { royalFetch } from '../../api/royalApiClient';
import { Button, Container } from '../../components/ui';

interface ReceiptItem {
  name: string;
  qty: number;
  price: number;
}

interface VerifiedReceipt {
  id: string;
  kot?: string;
  cust?: string;
  seat?: string;
  mode?: string;
  status?: string;
  sub?: number;
  cgst?: number;
  sgst?: number;
  tot?: number;
  items?: ReceiptItem[];
  issuedAt?: string;
}

export const EInvoicePage: React.FC = () => {
  const [receipt, setReceipt] = useState<VerifiedReceipt | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('t');
    if (!t) {
      setError('Missing Signed Invoice Link. Please scan the QR code printed on your Royal Cinema receipt.');
      setLoading(false);
      return;
    }
    royalFetch<{ ok?: boolean; receipt?: VerifiedReceipt }>(`/api/pos/receipt-verify?t=${encodeURIComponent(t)}`)
      .then(res => {
        if (!res.ok || !res.json?.ok || !res.json.receipt) {
          setError('Invalid or tampered invoice link. Please scan the original receipt QR code again.');
        } else {
          setReceipt(res.json.receipt);
        }
      })
      .catch(() => setError('Verification server unreachable. Please try again.'))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="min-h-dvh bg-royal-cream text-royal-ink py-8">
      <Container className="max-w-lg">
        {loading && (
          <div className="rounded-2xl bg-white border border-royal-border p-8 text-center text-sm text-royal-ink-muted">
            Verifying digital GST invoice...
          </div>
        )}

        {!loading && error && (
          <div className="rounded-2xl bg-white border border-red-200 p-8 text-center space-y-4">
            <h1 className="text-xl font-bold text-red-700">Invoice Verification Failed</h1>
            <p className="text-sm text-royal-ink-muted">{error}</p>
            <Button href="/" variant="primary">Back to Royal Cinema</Button>
          </div>
        )}

        {!loading && receipt && (
          <div className="rounded-2xl bg-white border border-royal-border p-6 shadow-sm space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-royal-border pb-4">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-bold text-emerald-700 mb-2">
                  VERIFIED GST E-INVOICE
                </span>
                <h1 className="text-xl font-bold">{receipt.id}</h1>
                <p className="text-xs text-royal-ink-muted">{receipt.cust || 'Guest'} · {receipt.seat || 'Counter'}</p>
              </div>
              <Button variant="secondary" className="print:hidden" onClick={() => window.print()}>
                Print
              </Button>
            </div>

            <div className="space-y-2 text-sm">
              {(receipt.items || []).map((it, idx) => (
                <div key={idx} className="flex justify-between gap-3 border-b border-royal-border/50 pb-1.5">
                  <span>{it.qty} × {it.name}</span>
                  <span className="font-semibold tabular-nums">₹{(Number(it.qty || 1) * Number(it.price || 0)).toFixed(2)}</span>
                </div>
              ))}
            </div>

            <div className="space-y-1.5 text-sm border-t border-royal-border pt-3">
              <div className="flex justify-between text-royal-ink-muted"><span>Subtotal</span><span>₹{Number(receipt.sub || 0).toFixed(2)}</span></div>
              <div className="flex justify-between text-royal-ink-muted"><span>CGST (2.5%)</span><span>₹{Number(receipt.cgst || 0).toFixed(2)}</span></div>
              <div className="flex justify-between text-royal-ink-muted"><span>SGST (2.5%)</span><span>₹{Number(receipt.sgst || 0).toFixed(2)}</span></div>
              <div className="flex justify-between text-base font-extrabold pt-2 border-t border-royal-border">
                <span>Grand Total</span>
                <span className="text-royal-orange tabular-nums">₹{Number(receipt.tot || 0).toFixed(2)}</span>
              </div>
            </div>
          </div>
        )}
      </Container>
    </div>
  );
};
