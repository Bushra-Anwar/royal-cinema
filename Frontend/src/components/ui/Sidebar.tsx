import React, { useState, useEffect } from 'react';

export interface SidebarItem {
  id: string;
  label: string;
  badge?: string;
  icon?: React.ReactNode;
  section?: string;
}

export interface SidebarProps {
  title?: string;
  subtitle?: string;
  brandIcon?: React.ReactNode;
  items: SidebarItem[];
  activeId: string;
  onSelect: (id: string) => void;
  footer?: React.ReactNode;
  defaultPinned?: boolean;
  expandMode?: 'overlay' | 'push';
  headerBar?: React.ReactNode;
  contentClassName?: string;
  children: React.ReactNode;
}

export const SidebarShell: React.FC<SidebarProps> = ({
  title = 'ARTEYSSA',
  subtitle = 'IT SOLUTIONS',
  brandIcon,
  items,
  activeId,
  onSelect,
  footer,
  defaultPinned = false,
  expandMode = 'overlay',
  headerBar,
  contentClassName = 'p-4 sm:p-6 lg:p-8',
  children
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(defaultPinned);
  const expanded = pinned || hovered;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerOpen(false);
        setHovered(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const isOverlay = expandMode === 'overlay';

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
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHovered(false);
        }}
        className={`fixed inset-y-0 left-0 z-50 max-w-[82vw] bg-white border-r border-royal-border flex flex-col justify-between transition-all duration-200 ease-out shrink-0 ${
          isOverlay ? 'lg:fixed lg:inset-y-0 lg:left-0 lg:h-dvh' : 'lg:sticky lg:top-0 lg:h-dvh'
        } ${
          drawerOpen ? 'translate-x-0 w-64 shadow-2xl' : '-translate-x-full lg:translate-x-0'
        } ${
          expanded ? 'lg:w-64 lg:shadow-xl' : 'lg:w-16'
        }`}
      >
        <div className="p-3 overflow-y-auto overflow-x-hidden flex-1">
          <div className={`flex items-center gap-2 pb-4 mb-4 border-b border-royal-border ${expanded ? 'justify-between' : 'lg:justify-center justify-between'}`}>
            <div className="flex items-center gap-2.5 min-w-0">
              {brandIcon || <img src="/arteyssa-symbol.png" alt="Arteyssa IT Solutions" className="w-7 h-7 object-contain shrink-0" />}
              <div className={`min-w-0 transition-opacity duration-150 ${expanded ? 'block' : 'lg:hidden block'}`}>
                <div className="font-extrabold text-sm tracking-tight text-royal-ink truncate">{title}</div>
                {subtitle && <div className="text-[10px] font-bold uppercase tracking-widest text-royal-orange truncate">{subtitle}</div>}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPinned((p) => !p)}
              aria-label={pinned ? 'Unpin sidebar' : 'Pin sidebar open'}
              aria-pressed={pinned}
              title={pinned ? 'Unpin sidebar' : 'Pin sidebar open'}
              className={`hidden lg:inline-flex w-7 h-7 items-center justify-center rounded-lg border border-royal-border text-xs text-royal-ink-muted hover:text-royal-orange hover:border-royal-orange-border transition-colors cursor-pointer shrink-0 ${
                expanded ? '' : 'hidden!'
              }`}
            >
              {pinned ? '📌' : '↦'}
            </button>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close sidebar"
              className="lg:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg border border-royal-border text-royal-ink cursor-pointer"
            >
              ✕
            </button>
          </div>

          <nav className="flex flex-col gap-1" aria-label="Workspace Navigation">
            {items.map((item, idx) => {
              const active = item.id === activeId;
              const prevSection = idx > 0 ? items[idx - 1].section : undefined;
              const showSectionHeader = Boolean(item.section && item.section !== prevSection);
              return (
                <React.Fragment key={item.id}>
                  {showSectionHeader && (
                    <div className={`${idx > 0 ? 'mt-3 pt-3 border-t border-royal-border' : ''} px-2.5 pb-1 ${expanded ? 'block' : 'lg:hidden block'}`}>
                      <span className="text-[10px] font-bold uppercase tracking-widest text-royal-ink-muted">{item.section}</span>
                    </div>
                  )}
                  {!expanded && idx > 0 && item.section && item.section !== prevSection && (
                    <div className="hidden lg:block my-2 border-t border-royal-border" />
                  )}
                  <button
                    type="button"
                    title={!expanded ? item.label : undefined}
                    aria-label={item.label}
                    onClick={() => {
                      onSelect(item.id);
                      setDrawerOpen(false);
                    }}
                    className={`w-full min-h-[42px] rounded-xl text-left text-sm font-semibold flex items-center gap-2.5 transition-colors cursor-pointer ${
                      expanded ? 'px-3 py-2 justify-between' : 'px-3 py-2 lg:px-0 lg:justify-center justify-between'
                    } ${
                      active
                        ? 'bg-royal-orange-soft text-royal-orange border border-royal-orange-border shadow-2xs'
                        : 'text-royal-ink/80 hover:bg-royal-orange-soft/60 hover:text-royal-orange border border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className="w-5 h-5 inline-flex items-center justify-center shrink-0 text-xs font-extrabold">
                        {item.icon || item.label.slice(0, 2).toUpperCase()}
                      </span>
                      <span className={`truncate whitespace-nowrap ${expanded ? 'inline' : 'lg:hidden inline'}`}>
                        {item.label}
                      </span>
                    </span>
                    {item.badge && (
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${
                          expanded ? 'inline-block' : 'lg:hidden inline-block'
                        } ${
                          active ? 'bg-royal-orange text-white' : 'bg-royal-subtle text-royal-ink-muted'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                </React.Fragment>
              );
            })}
          </nav>
        </div>

        {footer && (
          <div className={`p-3 border-t border-royal-border bg-royal-subtle/60 ${expanded ? 'block' : 'lg:hidden block'}`}>
            {footer}
          </div>
        )}
      </aside>

      <div className={`flex-1 min-w-0 flex flex-col transition-all duration-200 ${expanded || !isOverlay ? 'lg:pl-64' : 'lg:pl-16'}`}>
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

        {headerBar}

        <main className={`flex-1 min-w-0 ${contentClassName}`}>{children}</main>
      </div>
    </div>
  );
};
