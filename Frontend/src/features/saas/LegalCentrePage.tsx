import React, { useEffect, useState, useCallback } from 'react';
import { royalFetch } from '../../api/royalApiClient';
import { Button, Container, Modal, Navbar, ResponsiveTable } from '../../components/ui';

export interface LegalDocumentSummary {
  slug: string;
  title: string;
  category?: string;
  version?: string;
  effectiveDate?: string;
  summary?: string;
  sections?: Array<{ heading: string; body: string }>;
}

export interface GrievanceItem {
  id?: string;
  referenceNumber?: string;
  category?: string;
  subject?: string;
  status?: string;
  createdAt?: string;
}

export interface ConsentRecord {
  id?: string;
  purpose: string;
  granted: boolean;
  updatedAt?: string;
}

const NAV_ITEMS = [
  { label: 'Home', href: '/saas' },
  { label: 'Pricing', href: '/subscription-plans' },
  { label: 'Checkout', href: '/checkout' }
];

export const LegalCentrePage: React.FC = () => {
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [query, setQuery] = useState<string>('');
  const [documents, setDocuments] = useState<LegalDocumentSummary[]>([]);
  const [activeDoc, setActiveDoc] = useState<LegalDocumentSummary | null>(null);
  const [consents, setConsents] = useState<ConsentRecord[]>([]);
  const [grievanceRef, setGrievanceRef] = useState<string>('');
  const [grievances, setGrievances] = useState<GrievanceItem[]>([]);
  const [grievanceForm, setGrievanceForm] = useState({
    name: '',
    email: '',
    category: 'Data Privacy',
    subject: '',
    description: ''
  });
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [grievanceModalOpen, setGrievanceModalOpen] = useState<boolean>(false);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    try {
      const url = `/api/legal/documents?role=${encodeURIComponent(roleFilter)}&q=${encodeURIComponent(query)}`;
      const res = await royalFetch<{ ok?: boolean; documents?: LegalDocumentSummary[] }>(url);
      const list = Array.isArray(res.json?.documents) ? res.json!.documents : [];
      setDocuments(list);
      if (list.length > 0 && !activeDoc) {
        setActiveDoc(list[0]);
      }
    } finally {
      setLoading(false);
    }
  }, [roleFilter, query, activeDoc]);

  const openDocument = async (slug: string) => {
    const res = await royalFetch<{ ok?: boolean; document?: LegalDocumentSummary }>(
      `/api/legal/document?slug=${encodeURIComponent(slug)}`
    );
    if (res.json?.document) setActiveDoc(res.json.document);
  };

  const loadMyConsents = useCallback(async () => {
    const res = await royalFetch<{ ok?: boolean; consents?: ConsentRecord[] }>('/api/legal/my-consents');
    if (res.ok && Array.isArray(res.json?.consents)) {
      setConsents(res.json!.consents);
    }
  }, []);

  const lookupGrievances = async () => {
    const res = await royalFetch<{ ok?: boolean; grievances?: GrievanceItem[] }>(
      `/api/legal/my-grievances?ref=${encodeURIComponent(grievanceRef)}`
    );
    if (res.ok && Array.isArray(res.json?.grievances)) {
      setGrievances(res.json!.grievances);
    }
  };

  const submitGrievance = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage('');
    const res = await royalFetch<{ ok?: boolean; referenceNumber?: string; message?: string }>('/api/legal/grievance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(grievanceForm)
    });
    if (res.ok && res.json?.ok) {
      setStatusMessage(`Grievance submitted. Reference: ${res.json.referenceNumber || 'Recorded'}`);
      setGrievanceForm({ name: '', email: '', category: 'Data Privacy', subject: '', description: '' });
    } else {
      setStatusMessage(res.json?.message || 'Unable to submit grievance.');
    }
  };

  useEffect(() => {
    loadDocuments();
    loadMyConsents();
  }, [loadDocuments, loadMyConsents]);

  const fieldClass =
    'w-full min-h-[44px] rounded-xl border border-royal-border-strong bg-white px-4 py-2.5 text-sm text-royal-ink placeholder:text-royal-ink-muted focus:outline-2 focus:outline-royal-orange';

  return (
    <div className="min-h-dvh flex flex-col bg-royal-cream text-royal-ink">
      <Navbar
        brandTitle="ARTEYSSA LEGAL"
        brandHref="/legal-centre"
        items={NAV_ITEMS}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (window.history.length > 1) window.history.back();
                else window.location.href = '/login';
              }}
            >
              &larr; Back to ERP
            </Button>
            <Button variant="primary" size="sm" onClick={() => setGrievanceModalOpen(true)}>
              File Grievance
            </Button>
          </div>
        }
      />

      <main className="flex-1 min-w-0 py-10 md:py-16">
        <Container>
          <header className="mb-8">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-royal-ink">
              Arteyssa IT Solutions — Legal &amp; Compliance Centre
            </h1>
            <p className="mt-2 text-sm text-royal-ink-muted max-w-3xl">
              DPDP Act 2023, IT Act 2000, Consumer Protection &amp; GST Compliance
            </p>
          </header>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
            <select
              className={fieldClass}
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              aria-label="Filter by role"
            >
              <option value="all">All Roles</option>
              <option value="cinema_owner">Cinema Owner</option>
              <option value="customer">Movie Customer</option>
              <option value="staff">Cinema Staff</option>
            </select>
            <input
              className={fieldClass}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search legal documents..."
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-8">
            <aside className="lg:col-span-4 flex flex-col gap-2">
              {loading ? (
                <p className="text-sm text-royal-ink-muted">Loading documents...</p>
              ) : (
                documents.map((doc) => {
                  const isActive = activeDoc?.slug === doc.slug;
                  return (
                    <button
                      key={doc.slug}
                      type="button"
                      onClick={() => openDocument(doc.slug)}
                      className={`w-full min-h-[44px] px-4 py-3 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-royal-orange text-white border-royal-orange shadow-xs'
                          : 'bg-white text-royal-ink border-royal-border hover:border-royal-orange'
                      }`}
                    >
                      <strong className="text-sm font-semibold">{doc.title}</strong>
                      {doc.version && <small className="text-xs opacity-80 whitespace-nowrap">v{doc.version}</small>}
                    </button>
                  );
                })
              )}
            </aside>

            <section className="lg:col-span-8 min-w-0 rounded-2xl bg-white border border-royal-border p-5 sm:p-7 shadow-xs">
              {activeDoc ? (
                <article className="space-y-4">
                  <h2 className="text-lg sm:text-xl font-bold text-royal-ink">{activeDoc.title}</h2>
                  {activeDoc.summary && (
                    <p className="text-sm text-royal-ink-muted leading-relaxed max-w-3xl">{activeDoc.summary}</p>
                  )}
                  {(activeDoc.sections || []).map((sec, idx) => (
                    <section key={idx} className="pt-3 border-t border-royal-border">
                      <h3 className="text-base font-bold text-royal-ink">{sec.heading}</h3>
                      <p className="mt-1.5 text-sm text-royal-ink/85 leading-relaxed max-w-3xl">{sec.body}</p>
                    </section>
                  ))}
                </article>
              ) : (
                <p className="text-sm text-royal-ink-muted">Select a legal document to read.</p>
              )}
            </section>
          </div>

          <section aria-label="Consent Management" className="rounded-2xl bg-white border border-royal-border p-5 sm:p-6 mb-6">
            <h2 className="text-lg sm:text-xl font-bold text-royal-ink mb-3">My Consents ({consents.length})</h2>
            {consents.length > 0 ? (
              <ResponsiveTable>
                <table className="w-full min-w-[520px] text-left text-sm">
                  <thead className="bg-royal-subtle text-xs uppercase text-royal-ink-muted">
                    <tr>
                      <th className="px-4 py-3">Purpose</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {consents.map((c, idx) => (
                      <tr key={c.id || idx} className="border-t border-royal-border">
                        <td className="px-4 py-3 font-medium">{c.purpose}</td>
                        <td className="px-4 py-3">{c.granted ? 'Granted' : 'Withdrawn'}</td>
                        <td className="px-4 py-3 text-royal-ink-muted">{c.updatedAt || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ResponsiveTable>
            ) : (
              <p className="text-sm text-royal-ink-muted">No consent records found for the current session.</p>
            )}
          </section>

          <section aria-label="Grievance Redressal" className="rounded-2xl bg-white border border-royal-border p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h2 className="text-lg sm:text-xl font-bold text-royal-ink">Grievance Redressal</h2>
              <Button variant="primary" size="sm" onClick={() => setGrievanceModalOpen(true)}>
                New Grievance
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-3 mb-4">
              <input
                className={`${fieldClass} flex-1 min-w-[200px]`}
                value={grievanceRef}
                onChange={(e) => setGrievanceRef(e.target.value)}
                placeholder="Track Reference ID"
              />
              <Button variant="secondary" fullWidthMobile onClick={lookupGrievances}>
                Track Grievance
              </Button>
            </div>

            {grievances.length > 0 && (
              <ResponsiveTable>
                <table className="w-full min-w-[520px] text-left text-sm">
                  <thead className="bg-royal-subtle text-xs uppercase text-royal-ink-muted">
                    <tr>
                      <th className="px-4 py-3">Reference</th>
                      <th className="px-4 py-3">Subject</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grievances.map((g, i) => (
                      <tr key={g.id || i} className="border-t border-royal-border">
                        <td className="px-4 py-3 font-mono text-xs">{g.referenceNumber || g.id}</td>
                        <td className="px-4 py-3">{g.subject || '—'}</td>
                        <td className="px-4 py-3 font-semibold">{g.status || 'Open'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ResponsiveTable>
            )}
          </section>
        </Container>
      </main>

      <Modal open={grievanceModalOpen} onClose={() => setGrievanceModalOpen(false)} title="Submit Grievance">
        <form onSubmit={submitGrievance} className="grid grid-cols-1 gap-3.5">
          <input
            className={fieldClass}
            value={grievanceForm.name}
            onChange={(e) => setGrievanceForm({ ...grievanceForm, name: e.target.value })}
            placeholder="Full Name"
            required
          />
          <input
            className={fieldClass}
            type="email"
            value={grievanceForm.email}
            onChange={(e) => setGrievanceForm({ ...grievanceForm, email: e.target.value })}
            placeholder="Email"
            required
          />
          <input
            className={fieldClass}
            value={grievanceForm.subject}
            onChange={(e) => setGrievanceForm({ ...grievanceForm, subject: e.target.value })}
            placeholder="Subject"
            required
          />
          <textarea
            className={`${fieldClass} min-h-[100px]`}
            value={grievanceForm.description}
            onChange={(e) => setGrievanceForm({ ...grievanceForm, description: e.target.value })}
            placeholder="Details"
            required
          />
          <div className="flex flex-wrap gap-3 pt-2">
            <Button type="submit" variant="primary" fullWidthMobile>
              Submit Grievance
            </Button>
            <Button variant="outline" fullWidthMobile onClick={() => setGrievanceModalOpen(false)}>
              Cancel
            </Button>
          </div>
          {statusMessage && (
            <p role="status" className="text-sm font-medium text-royal-orange">
              {statusMessage}
            </p>
          )}
        </form>
      </Modal>
    </div>
  );
};

export default LegalCentrePage;
