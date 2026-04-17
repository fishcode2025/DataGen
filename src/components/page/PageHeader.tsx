import type { ReactNode } from 'react';
import { Space, Typography } from 'antd';

type PageHeaderProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  breadcrumb?: ReactNode;
  status?: ReactNode;
  extra?: ReactNode;
  className?: string;
};

export const PageHeader = ({ title, subtitle, breadcrumb, status, extra, className }: PageHeaderProps) => {
  const classes = ['page-header', className].filter(Boolean).join(' ');

  return (
    <div className={classes}>
      <div className="page-header-main">
        {breadcrumb ? <div className="page-header-breadcrumb">{breadcrumb}</div> : null}
        <Space size={12} align="center" className="page-header-title-row">
          <Typography.Title level={3} style={{ margin: 0 }}>
            {title}
          </Typography.Title>
          {status}
        </Space>
        {subtitle ? <Typography.Text className="page-header-subtitle">{subtitle}</Typography.Text> : null}
      </div>
      {extra ? <div className="page-header-extra">{extra}</div> : null}
    </div>
  );
};