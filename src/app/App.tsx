import { useEffect, useMemo, useRef, useState } from 'react';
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
import { ErrorBoundary } from '@/components/ErrorBoundary';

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
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);

  useEffect(() => {
    void window.desktopApi.getAppInfo().then(setAppInfo);
  }, []);

  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.1 : 0.1;
      zoomRef.current = Math.min(2, Math.max(0.5, zoomRef.current + delta));
      document.documentElement.style.zoom = String(zoomRef.current);
      setZoom(zoomRef.current);
    };
    document.addEventListener('wheel', onWheel, { passive: false });
    return () => document.removeEventListener('wheel', onWheel);
  }, []);

  const handleZoomReset = () => {
    zoomRef.current = 1;
    document.documentElement.style.removeProperty('zoom');
    setZoom(1);
  };

  const handleZoomIn = () => {
    zoomRef.current = Math.min(2, zoomRef.current + 0.1);
    document.documentElement.style.zoom = String(zoomRef.current);
    setZoom(zoomRef.current);
  };

  const handleZoomOut = () => {
    zoomRef.current = Math.max(0.5, zoomRef.current - 0.1);
    document.documentElement.style.zoom = String(zoomRef.current);
    setZoom(zoomRef.current);
  };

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
          zoom={zoom}
          onZoomReset={handleZoomReset}
          onZoomIn={handleZoomIn}
          onZoomOut={handleZoomOut}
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
