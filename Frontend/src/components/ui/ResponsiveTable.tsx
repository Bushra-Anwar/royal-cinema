import React from 'react';

export interface ResponsiveTableProps {
  children: React.ReactNode;
  className?: string;
}

export const ResponsiveTable: React.FC<ResponsiveTableProps> = ({ children, className = '' }) => {
  return (
    <div className={`overflow-x-auto w-full rounded-xl border border-royal-border bg-white ${className}`.trim()}>
      {children}
    </div>
  );
};
