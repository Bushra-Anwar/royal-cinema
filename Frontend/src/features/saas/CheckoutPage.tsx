import React, { useEffect, useState } from 'react';
import { royalFetch } from '../../api/royalApiClient';
import { Button, Container, Navbar } from '../../components/ui';

interface CentralPlan {
  id: string;
  planName: string;
  screenLimit: number;
  annualPrice: number | null;
}

interface PaymentInstructions {
  upiConfigured?: boolean;
  upiId?: string;
  upiQrDataUrl?: string;
  bankConfigured?: boolean;
  accountHolderName?: string;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  branch?: string;
  razorpayConfigured?: boolean;
  paymentInstructions?: string;
}

interface ApplicationResponse {
  ok?: boolean;
  message?: string;
  applicationId?: string;
  paymentId?: string;
  companyId?: string;
  quote?: {
    planName?: string;
    screenLimit?: number;
    baseAmount?: number;
    gstEnabled?: boolean;
    gstRatePercent?: number;
    gstAmount?: number;
    finalPayableAmount?: number;
  };
  paymentInstructions?: PaymentInstructions;
}

const NAV_ITEMS = [
  { label: 'Home', href: '/saas' },
  { label: 'Pricing', href: '/subscription-plans' },
  { label: 'Legal & Compliance', href: '/legal-centre' }
];

