import type { ReactNode } from 'react';
import { BellOutlined } from '@ant-design/icons';
import { Badge, Button, Layout, Segmented, Space, Typography } from 'antd';
import type { ThemeType } from '@/app/theme';

const { Header } = Layout;

type AppBarProps = {
  platform?: string;
  electronVersion?: string;
  nodeVersion?: string;
  theme: ThemeType;
  onThemeChange: (theme: ThemeType) => void;
  notifications?: ReactNode;
};

export const AppBar = ({
  platform,
  electronVersion,
  nodeVersion,
  theme,
  onThemeChange,
  notifications,
}: AppBarProps) => {
  return (
    <Header className="app-bar">
      <Space size={12} className="app-bar-meta">
        {platform && electronVersion && nodeVersion ? (
          <Typography.Text className="muted-copy">
            {platform} · Electron {electronVersion} · Node {nodeVersion}
          </Typography.Text>
        ) : null}
      </Space>

      <Space size={12} className="app-bar-actions">
        <Segmented<ThemeType>
          value={theme}
          onChange={onThemeChange}
          options={[
            { label: '系统', value: 'system' },
            { label: '浅色', value: 'light' },
            { label: '深色', value: 'dark' },
          ]}
          size="middle"
        />
        {notifications ?? (
          <Badge dot>
            <Button shape="circle" icon={<BellOutlined />} aria-label="通知" />
          </Badge>
        )}
      </Space>
    </Header>
  );
};