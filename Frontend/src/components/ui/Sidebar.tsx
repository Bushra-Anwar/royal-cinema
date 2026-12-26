import React, { useState, useEffect } from 'react';

export interface SidebarItem {
  id: string;
  label: string;
  badge?: string;
}

export interface SidebarProps {
  title?: string;
  subtitle?: string;
  items: SidebarItem[];
  activeId: string;
  onSelect: (id: string) => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export const SidebarShell: React.FC<SidebarProps> = ({
  title = 'ARTEYSSA',
  subtitle = 'IT SOLUTIONS',
  items,
  activeId,
  onSelect,
  footer,
  children
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="min-h-dvh w-full flex bg-royal-cream text-royal-ink">
      {drawerOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-xs lg:hidden"
          onClick={() => setDrawerOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 max-w-[82vw] bg-white border-r border-royal-border flex flex-col justify-between transition-transform duration-200 lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0 shrink-0 ${
          drawerOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'
        }`}
      >
        <div className="p-4 overflow-y-auto flex-1">
          <div className="flex items-center justify-between gap-2 pb-4 mb-4 border-b border-royal-border">
            <div className="flex items-center gap-2.5 min-w-0">
              <img src="/arteyssa-symbol.png" alt="Arteyssa IT Solutions" className="w-7 h-7 object-contain shrink-0" />
              <div className="min-w-0">
                <div className="font-extrabold text-sm tracking-tight text-royal-ink truncate">{title}</div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-royal-orange truncate">{subtitle}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close sidebar"
              className="lg:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg border border-royal-border text-royal-ink cursor-pointer"
            >
              ✕
            </button>
          </div>

          <nav className="flex flex-col gap-1.5" aria-label="Workspace Navigation">
            {items.map((item) => {
              const active = item.id === activeId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelect(item.id);
                    setDrawerOpen(false);
                  }}
                  className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-left text-sm font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    active
                      ? 'bg-royal-orange text-white shadow-xs'
                      : 'text-royal-ink/80 hover:bg-royal-orange-soft hover:text-royal-orange'
                  }`}
                >
                  <span className="truncate">{item.label}</span>
                  {item.badge && (
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${
                        active ? 'bg-white/20 text-white' : 'bg-royal-subtle text-royal-ink-muted'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {footer && <div className="p-4 border-t border-royal-border bg-royal-subtle/60">{footer}</div>}
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <div className="lg:hidden sticky top-0 z-30 flex items-center gap-3 px-4 py-3 bg-white/95 backdrop-blur-md border-b border-royal-border">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={drawerOpen}
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl border border-royal-border-strong bg-white text-royal-ink cursor-pointer"
          >
            ☰
          </button>
          <span className="font-bold text-sm truncate">{title}</span>
        </div>

        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
};
