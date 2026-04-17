import { useEffect, useMemo, useState } from 'react';
import {
  HomeOutlined,
  SettingOutlined,
  QuestionCircleOutlined,
  FolderOpenOutlined,
} from '@ant-design/icons';
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { HomePage } from '@/features/home/pages/HomePage';
import { ProjectsPage } from '@/features/home/pages/ProjectsPage';
import { SettingsPage } from '@/features/home/pages/SettingsPage';
import { HelpPage } from '@/features/home/pages/HelpPage';
import { WorkbenchPage } from '@/features/workbench/pages/WorkbenchPage';
import { getStoredTheme, setStoredTheme, type ThemeType } from '@/app/theme';
import { AppBar } from '@/app/components/AppBar';
import { AppShell } from '@/app/components/AppShell';
import { AppSidebar } from '@/app/components/AppSidebar';

const appMenu = [
  { key: '/', icon: <HomeOutlined />, label: '首页' },
  { key: '/projects', icon: <FolderOpenOutlined />, label: '项目' },
  { key: '/settings', icon: <SettingOutlined />, label: '设置' },
  { key: '/help', icon: <QuestionCircleOutlined />, label: '帮助' },
];

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [theme, setTheme] = useState<ThemeType>(() => getStoredTheme());

  useEffect(() => {
    void window.desktopApi.getAppInfo().then(setAppInfo);
  }, []);

  const handleThemeChange = (nextTheme: ThemeType) => {
    setStoredTheme(nextTheme);
    setTheme(nextTheme);
    const windowWithThemeSetter = window as Window & { setThemeType?: (themeType: ThemeType) => void };
    windowWithThemeSetter.setThemeType?.(nextTheme);
  };

  const selectedKeys = useMemo(() => {
    const matched = appMenu.find((item) => location.pathname === item.key || location.pathname.startsWith(`${item.key}/`));
    return [matched?.key ?? '/'];
  }, [location.pathname]);

  return (
    <AppShell
      sidebar={
        <AppSidebar
          selectedKeys={selectedKeys}
          items={appMenu.map((item) => ({
            ...item,
            onClick: () => navigate(item.key),
          }))}
        />
      }
      appBar={
        <AppBar
          platform={appInfo?.platform}
          electronVersion={appInfo?.versions.electron}
          nodeVersion={appInfo?.versions.node}
          theme={theme}
          onThemeChange={handleThemeChange}
        />
      }
    >
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/workbench/:projectId" element={<WorkbenchPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/help" element={<HelpPage />} />
      </Routes>
    </AppShell>
  );
}
