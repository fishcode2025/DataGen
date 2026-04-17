import type { ReactNode } from 'react';
import { Layout, Menu, Tag, Typography } from 'antd';

const { Sider } = Layout;

type AppSidebarItem = {
  key: string;
  icon?: ReactNode;
  label: ReactNode;
  onClick?: () => void;
};

type AppSidebarProps = {
  items: AppSidebarItem[];
  selectedKeys: string[];
  footer?: ReactNode;
};

export const AppSidebar = ({ items, selectedKeys, footer }: AppSidebarProps) => {
  return (
    <Sider width={256} className="shell-sider">
      <div className="brand-block">
        <div className="brand-mark">DG</div>
        <div>
          <Typography.Text className="brand-title">Data Gen</Typography.Text>
          <Typography.Paragraph className="brand-subtitle">
            Excel 数据模拟器
          </Typography.Paragraph>
        </div>
      </div>

      <div className="sider-scroll-region">
        <Menu mode="inline" theme="dark" selectedKeys={selectedKeys} items={items} className="shell-menu" />

        <div className="sider-footer">
          {footer ?? (
            <>
              <Tag color="blue">Ant Design 6.3.5</Tag>
              <Typography.Paragraph className="muted-copy" style={{ marginBottom: 0 }}>
                Linear 风格设计
              </Typography.Paragraph>
            </>
          )}
        </div>
      </div>
    </Sider>
  );
};