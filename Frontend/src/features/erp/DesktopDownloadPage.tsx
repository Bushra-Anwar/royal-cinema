import React, { useEffect, useState } from 'react';
import { royalFetch } from '../../api/royalApiClient';
import { useSession } from '../../hooks/useSession';
import { Button } from '../../components/ui';

interface ReleaseMeta {
  version?: string;
  platform?: string;
  releaseDate?: string;
  fileSize?: string;
  fileName?: string;
  sha256?: string;
}

export const DesktopDownloadPage: React.FC = () => {
  const session = useSession();
  const [release, setRelease] = useState<ReleaseMeta | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    royalFetch<ReleaseMeta>('/api/desktop/latest-version')
      .then((res) => {
        if (res.ok && res.json) setRelease(res.json);
      })
      .catch(() => {});
  }, []);

  const handleDownload = async () => {
    setStatusMsg('');
    setDownloading(true);
    try {
      const res = await royalFetch<{ ok?: boolean; downloadToken?: string; message?: string }>('/api/saas/releases/download-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      if (!res.ok || !res.json?.downloadToken) {
        setStatusMsg(res.json?.message || 'Authorized Company Admin or SaaS Owner session required to download.');
        return;
      }
      window.location.assign(`/api/saas/releases/download?token=${encodeURIComponent(res.json.downloadToken)}`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto w-full px-4 py-10">
      <div className="bg-white border border-royal-border rounded-2xl p-6 sm:p-8 shadow-sm">
        <div className="flex items-center gap-3 pb-4 border-b border-royal-border">
          <img src="/arteyssa-symbol.png" alt="Arteyssa IT Solutions" className="w-10 h-10 object-contain" />
          <div>
            <div className="text-xs font-extrabold tracking-wider text-[#c2410c]">ARTEYSSA IT SOLUTIONS</div>
            <h1 className="text-xl font-extrabold text-royal-ink">Desktop ERP Installer (Windows x64)</h1>
          </div>
        </div>

        <p className="text-sm text-royal-muted mt-4">
          Authorized multi-station desktop client for Box Office POS, F&amp;B Concessions, KDS, and thermal ticket printing.
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-6 text-xs">
          <div className="p-3 rounded-xl bg-[#fffaf3] border border-royal-border">
            <div className="text-royal-muted">Version</div>
            <div className="font-bold mt-1">{release?.version || 'v0.3.2'}</div>
          </div>
          <div className="p-3 rounded-xl bg-[#fffaf3] border border-royal-border">
            <div className="text-royal-muted">Platform</div>
            <div className="font-bold mt-1">{release?.platform || 'Windows (x64)'}</div>
          </div>
          <div className="p-3 rounded-xl bg-[#fffaf3] border border-royal-border">
            <div className="text-royal-muted">File Size</div>
            <div className="font-bold mt-1">{release?.fileSize || '89.9 MB'}</div>
          </div>
          <div className="p-3 rounded-xl bg-[#fffaf3] border border-royal-border">
            <div className="text-royal-muted">Release Date</div>
            <div className="font-bold mt-1">{release?.releaseDate || '26 Dec 2026'}</div>
          </div>
        </div>

        {release?.sha256 && (
          <div className="text-[11px] text-royal-muted bg-slate-50 border border-slate-200 rounded-lg p-3 mb-5 break-all">
            <strong>SHA-256:</strong> {release.sha256}
          </div>
        )}

        {statusMsg && (
          <div className="mb-4 p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
            {statusMsg}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={handleDownload} disabled={downloading}>
            {downloading ? 'Preparing Authorized Download...' : 'Download Windows Installer (.exe)'}
          </Button>
          {!session.authenticated && (
            <span className="text-xs text-royal-muted">Requires active Company Admin or SaaS Owner sign-in.</span>
          )}
        </div>

        <div className="mt-6 pt-4 border-t border-royal-border flex items-center justify-between text-xs text-royal-muted">
          <span className="inline-flex items-center gap-2">
            <img src="/arteyssa-symbol.png" alt="Arteyssa IT Solutions" className="w-4 h-4 object-contain" />
            <strong>Powered by Arteyssa IT Solutions</strong>
          </span>
          <span>Arteyssa IT Solutions</span>
        </div>
      </div>
    </div>
  );
};
