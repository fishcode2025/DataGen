import { type ReactNode } from 'react';
import { BellOutlined, MinusOutlined, PlusOutlined } from '@ant-design/icons';
import { Badge, Button, Layout, Segmented, Space, Tooltip, Typography } from 'antd';
import type { ThemeType } from '@/app/theme';

const { Header } = Layout;

type AppBarProps = {
  platform?: string;
  electronVersion?: string;
  nodeVersion?: string;
  theme: ThemeType;
  onThemeChange: (theme: ThemeType) => void;
  zoom?: number;
  onZoomReset?: () => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  notifications?: ReactNode;
};

export const AppBar = ({
  platform,
  electronVersion,
  nodeVersion,
  theme,
  onThemeChange,
  zoom,
  onZoomReset,
  onZoomIn,
  onZoomOut,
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
        {zoom !== undefined && onZoomOut && (
          <Tooltip title="缩小">
            <Button icon={<MinusOutlined />} size="small" onClick={onZoomOut} />
          </Tooltip>
        )}
        {zoom !== undefined && onZoomReset && (
          <Tooltip title="Actual Size">
            <Button size="small" onClick={onZoomReset}>
              {Math.round(zoom * 100)}%
            </Button>
          </Tooltip>
        )}
        {zoom !== undefined && onZoomIn && (
          <Tooltip title="放大">
            <Button icon={<PlusOutlined />} size="small" onClick={onZoomIn} />
          </Tooltip>
        )}
        <Segmented<ThemeType>
          value={theme}
          onChange={onThemeChange}
          options={[
            { label: '系统', value: 'system' },
            { label: '浅色', value: 'light' },
            { label: '深色', value: 'dark' },
            { label: '浅蓝', value: 'lightBlue' },
            { label: '粉色', value: 'pink' },
            { label: '彩虹白', value: 'rainbowWhite' },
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