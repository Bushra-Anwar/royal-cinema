import React from 'react';
import { useNavigate } from 'react-router-dom';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface SharedButtonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidthMobile?: boolean;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
}

type AnchorButtonProps = SharedButtonProps &
  React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
  };

type NativeButtonProps = SharedButtonProps &
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    href?: undefined;
  };

export type ButtonProps = AnchorButtonProps | NativeButtonProps;

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'bg-royal-orange text-white hover:bg-royal-orange-hover shadow-sm border border-transparent',
  secondary: 'bg-royal-ink text-white hover:bg-neutral-800 shadow-sm border border-transparent',
  outline:
    'bg-white text-royal-ink border border-royal-border-strong hover:border-royal-orange hover:text-royal-orange hover:bg-royal-orange-soft',
  ghost: 'bg-transparent text-royal-ink border border-transparent hover:bg-royal-orange-soft hover:text-royal-orange',
  danger: 'bg-red-600 text-white hover:bg-red-700 shadow-sm border border-transparent'
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[44px] px-4 py-2 text-xs',
  md: 'min-h-[44px] px-5 py-2.5 text-sm',
  lg: 'min-h-[48px] px-6 py-3 text-base'
};

export const Button: React.FC<ButtonProps> = (props) => {
  const {
    variant = 'primary',
    size = 'md',
    fullWidthMobile = false,
    disabled = false,
    className = '',
    children,
    ...rest
  } = props;

  const base =
    'inline-flex items-center justify-center gap-2 min-w-0 shrink-0 rounded-xl font-bold whitespace-nowrap transition-all duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-royal-orange disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer';
  const widthClass = fullWidthMobile ? 'w-full sm:w-auto' : '';
  const disabledLinkClass =
    'href' in props && props.href !== undefined && disabled ? 'opacity-55 pointer-events-none select-none' : '';
  const classes = `${base} ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${widthClass} ${disabledLinkClass} ${className}`.trim();

  const navigate = useNavigate();

  if ('href' in props && typeof props.href === 'string') {
    const targetHref = props.href;
    const { href: _ignoredHref, onClick, ...anchorRest } = rest as React.AnchorHTMLAttributes<HTMLAnchorElement>;
    const isInternalRoute = targetHref.startsWith('/') && !targetHref.startsWith('/api/') && !targetHref.endsWith('.html');
    return (
      <a
        href={disabled ? undefined : targetHref}
        aria-disabled={disabled || undefined}
        tabIndex={disabled ? -1 : anchorRest.tabIndex}
        className={classes}
        onClick={(e) => {
          if (disabled) {
            e.preventDefault();
            return;
          }
          if (onClick) onClick(e);
          if (!e.defaultPrevented && isInternalRoute && !anchorRest.target) {
            e.preventDefault();
            navigate(targetHref);
          }
        }}
        {...anchorRest}
      >
        {children}
      </a>
    );
  }

  const buttonRest = rest as React.ButtonHTMLAttributes<HTMLButtonElement>;
  return (
    <button type={buttonRest.type || 'button'} disabled={disabled} className={classes} {...buttonRest}>
      {children}
    </button>
  );
};
