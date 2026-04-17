import type { ReactNode } from 'react';

type PageLayoutProps = {
  children: ReactNode;
  width?: 'default' | 'wide' | 'full';
  className?: string;
};

export const PageLayout = ({ children, width = 'default', className }: PageLayoutProps) => {
  const classes = ['page-layout', `page-layout-${width}`, className].filter(Boolean).join(' ');

  return <div className={classes}>{children}</div>;
};