import { Button, Form, Input, List, Modal, Select, Space, Switch, Typography, message, Radio } from 'antd';
import { SaveOutlined, ReloadOutlined } from '@ant-design/icons';
import { useEffect, useState } from 'react';
import { getStoredTheme, setStoredTheme, type ThemeType } from '@/app/theme';
import { ContentSection } from '@/components/page/ContentSection';
import { PageHeader } from '@/components/page/PageHeader';
import { PageLayout } from '@/components/page/PageLayout';

const defaultSettings = {
  exportPath: 'D:/DataGen-main/Export',
  previewCount: 100,
  autoOpen: true,
  defaultDataCount: 1000,
  defaultStrategy: 'mock',
};

export const SettingsPage = () => {
  const [form] = Form.useForm();
  const [theme, setTheme] = useState<ThemeType>('system');

  useEffect(() => {
    // 加载保存的主题设置
    setTheme(getStoredTheme());
  }, []);

  const handleThemeChange = (value: ThemeType) => {
    setTheme(value);
    setStoredTheme(value);
    // 调用全局主题切换函数
    if ((window as Window & { setThemeType?: (t: ThemeType) => void }).setThemeType) {
      (window as Window & { setThemeType?: (t: ThemeType) => void }).setThemeType!(value);
    }
    message.success('主题已更新');
  };

  const handleSave = (values: Record<string, unknown>) => {
    console.log('保存设置:', values);
    message.success('设置已保存');
  };

  const handleReset = () => {
    Modal.confirm({
      title: '确认重置',
      content: '确定要将通用设置恢复为默认值吗？',
      okText: '确认',
      cancelText: '取消',
      onOk: () => {
        form.setFieldsValue(defaultSettings);
        const defaultTheme: ThemeType = 'system';
        setTheme(defaultTheme);
        setStoredTheme(defaultTheme);
        if ((window as Window & { setThemeType?: (t: ThemeType) => void }).setThemeType) {
          (window as Window & { setThemeType?: (t: ThemeType) => void }).setThemeType!(defaultTheme);
        }
        message.info('已恢复默认设置');
      },
    });
  };

  return (
    <PageLayout className="settings-page">
      <PageHeader title="设置" subtitle="配置界面主题、默认导出行为和生成策略。" />

      <Space direction="vertical" size={20} style={{ width: '100%' }}>
        <ContentSection title="通用设置">
          <Form form={form} layout="vertical" onFinish={handleSave} initialValues={defaultSettings}>
            <Form.Item label="界面主题">
              <Radio.Group value={theme} onChange={(e) => handleThemeChange(e.target.value as ThemeType)}>
                <Radio.Button value="system">跟随系统</Radio.Button>
                <Radio.Button value="light">浅色</Radio.Button>
                <Radio.Button value="dark">深色</Radio.Button>
                <Radio.Button value="lightBlue">浅蓝色</Radio.Button>
                <Radio.Button value="pink">粉色</Radio.Button>
                <Radio.Button value="rainbowWhite">彩虹白</Radio.Button>
              </Radio.Group>
            </Form.Item>
            <Form.Item name="exportPath" label="默认导出目录">
              <Input placeholder="/Users/demo/Exports" />
            </Form.Item>
            <Form.Item name="previewCount" label="预览记录数">
              <Select
                options={[
                  { value: 10, label: '10 条' },
                  { value: 50, label: '50 条' },
                  { value: 100, label: '100 条' },
                  { value: 500, label: '500 条' },
                ]}
              />
            </Form.Item>
            <Form.Item name="autoOpen" label="导出后自动打开文件" valuePropName="checked">
              <Switch />
            </Form.Item>
            <Form.Item>
              <Space>
                <Button type="primary" icon={<SaveOutlined />} onClick={() => form.submit()}>
                  保存设置
                </Button>
                <Button icon={<ReloadOutlined />} onClick={handleReset}>
                  重置
                </Button>
              </Space>
            </Form.Item>
          </Form>
        </ContentSection>

        <ContentSection title="生成策略默认配置">
          <Form layout="vertical" initialValues={defaultSettings}>
            <Form.Item name="defaultDataCount" label="默认数据量">
              <Select
                options={[
                  { value: 100, label: '100 条' },
                  { value: 500, label: '500 条' },
                  { value: 1000, label: '1,000 条' },
                  { value: 5000, label: '5,000 条' },
                  { value: 10000, label: '10,000 条' },
                ]}
              />
            </Form.Item>
            <Form.Item name="defaultStrategy" label="默认填充策略">
              <Select
                options={[
                  { value: 'mock', label: 'Mock 数据' },
                  { value: 'sequence', label: '序列生成' },
                  { value: 'random', label: '随机值' },
                ]}
              />
            </Form.Item>
          </Form>
        </ContentSection>

        <ContentSection title="关于">
          <List>
            <List.Item>
              <Typography.Text>版本</Typography.Text>
              <Typography.Text type="secondary">0.1.0</Typography.Text>
            </List.Item>
            <List.Item>
              <Typography.Text>Electron</Typography.Text>
              <Typography.Text type="secondary">37.4.0</Typography.Text>
            </List.Item>
            <List.Item>
              <Typography.Text>React</Typography.Text>
              <Typography.Text type="secondary">19.2.0</Typography.Text>
            </List.Item>
            <List.Item>
              <Typography.Text>Ant Design</Typography.Text>
              <Typography.Text type="secondary">6.3.5</Typography.Text>
            </List.Item>
          </List>
        </ContentSection>
      </Space>
    </PageLayout>
  );
};
