import type { ThemeConfig } from 'antd';
import { theme } from 'antd';

// 深色主题配置
export const darkTheme: ThemeConfig = {
  algorithm: theme.darkAlgorithm,
  token: {
    colorPrimary: '#7170ff',
    colorInfo: '#7170ff',
    colorSuccess: '#10b981',
    colorBgBase: '#08090a',
    colorTextBase: '#f7f8f8',
    colorBorder: 'rgba(255,255,255,0.08)',
    colorSplit: 'rgba(255,255,255,0.06)',
    borderRadius: 12,
    wireframe: false,
    fontFamily:
      'Inter Variable, SF Pro Display, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif',
    fontSize: 14,
    controlHeight: 42,
    boxShadow:
      '0 18px 60px rgba(0, 0, 0, 0.38), 0 0 0 1px rgba(255,255,255,0.04)',
  },
  components: {
    Layout: {
      bodyBg: '#08090a',
      headerBg: 'rgba(15, 16, 17, 0.88)',
      siderBg: '#0f1011',
      triggerBg: '#0f1011',
      triggerColor: '#f7f8f8',
    },
    Menu: {
      darkItemBg: '#0f1011',
      darkSubMenuItemBg: '#0f1011',
      darkItemSelectedBg: 'rgba(113, 112, 255, 0.18)',
      darkItemSelectedColor: '#f7f8f8',
      itemBorderRadius: 10,
    },
    Card: {
      colorBgContainer: '#191a1b',
      colorBorderSecondary: 'rgba(255,255,255,0.08)',
      headerHeight: 56,
    },
    Table: {
      colorBgContainer: '#191a1b',
      colorFillAlter: '#111214',
      colorBorderSecondary: 'rgba(255,255,255,0.06)',
      headerBg: '#111214',
      headerColor: '#d0d6e0',
      rowHoverBg: 'rgba(113, 112, 255, 0.08)',
    },
    Tabs: {
      itemColor: '#8a8f98',
      itemSelectedColor: '#f7f8f8',
      inkBarColor: '#7170ff',
    },
    Button: {
      primaryShadow: 'none',
      defaultBorderColor: 'rgba(255,255,255,0.08)',
      defaultBg: 'rgba(255,255,255,0.03)',
      defaultColor: '#f7f8f8',
      borderRadius: 10,
    },
    Input: {
      colorBgContainer: '#111214',
      colorBorder: 'rgba(255,255,255,0.08)',
      activeBorderColor: '#7170ff',
      hoverBorderColor: '#828fff',
    },
    Tag: {
      defaultBg: 'rgba(255,255,255,0.04)',
      defaultColor: '#d0d6e0',
    },
  },
};

// 浅色主题配置
export const lightTheme: ThemeConfig = {
  algorithm: theme.defaultAlgorithm,
  token: {
    colorPrimary: '#7170ff',
    colorInfo: '#7170ff',
    colorSuccess: '#10b981',
    colorBgBase: '#ffffff',
    colorTextBase: '#1f2937',
    colorBorder: 'rgba(0,0,0,0.08)',
    colorSplit: 'rgba(0,0,0,0.06)',
    borderRadius: 12,
    wireframe: false,
    fontFamily:
      'Inter Variable, SF Pro Display, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif',
    fontSize: 14,
    controlHeight: 42,
    boxShadow:
      '0 18px 60px rgba(0, 0, 0, 0.08), 0 0 0 1px rgba(0,0,0,0.04)',
  },
  components: {
    Layout: {
      bodyBg: '#f8fafc',
      headerBg: 'rgba(255, 255, 255, 0.88)',
      siderBg: '#ffffff',
      triggerBg: '#ffffff',
      triggerColor: '#1f2937',
    },
    Menu: {
      itemBg: '#ffffff',
      subMenuItemBg: '#ffffff',
      itemSelectedBg: 'rgba(113, 112, 255, 0.12)',
      itemSelectedColor: '#7170ff',
      itemBorderRadius: 10,
    },
    Card: {
      colorBgContainer: '#ffffff',
      colorBorderSecondary: 'rgba(0,0,0,0.08)',
      headerHeight: 56,
    },
    Table: {
      colorBgContainer: '#ffffff',
      colorFillAlter: '#f8fafc',
      colorBorderSecondary: 'rgba(0,0,0,0.06)',
      headerBg: '#f8fafc',
      headerColor: '#4b5563',
      rowHoverBg: 'rgba(113, 112, 255, 0.04)',
    },
    Tabs: {
      itemColor: '#6b7280',
      itemSelectedColor: '#1f2937',
      inkBarColor: '#7170ff',
    },
    Button: {
      primaryShadow: 'none',
      defaultBorderColor: 'rgba(0,0,0,0.08)',
      defaultBg: '#f9fafb',
      defaultColor: '#1f2937',
      borderRadius: 10,
    },
    Input: {
      colorBgContainer: '#f9fafb',
      colorBorder: 'rgba(0,0,0,0.08)',
      activeBorderColor: '#7170ff',
      hoverBorderColor: '#828fff',
    },
    Tag: {
      defaultBg: 'rgba(0,0,0,0.04)',
      defaultColor: '#4b5563',
    },
  },
};

// 主题类型
export type ThemeType = 'light' | 'dark' | 'system';

const THEME_STORAGE_KEY = 'app-theme-preference';

// 获取存储的主题偏好
export const getStoredTheme = (): ThemeType => {
  const stored = localStorage.getItem(THEME_STORAGE_KEY);
  if (stored === 'light' || stored === 'dark' || stored === 'system') {
    return stored;
  }
  return 'system';
};

// 保存主题偏好
export const setStoredTheme = (theme: ThemeType) => {
  localStorage.setItem(THEME_STORAGE_KEY, theme);
};

// 获取系统主题
export const getSystemTheme = (): 'light' | 'dark' => {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
};

// 获取实际应用的主题
export const getEffectiveTheme = (theme: ThemeType): 'light' | 'dark' => {
  if (theme === 'system') {
    return getSystemTheme();
  }
  return theme;
};

// 根据主题类型获取 Ant Design 主题配置
export const getThemeConfig = (themeType: ThemeType): ThemeConfig => {
  const effective = getEffectiveTheme(themeType);
  return effective === 'dark' ? darkTheme : lightTheme;
};

// 兼容旧代码的导出
export const appTheme = darkTheme;
