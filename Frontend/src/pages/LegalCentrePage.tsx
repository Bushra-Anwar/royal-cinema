/**
 * Royal Cinema ERP — Pilot React + TypeScript Migration: Legal & Compliance Centre
 * Isolated migration of Frontend/legal-centre.html preserving all existing /api/legal/* contracts.
 * Original Frontend/legal-centre.html remains intact and live until build/route switchover is approved.
 */
import React, { useEffect, useState, useCallback } from 'react';
import { royalFetch } from '../api/royalApiClient';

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

export const LegalCentrePage: React.FC = () => {
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [query, setQuery] = useState<string>('');
  const [documents, setDocuments] = useState<LegalDocumentSummary[]>([]);
  const [activeDoc, setActiveDoc] = useState<LegalDocumentSummary | null>(null);
  const [consents, setConsents] = useState<ConsentRecord[]>([]);
  const [grievanceRef, setGrievanceRef] = useState<string>('');
  const [grievances, setGrievances] = useState<GrievanceItem[]>([]);
  const [grievanceForm, setGrievanceForm] = useState({ name: '', email: '', category: 'Data Privacy', subject: '', description: '' });
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);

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

  return (
    <div className="rc-legal-centre-root">
      <header className="rc-legal-header">
        <h1>Royal Cinema ERP — Legal &amp; Compliance Centre</h1>
        <p>DPDP Act 2023, IT Act 2000, Consumer Protection &amp; GST Compliance</p>
      </header>

      <div className="rc-legal-controls">
        <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} aria-label="Filter by role">
          <option value="all">All Roles</option>
          <option value="cinema_owner">Cinema Owner</option>
          <option value="customer">Movie Customer</option>
          <option value="staff">Cinema Staff</option>
        </select>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search legal documents..."
        />
      </div>

      <div className="rc-legal-grid">
        <aside>
          {loading ? <p>Loading documents...</p> : documents.map((doc) => (
            <button key={doc.slug} type="button" onClick={() => openDocument(doc.slug)}>
              <strong>{doc.title}</strong>
              {doc.version && <small>v{doc.version}</small>}
            </button>
          ))}
        </aside>

        <main>
          {activeDoc ? (
            <article>
              <h2>{activeDoc.title}</h2>
              <p>{activeDoc.summary}</p>
              {(activeDoc.sections || []).map((sec, idx) => (
                <section key={idx}>
                  <h3>{sec.heading}</h3>
                  <p>{sec.body}</p>
                </section>
              ))}
            </article>
          ) : (
            <p>Select a legal document to read.</p>
          )}
        </main>
      </div>

      <section aria-label="Consent Management">
        <h2>My Consents ({consents.length})</h2>
      </section>

      <section aria-label="Grievance Redressal">
        <h2>Grievance Redressal</h2>
        <form onSubmit={submitGrievance}>
          <input value={grievanceForm.name} onChange={(e) => setGrievanceForm({ ...grievanceForm, name: e.target.value })} placeholder="Full Name" required />
          <input type="email" value={grievanceForm.email} onChange={(e) => setGrievanceForm({ ...grievanceForm, email: e.target.value })} placeholder="Email" required />
          <input value={grievanceForm.subject} onChange={(e) => setGrievanceForm({ ...grievanceForm, subject: e.target.value })} placeholder="Subject" required />
          <textarea value={grievanceForm.description} onChange={(e) => setGrievanceForm({ ...grievanceForm, description: e.target.value })} placeholder="Details" required />
          <button type="submit">Submit Grievance</button>
        </form>
        {statusMessage && <p role="status">{statusMessage}</p>}
        <div>
          <input value={grievanceRef} onChange={(e) => setGrievanceRef(e.target.value)} placeholder="Track Reference ID" />
          <button type="button" onClick={lookupGrievances}>Track Grievance</button>
          <ul>
            {grievances.map((g, i) => (
              <li key={g.id || i}>{g.referenceNumber || g.id} — {g.status}</li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
};

export default LegalCentrePage;
