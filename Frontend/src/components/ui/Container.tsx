import React from 'react';

export interface ContainerProps extends React.HTMLAttributes<HTMLDivElement> {
  as?: 'div' | 'section' | 'main' | 'header' | 'footer';
  narrow?: boolean;
}

export const Container: React.FC<ContainerProps> = ({
  as: Tag = 'div',
  narrow = false,
  className = '',
  children,
  ...rest
}) => {
  const maxWidth = narrow ? 'max-w-4xl' : 'max-w-7xl';
  return (
    <Tag className={`w-full ${maxWidth} mx-auto px-4 sm:px-6 lg:px-8 ${className}`.trim()} {...rest}>
      {children}
    </Tag>
  );
};
