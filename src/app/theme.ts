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

// 浅蓝主题配置 — 蓝色背景 + 白色表层
export const lightBlueTheme: ThemeConfig = {
  algorithm: theme.defaultAlgorithm,
  token: {
    colorPrimary: '#3b82f6',
    colorInfo: '#3b82f6',
    colorSuccess: '#059669',
    colorBgBase: '#dbeafe',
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
      bodyBg: '#dbeafe',
      headerBg: 'rgba(255, 255, 255, 0.88)',
      siderBg: '#ffffff',
      triggerBg: '#ffffff',
      triggerColor: '#1f2937',
    },
    Menu: {
      itemBg: '#ffffff',
      subMenuItemBg: '#ffffff',
      itemSelectedBg: 'rgba(59, 130, 246, 0.12)',
      itemSelectedColor: '#3b82f6',
      itemBorderRadius: 10,
    },
    Card: {
      colorBgContainer: '#ffffff',
      colorBorderSecondary: 'rgba(0,0,0,0.08)',
      headerHeight: 56,
    },
    Table: {
      colorBgContainer: '#ffffff',
      colorFillAlter: '#eff6ff',
      colorBorderSecondary: 'rgba(0,0,0,0.06)',
      headerBg: '#f8fafc',
      headerColor: '#4b5563',
      rowHoverBg: 'rgba(59, 130, 246, 0.04)',
    },
    Tabs: {
      itemColor: '#6b7280',
      itemSelectedColor: '#1f2937',
      inkBarColor: '#3b82f6',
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
      activeBorderColor: '#3b82f6',
      hoverBorderColor: '#60a5fa',
    },
    Tag: {
      defaultBg: 'rgba(59, 130, 246, 0.08)',
      defaultColor: '#2563eb',
    },
  },
};

// 粉色主题配置 — 粉色背景 + 白色表层
export const pinkTheme: ThemeConfig = {
  algorithm: theme.defaultAlgorithm,
  token: {
    colorPrimary: '#ec4899',
    colorInfo: '#ec4899',
    colorSuccess: '#059669',
    colorBgBase: '#fce7f3',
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
      bodyBg: '#fce7f3',
      headerBg: 'rgba(255, 255, 255, 0.88)',
      siderBg: '#ffffff',
      triggerBg: '#ffffff',
      triggerColor: '#1f2937',
    },
    Menu: {
      itemBg: '#ffffff',
      subMenuItemBg: '#ffffff',
      itemSelectedBg: 'rgba(236, 72, 153, 0.12)',
      itemSelectedColor: '#ec4899',
      itemBorderRadius: 10,
    },
    Card: {
      colorBgContainer: '#ffffff',
      colorBorderSecondary: 'rgba(0,0,0,0.08)',
      headerHeight: 56,
    },
    Table: {
      colorBgContainer: '#ffffff',
      colorFillAlter: '#fdf2f8',
      colorBorderSecondary: 'rgba(0,0,0,0.06)',
      headerBg: '#f8fafc',
      headerColor: '#4b5563',
      rowHoverBg: 'rgba(236, 72, 153, 0.04)',
    },
    Tabs: {
      itemColor: '#6b7280',
      itemSelectedColor: '#1f2937',
      inkBarColor: '#ec4899',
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
      activeBorderColor: '#ec4899',
      hoverBorderColor: '#f472b6',
    },
    Tag: {
      defaultBg: 'rgba(236, 72, 153, 0.08)',
      defaultColor: '#db2777',
    },
  },
};

// 彩虹白主题配置 — 彩虹渐变背景 + 白色表层
export const rainbowWhiteTheme: ThemeConfig = {
  algorithm: theme.defaultAlgorithm,
  token: {
    colorPrimary: '#ef4444',
    colorInfo: '#3b82f6',
    colorSuccess: '#22c55e',
    colorWarning: '#f59e0b',
    colorError: '#ef4444',
    colorLink: '#ec4899',
    colorBgBase: '#fef9f0',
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
      bodyBg: '#fef9f0',
      headerBg: 'rgba(255, 255, 255, 0.88)',
      siderBg: '#ffffff',
      triggerBg: '#ffffff',
      triggerColor: '#1f2937',
    },
    Menu: {
      itemBg: '#ffffff',
      subMenuItemBg: '#ffffff',
      itemSelectedBg: 'rgba(239, 68, 68, 0.10)',
      itemSelectedColor: '#ef4444',
      itemBorderRadius: 10,
    },
    Card: {
      colorBgContainer: '#ffffff',
      colorBorderSecondary: 'rgba(0,0,0,0.08)',
      headerHeight: 56,
    },
    Table: {
      colorBgContainer: '#ffffff',
      colorFillAlter: '#fef9f0',
      colorBorderSecondary: 'rgba(0,0,0,0.06)',
      headerBg: '#f0f9ff',
      headerColor: '#0369a1',
      rowHoverBg: 'rgba(59, 130, 246, 0.04)',
    },
    Tabs: {
      itemColor: '#6b7280',
      itemSelectedColor: '#1f2937',
      inkBarColor: '#22c55e',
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
      activeBorderColor: '#3b82f6',
      hoverBorderColor: '#93c5fd',
    },
    Tag: {
      defaultBg: 'rgba(245, 158, 11, 0.08)',
      defaultColor: '#d97706',
    },
  },
};

// 主题类型
export type ThemeType = 'light' | 'dark' | 'system' | 'lightBlue' | 'pink' | 'rainbowWhite';

const THEME_STORAGE_KEY = 'app-theme-preference';

// 获取存储的主题偏好
export const getStoredTheme = (): ThemeType => {
  const stored = localStorage.getItem(THEME_STORAGE_KEY);
  const validThemes: ThemeType[] = ['light', 'dark', 'system', 'lightBlue', 'pink', 'rainbowWhite'];
  if (validThemes.includes(stored as ThemeType)) {
    return stored as ThemeType;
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
  if (theme === 'dark' || theme === 'system' && getSystemTheme() === 'dark') {
    return 'dark';
  }
  return 'light';
};

// 根据主题类型获取 Ant Design 主题配置
export const getThemeConfig = (themeType: ThemeType): ThemeConfig => {
  switch (themeType) {
    case 'lightBlue':
      return lightBlueTheme;
    case 'pink':
      return pinkTheme;
    case 'rainbowWhite':
      return rainbowWhiteTheme;
    case 'dark':
      return darkTheme;
    case 'system':
      return getSystemTheme() === 'dark' ? darkTheme : lightTheme;
    default:
      return lightTheme;
  }
};

// 兼容旧代码的导出
export const appTheme = darkTheme;
