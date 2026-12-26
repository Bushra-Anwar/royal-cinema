import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { royalFetch } from '../../api/royalApiClient';
import { Button } from '../../components/ui';

interface VerifyPayload {
  ok?: boolean;
  message?: string;
  invoice?: Record<string, unknown>;
  cinema?: Record<string, unknown>;
  items?: Record<string, unknown>[];
}

export const EInvoicePage: React.FC = () => {
  const [params] = useSearchParams();
  const token = params.get('t') || params.get('token') || '';
  const [loading, setLoading] = useState(Boolean(token));
  const [error, setError] = useState<string | null>(token ? null : 'Missing signed invoice token. Scan the QR code on your receipt to verify.');
  const [data, setData] = useState<VerifyPayload | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setLoading(true);
    royalFetch<VerifyPayload>(`/api/pos/receipt-verify?t=${encodeURIComponent(token)}`)
      .then((res) => {
        if (cancelled) return;
        if (!res.ok || !res.json?.ok) {
          setError(res.json?.message || 'Unable to verify digital tax invoice.');
        } else {
          setData(res.json);
        }
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Verification error');
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [token]);

  const inv = data?.invoice || {};
  const cinema = data?.cinema || {};
  const items = Array.isArray(data?.items) ? data.items : [];

  return (
    <div className="max-w-3xl mx-auto w-full px-4 py-8">
      <div className="bg-white border border-royal-border rounded-2xl p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-royal-border">
          <div className="flex items-center gap-3">
            <img src="/arteyssa-symbol.png" alt="Arteyssa IT Solutions" className="w-9 h-9 object-contain" />
            <div>
              <div className="text-sm font-extrabold text-royal-ink">{String(cinema.name || 'Digital Tax Invoice')}</div>
              <div className="text-xs text-royal-muted">Verified Digital E-Invoice &middot; Arteyssa IT Solutions</div>
            </div>
          </div>
          {data && (
            <div className="flex gap-2 print:hidden">
              <Button variant="secondary" onClick={() => window.print()}>Print Invoice</Button>
            </div>
          )}
        </div>

        {loading && (
          <div className="py-10 text-center text-sm text-royal-muted">
            Checking cryptographic signature with Arteyssa IT Solutions...
          </div>
        )}

        {!loading && error && (
          <div className="my-6 p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
            {error}
          </div>
        )}

        {!loading && data && (
          <div className="py-5 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-[#fffaf3] border border-royal-border">
                <div className="text-royal-muted">Invoice #</div>
                <div className="font-bold mt-0.5">{String(inv.invoiceNumber || inv.id || '-')}</div>
              </div>
              <div className="p-3 rounded-lg bg-[#fffaf3] border border-royal-border">
                <div className="text-royal-muted">Date</div>
                <div className="font-bold mt-0.5">{String(inv.date || inv.createdAt || '-').slice(0, 10)}</div>
              </div>
              <div className="p-3 rounded-lg bg-[#fffaf3] border border-royal-border">
                <div className="text-royal-muted">GSTIN</div>
                <div className="font-bold mt-0.5">{String(cinema.gstin || inv.gstin || '-')}</div>
              </div>
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800">
                <div>Verification</div>
                <div className="font-bold mt-0.5">Verified</div>
              </div>
            </div>

            {items.length > 0 && (
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#fff7ed] border-b border-royal-border text-left">
                    <th className="p-2">Item</th>
                    <th className="p-2 text-right">Qty</th>
                    <th className="p-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it, idx) => (
                    <tr key={idx} className="border-b border-royal-border/60">
                      <td className="p-2">{String(it.name || it.title || '-')}</td>
                      <td className="p-2 text-right">{Number(it.qty || it.quantity || 1)}</td>
                      <td className="p-2 text-right">₹{Number(it.total || it.amount || 0).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <div className="flex justify-end text-sm font-bold pt-2">
              Total Payable: ₹{Number(inv.totalAmount || inv.amount || 0).toFixed(2)}
            </div>
          </div>
        )}

        <div className="pt-4 border-t border-royal-border flex items-center justify-between text-xs text-royal-muted">
          <span className="inline-flex items-center gap-2">
            <img src="/arteyssa-symbol.png" alt="Arteyssa IT Solutions" className="w-4 h-4 object-contain" />
            <strong>Powered by Arteyssa IT Solutions</strong>
          </span>
          <span>Cryptographically verified digital tax invoice</span>
        </div>
      </div>
    </div>
  );
};
