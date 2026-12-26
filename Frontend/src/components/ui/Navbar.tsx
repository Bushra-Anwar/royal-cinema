import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Container } from './Container';

export interface NavItem {
  label: string;
  href: string;
}

export interface NavbarProps {
  brandTitle?: string;
  brandHref?: string;
  items?: NavItem[];
  actions?: React.ReactNode;
}

export const Navbar: React.FC<NavbarProps> = ({
  brandTitle = 'ARTEYSSA IT SOLUTIONS',
  brandHref = '/',
  items = [],
  actions
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <header className="sticky top-0 z-40 w-full bg-white/90 backdrop-blur-md border-b border-royal-border">
      <Container className="flex items-center justify-between gap-3 py-3">
        <Link
          to={brandHref}
          className="inline-flex items-center gap-2.5 font-bold text-base sm:text-lg text-royal-ink whitespace-nowrap min-h-[44px]"
        >
          <img
            src="/arteyssa-symbol.png"
            alt="Arteyssa IT Solutions"
            className="w-9 h-9 rounded-lg object-contain shrink-0"
          />
          <span>{brandTitle}</span>
        </Link>

        <nav className="hidden lg:flex items-center gap-6" aria-label="Primary">
          {items.map((item) =>
            item.href.startsWith('#') ? (
              <a
                key={item.href}
                href={item.href}
                className="text-sm font-semibold text-royal-ink/80 hover:text-royal-orange whitespace-nowrap py-2 transition-colors"
              >
                {item.label}
              </a>
            ) : (
              <Link
                key={item.href}
                to={item.href}
                className="text-sm font-semibold text-royal-ink/80 hover:text-royal-orange whitespace-nowrap py-2 transition-colors"
              >
                {item.label}
              </Link>
            )
          )}
        </nav>

        <div className="flex items-center gap-2 sm:gap-3">
          {actions && <div className="hidden sm:flex items-center gap-2.5 flex-wrap">{actions}</div>}
          <button
            type="button"
            aria-label="Toggle navigation menu"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="lg:hidden inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl border border-royal-border-strong bg-white text-royal-ink cursor-pointer"
          >
            <span className="text-lg leading-none">{mobileOpen ? '✕' : '☰'}</span>
          </button>
        </div>
      </Container>

      {mobileOpen && (
        <div className="lg:hidden border-t border-royal-border bg-white px-4 py-4 shadow-lg">
          <nav className="flex flex-col gap-2" aria-label="Mobile Primary">
            {items.map((item) =>
              item.href.startsWith('#') ? (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className="min-h-[44px] flex items-center px-3 rounded-xl text-sm font-semibold text-royal-ink hover:bg-royal-orange-soft hover:text-royal-orange"
                >
                  {item.label}
                </a>
              ) : (
                <Link
                  key={item.href}
                  to={item.href}
                  onClick={() => setMobileOpen(false)}
                  className="min-h-[44px] flex items-center px-3 rounded-xl text-sm font-semibold text-royal-ink hover:bg-royal-orange-soft hover:text-royal-orange"
                >
                  {item.label}
                </Link>
              )
            )}
            {actions && <div className="sm:hidden pt-3 mt-2 border-t border-royal-border flex flex-wrap gap-3">{actions}</div>}
          </nav>
        </div>
      )}
    </header>
  );
};
