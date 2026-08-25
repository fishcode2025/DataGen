import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { ConfigProvider, App as AntdApp } from 'antd';
import { HashRouter } from 'react-router-dom';
import zhCN from 'antd/locale/zh_CN';
import App from '@/app/App';
import { getStoredTheme, setStoredTheme, getThemeConfig, getEffectiveTheme, type ThemeType } from '@/app/theme';
import '@/styles/global.css';

// 主题提供者组件
const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [themeType, setThemeType] = useState<ThemeType>(() => getStoredTheme());

  useEffect(() => {
    // 监听系统主题变化
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => {
      if (themeType === 'system') {
        // 强制重新渲染以应用新主题
        setThemeType('system');
      }
    };

    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, [themeType]);

  useEffect(() => {
    // data-theme 保持为解析后的 'light'/'dark'（兼容现有 CSS）
    const effective = getEffectiveTheme(themeType);
    document.body.setAttribute('data-theme', effective);
    // data-theme-type 保存完整主题名，供新主题 CSS 使用
    document.body.setAttribute('data-theme-type', themeType);
  }, [themeType]);

  // 提供主题上下文供全局使用
  (window as Window & { setThemeType?: (t: ThemeType) => void }).setThemeType = (newTheme: ThemeType) => {
    setStoredTheme(newTheme);
    setThemeType(newTheme);
  };

  const themeConfig = getThemeConfig(themeType);

  return (
    <ConfigProvider locale={zhCN} theme={themeConfig}>
      <AntdApp>
        {children}
      </AntdApp>
    </ConfigProvider>
  );
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <HashRouter>
        <App />
      </HashRouter>
    </ThemeProvider>
  </React.StrictMode>,
);
