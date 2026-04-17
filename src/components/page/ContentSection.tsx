import type { ReactNode } from 'react';
import { Card, Typography } from 'antd';

type ContentSectionProps = {
  title?: ReactNode;
  description?: ReactNode;
  extra?: ReactNode;
  children: ReactNode;
  className?: string;
};

export const ContentSection = ({ title, description, extra, children, className }: ContentSectionProps) => {
  const classes = ['glass-card', 'content-section', className].filter(Boolean).join(' ');

  return (
    <Card className={classes} variant="borderless">
      {title || description || extra ? (
        <div className="content-section-header">
          <div className="content-section-heading">
            {title ? (
              <Typography.Title level={4} style={{ margin: 0 }}>
                {title}
              </Typography.Title>
            ) : null}
            {description ? <Typography.Text className="muted-copy">{description}</Typography.Text> : null}
          </div>
          {extra ? <div className="content-section-extra">{extra}</div> : null}
        </div>
      ) : null}
      <div className="content-section-body">{children}</div>
    </Card>
  );
};