import type { ReactNode } from 'react';
import { Layout } from 'antd';

const { Content } = Layout;

type AppShellProps = {
  sidebar: ReactNode;
  appBar?: ReactNode;
  children: ReactNode;
};

export const AppShell = ({ sidebar, appBar, children }: AppShellProps) => {
  return (
    <Layout className="app-shell">
      {sidebar}
      <Layout>
        {appBar}
        <Content className="shell-content">{children}</Content>
      </Layout>
    </Layout>
  );
};