export const CheckoutPage: React.FC = () => {
  const params = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
  const [plans, setPlans] = useState<CentralPlan[]>([]);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [planId, setPlanId] = useState<string>(params.get('plan') || 'two_screens');
  const [form, setForm] = useState({
    companyName: '',
    companyType: 'Cinema Multiplex',
    phone: '',
    businessEmail: '',
    loginEmail: '',
    password: '',
    address: ''
  });
  const [appCtx, setAppCtx] = useState<ApplicationResponse | null>(null);
  const [payMethod, setPayMethod] = useState<'UPI' | 'BANK_TRANSFER' | 'CASH' | 'GATEWAY'>('UPI');
  const [payForm, setPayForm] = useState({
    transactionRef: '',
    paymentDate: new Date().toISOString().slice(0, 10),
    payerName: '',
    payerSource: '',
    receiptDataUrl: ''
  });
  const [resultMsg, setResultMsg] = useState<string>('');
  const [isError, setIsError] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    royalFetch<{ ok?: boolean; plans?: CentralPlan[] }>('/api/saas/pricing')
      .then((res) => {
        if (cancelled) return;
        if (res.ok && res.json?.plans) {
          setPlans(res.json.plans);
        }
        setLoadingPlans(false);
      })
      .catch(() => {
        if (!cancelled) setLoadingPlans(false);
      });
    return () => { cancelled = true; };
  }, []);

  const selectedPlan = plans.find((p) => p.id === planId);
  const isContactOnly = Boolean(selectedPlan && (!selectedPlan.annualPrice || selectedPlan.annualPrice <= 0));

  const handleRegisterApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setResultMsg('');
    setIsError(false);
    try {
      const res = await royalFetch<ApplicationResponse>('/api/saas/register-application', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyName: form.companyName,
          companyType: form.companyType,
          phone: form.phone,
          businessEmail: form.businessEmail,
          loginEmail: form.loginEmail || form.businessEmail,
          adminUsername: form.loginEmail || form.businessEmail,
          password: form.password,
          address: form.address,
          planId
        })
      });
      if (!res.ok || !res.json?.ok) {
        setIsError(true);
        setResultMsg(res.json?.message || 'Registration failed.');
        return;
      }
      setAppCtx(res.json);
      setResultMsg('Application created (Pending Payment). Please submit your payment details for Owner verification.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReceiptChange = (file: File | null) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setIsError(true);
      setResultMsg('Receipt file exceeds 2 MB limit.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setPayForm((p) => ({ ...p, receiptDataUrl: String(reader.result || '') }));
    reader.readAsDataURL(file);
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appCtx?.paymentId) return;
    setSubmitting(true);
    setResultMsg('');
    setIsError(false);
    try {
      const res = await royalFetch<{ ok?: boolean; message?: string }>('/api/saas/payments/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentId: appCtx.paymentId,
          applicationId: appCtx.applicationId,
          paymentMethod: payMethod,
          transactionRef: payForm.transactionRef,
          paymentDate: payForm.paymentDate,
          payerName: payMethod === 'UPI' ? payForm.payerName : '',
          payerUpiId: payMethod === 'UPI' ? payForm.payerSource : '',
          senderName: payMethod === 'BANK_TRANSFER' ? payForm.payerName : '',
          senderBankName: payMethod === 'BANK_TRANSFER' ? payForm.payerSource : '',
          collectorName: payMethod === 'CASH' ? payForm.payerName : '',
          receiptDataUrl: payForm.receiptDataUrl
        })
      });
      setIsError(!res.ok || !res.json?.ok);
      setResultMsg(res.json?.message || (res.ok ? 'Payment submitted for Owner verification.' : 'Payment submission failed.'));
    } finally {
      setSubmitting(false);
    }
  };

  const fieldClass =
    'w-full min-h-[44px] rounded-xl border border-royal-border-strong bg-white px-4 py-2.5 text-sm text-royal-ink placeholder:text-royal-ink-muted focus:outline-2 focus:outline-royal-orange';

  const inst = appCtx?.paymentInstructions || {};

  return (
    <div className="min-h-dvh flex flex-col bg-royal-cream text-royal-ink">
      <Navbar
        brandTitle="ARTEYSSA IT SOLUTIONS"
        brandHref="/saas"
        items={NAV_ITEMS}
        actions={
          <Button href="/erp" variant="primary" size="sm">
            Sign In
          </Button>
        }
      />

      <main className="flex-1 min-w-0 py-12 md:py-16">
        <Container narrow>
          <div className="mb-6">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-royal-ink">
              Client &amp; Subscription Registration
            </h1>
            <p className="mt-1.5 text-sm text-royal-ink-muted">
              Register your cinema and submit payment for Owner verification. ERP activates only after verified approval.
            </p>
          </div>

          {!appCtx ? (
            <form
              onSubmit={handleRegisterApplication}
              className="rounded-2xl bg-white border border-royal-border p-6 sm:p-8 shadow-xs space-y-5"
            >
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-royal-ink-muted mb-2">
                  Select Subscription Plan (Annual INR)
                </label>
                {loadingPlans ? (
                  <div className="text-xs text-royal-ink-muted">Loading plans...</div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {plans.map((p) => (
                      <button
                        type="button"
                        key={p.id}
                        onClick={() => setPlanId(p.id)}
                        className={`p-3 rounded-xl border text-left cursor-pointer ${
                          planId === p.id ? 'border-royal-orange bg-royal-orange-soft/40' : 'border-royal-border bg-white'
                        }`}
                      >
                        <div className="text-xs font-bold text-royal-ink">{p.planName}</div>
                        <div className="text-sm font-extrabold text-royal-orange mt-0.5">
                          {p.annualPrice ? `₹${Number(p.annualPrice).toLocaleString('en-IN')}/yr` : 'Contact for Pricing'}
                        </div>
                        <div className="text-[11px] text-royal-ink-muted">{p.screenLimit} Screen(s)</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <input
                  className={fieldClass}
                  placeholder="Cinema Name *"
                  value={form.companyName}
                  onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                  required
                />
                <select
                  className={fieldClass}
                  value={form.companyType}
                  onChange={(e) => setForm({ ...form, companyType: e.target.value })}
                >
                  <option value="Cinema Multiplex">Cinema Multiplex</option>
                  <option value="Single Screen">Single Screen</option>
                  <option value="Cinema Chain">Cinema Chain</option>
                </select>
                <input
                  className={fieldClass}
                  placeholder="Phone Number *"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  required
                />
                <input
                  className={fieldClass}
                  type="email"
                  placeholder="Business Email *"
                  value={form.businessEmail}
                  onChange={(e) => setForm({ ...form, businessEmail: e.target.value })}
                  required
                />
                <input
                  className={fieldClass}
                  type="email"
                  placeholder="Login Email *"
                  value={form.loginEmail}
                  onChange={(e) => setForm({ ...form, loginEmail: e.target.value })}
                  required
                />
                <input
                  className={fieldClass}
                  type="password"
                  placeholder="Password (min 8 chars) *"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  required
                />
              </div>

              <input
                className={fieldClass}
                placeholder="Cinema Address (optional)"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
              />

              {resultMsg && (
                <div className={`rounded-xl border px-4 py-3 text-sm font-medium ${isError ? 'bg-red-50 border-red-200 text-red-700' : 'bg-royal-orange-soft border-royal-orange-border text-royal-ink'}`}>
                  {resultMsg}
                </div>
              )}

              <Button type="submit" variant="primary" size="lg" fullWidthMobile disabled={submitting || isContactOnly}>
                {isContactOnly
                  ? 'Contact Sales for Custom Pricing'
                  : (submitting ? 'Creating Pending Application...' : 'Register & Proceed to Payment')}
              </Button>
            </form>
          ) : (
            <form
              onSubmit={handleSubmitPayment}
              className="rounded-2xl bg-white border border-royal-border p-6 sm:p-8 shadow-xs space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-royal-border">
                <div>
                  <div className="text-xs font-bold text-royal-orange">Application: {appCtx.applicationId} &middot; Payment: {appCtx.paymentId}</div>
                  <h2 className="text-lg font-extrabold text-royal-ink mt-0.5">
                    {appCtx.quote?.planName} ({appCtx.quote?.screenLimit} Screen) — ₹{Number(appCtx.quote?.finalPayableAmount || 0).toLocaleString('en-IN')}
                  </h2>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(['UPI', 'BANK_TRANSFER', 'CASH', 'GATEWAY'] as const).map((m) => (
                  <button
                    type="button"
                    key={m}
                    onClick={() => setPayMethod(m)}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold cursor-pointer ${
                      payMethod === m ? 'border-royal-orange bg-royal-orange-soft text-royal-ink' : 'border-royal-border bg-white text-royal-ink-muted'
                    }`}
                  >
                    {m === 'BANK_TRANSFER' ? 'Bank Transfer' : m === 'GATEWAY' ? 'Gateway (Future)' : m}
                  </button>
                ))}
              </div>

              <div className="p-4 rounded-xl bg-[#fffaf3] border border-royal-border text-xs space-y-1">
                {payMethod === 'UPI' && (
                  <>
                    <div><strong>Business UPI ID:</strong> {inst.upiId || 'Not yet configured by Owner'}</div>
                    {inst.upiQrDataUrl && <img src={inst.upiQrDataUrl} alt="UPI QR" className="w-32 h-32 object-contain mt-2 border rounded-lg bg-white" />}
                  </>
                )}
                {payMethod === 'BANK_TRANSFER' && (
                  inst.bankConfigured ? (
                    <>
                      <div><strong>Account Holder:</strong> {inst.accountHolderName}</div>
                      <div><strong>Bank:</strong> {inst.bankName} ({inst.branch})</div>
                      <div><strong>Account No:</strong> {inst.accountNumber} &middot; <strong>IFSC:</strong> {inst.ifscCode}</div>
                    </>
                  ) : <div>Bank details not yet configured by Owner.</div>
                )}
                {payMethod === 'CASH' && (
                  <div>Cash payments are marked <strong>Pending Collection</strong> until Owner confirms receipt.</div>
                )}
                {payMethod === 'GATEWAY' && (
                  <div>{inst.razorpayConfigured ? 'Razorpay webhook verification enabled.' : 'Online Gateway (Razorpay) is not activated yet. Please use UPI, Bank Transfer, or Cash.'}</div>
                )}
              </div>

              {payMethod !== 'GATEWAY' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <input
                    className={fieldClass}
                    placeholder={payMethod === 'CASH' ? 'Collector Name (optional)' : 'Payer / Sender Name (optional)'}
                    value={payForm.payerName}
                    onChange={(e) => setPayForm({ ...payForm, payerName: e.target.value })}
                  />
                  {payMethod !== 'CASH' && (
                    <>
                      <input
                        className={fieldClass}
                        placeholder={payMethod === 'UPI' ? 'Payer UPI ID / VPA (optional)' : 'Sender Bank Name (optional)'}
                        value={payForm.payerSource}
                        onChange={(e) => setPayForm({ ...payForm, payerSource: e.target.value })}
                      />
                      <input
                        className={fieldClass}
                        placeholder="UTR / Transaction Reference *"
                        value={payForm.transactionRef}
                        onChange={(e) => setPayForm({ ...payForm, transactionRef: e.target.value })}
                        required
                      />
                    </>
                  )}
                  <input
                    className={fieldClass}
                    type="date"
                    value={payForm.paymentDate}
                    onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })}
                  />
                  <div className="sm:col-span-2 text-xs text-royal-ink-muted">
                    Optional Payment Receipt (PNG/JPG/WEBP/PDF, max 2 MB):{' '}
                    <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={(e) => handleReceiptChange(e.target.files?.[0] || null)} />
                  </div>
                </div>
              )}

              {resultMsg && (
                <div className={`rounded-xl border px-4 py-3 text-sm font-medium ${isError ? 'bg-red-50 border-red-200 text-red-700' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`}>
                  {resultMsg}
                </div>
              )}

              <Button type="submit" variant="primary" size="lg" fullWidthMobile disabled={submitting || payMethod === 'GATEWAY'}>
                {submitting ? 'Submitting Payment...' : 'Submit Payment for Owner Verification'}
              </Button>
            </form>
          )}
        </Container>
      </main>
    </div>
  );
};

export default CheckoutPage;
