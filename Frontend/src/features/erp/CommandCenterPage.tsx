import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { royalFetch } from '../../api/royalApiClient';
import { useSession } from '../../hooks/useSession';
import { Button } from '../../components/ui';

interface AnalyticsData {
  totalRevenue?: number;
  totalTickets?: number;
  foodRevenue?: number;
  activeShows?: number;
}

export const CommandCenterPage: React.FC = () => {
  const session = useSession();
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (session.isLoading || !session.authenticated) return;
    royalFetch<{ ok?: boolean; analytics?: AnalyticsData; message?: string }>('/api/owner/analytics')
      .then((res) => {
        if (res.ok && res.json) {
          setAnalytics(res.json.analytics || (res.json as unknown as AnalyticsData));
        } else {
          setError(res.json?.message || 'Unable to load Command Center analytics.');
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Network error'));
  }, [session.isLoading, session.authenticated]);

  const companyName = String(session.user?.companyName || 'Cinema Command Center');

  return (
    <div className="max-w-6xl mx-auto w-full px-4 py-6">
      <div className="bg-white border border-royal-border rounded-2xl p-6 mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <img src="/arteyssa-symbol.png" alt="Arteyssa IT Solutions" className="w-10 h-10 object-contain" />
          <div>
            <div className="text-xs font-extrabold text-[#c2410c]">ARTEYSSA IT SOLUTIONS &middot; COMMAND CENTER</div>
            <h1 className="text-xl font-extrabold text-royal-ink">{companyName}</h1>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/counter"><Button variant="secondary">Box Office POS</Button></Link>
          <Link to="/food"><Button variant="secondary">Food POS</Button></Link>
          <Link to="/dcr-report"><Button>DCR &amp; Financial Reports</Button></Link>
        </div>
      </div>

      {error && (
        <div className="mb-4 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="bg-white border border-royal-border rounded-2xl p-5">
          <div className="text-xs text-royal-muted">Ticket Revenue</div>
          <div className="text-2xl font-extrabold text-royal-ink mt-1">₹{Number(analytics?.totalRevenue || 0).toLocaleString('en-IN')}</div>
        </div>
        <div className="bg-white border border-royal-border rounded-2xl p-5">
          <div className="text-xs text-royal-muted">Tickets Sold</div>
          <div className="text-2xl font-extrabold text-royal-ink mt-1">{Number(analytics?.totalTickets || 0).toLocaleString('en-IN')}</div>
        </div>
        <div className="bg-white border border-royal-border rounded-2xl p-5">
          <div className="text-xs text-royal-muted">F&amp;B Revenue</div>
          <div className="text-2xl font-extrabold text-royal-ink mt-1">₹{Number(analytics?.foodRevenue || 0).toLocaleString('en-IN')}</div>
        </div>
        <div className="bg-white border border-royal-border rounded-2xl p-5">
          <div className="text-xs text-royal-muted">Active Shows</div>
          <div className="text-2xl font-extrabold text-royal-ink mt-1">{Number(analytics?.activeShows || 0)}</div>
        </div>
      </div>

      <div className="text-xs text-royal-muted flex items-center justify-between pt-4 border-t border-royal-border">
        <span className="inline-flex items-center gap-2">
          <img src="/arteyssa-symbol.png" alt="Arteyssa IT Solutions" className="w-4 h-4 object-contain" />
          <strong>Powered by Arteyssa IT Solutions</strong>
        </span>
        <span>Multi-Tenant Cinema Operations</span>
      </div>
    </div>
  );
};
