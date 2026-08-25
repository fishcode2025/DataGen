import {
  Button,
  Card,
  Col,
  List,
  Row,
  Space,
  Spin,
  Tag,
  Typography,
} from 'antd';
import {
  FolderOpenOutlined,
  ArrowRightOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ExportRecord, Project } from '@/types/models';

interface DashboardMetrics {
  totalProjects: number;
  totalSources: number;
  totalPlans: number;
  exportSuccessRate: number;
}

export const HomePage = () => {
  const navigate = useNavigate();
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [recentExports, setRecentExports] = useState<ExportRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadDashboardData = async () => {
      try {
        setLoading(true);
        const [metricsData, recordsData] = await Promise.all([
          window.desktopApi.getDashboardMetrics(),
          window.desktopApi.listRecentExportRecords(3),
        ]);
        setMetrics(metricsData);
        setRecentExports(recordsData);
      } catch (error) {
        console.error('Failed to load dashboard data:', error);
      } finally {
        setLoading(false);
      }
    };

    loadDashboardData();
  }, []);

  const handleOpenExportDirectory = async () => {
    if (recentExports.length > 0) {
      const lastExport = recentExports[0];
      const directoryPath = lastExport.filePath.substring(0, lastExport.filePath.lastIndexOf('/'));
      await window.desktopApi.openPath(directoryPath);
    }
  };

  const handleEnterWorkbench = async () => {
    try {
      const projects = await window.desktopApi.listProjects();
      if (projects.length > 0) {
        navigate(`/workbench/${projects[0].id}`);
      } else {
        navigate('/projects');
      }
    } catch {
      navigate('/projects');
    }
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%' }}>
        <Spin size="large" />
      </div>
    );
  }

  return (
    <div className="home-page">
      {/* Stats Overview */}
      <Row gutter={[16, 16]} className="home-stats">
        <Col span={6}>
          <Card className="stat-card" variant="borderless">
            <Typography.Text className="stat-label">项目总数</Typography.Text>
            <Typography.Title level={2} className="stat-value">
              {metrics?.totalProjects ?? 0}
            </Typography.Title>
          </Card>
        </Col>
        <Col span={6}>
          <Card className="stat-card" variant="borderless">
            <Typography.Text className="stat-label">来源档案</Typography.Text>
            <Typography.Title level={2} className="stat-value">
              {metrics?.totalSources ?? 0}
            </Typography.Title>
          </Card>
        </Col>
        <Col span={6}>
          <Card className="stat-card" variant="borderless">
            <Typography.Text className="stat-label">装配计划</Typography.Text>
            <Typography.Title level={2} className="stat-value">
              {metrics?.totalPlans ?? 0}
            </Typography.Title>
          </Card>
        </Col>
        <Col span={6}>
          <Card className="stat-card" variant="borderless">
            <Typography.Text className="stat-label">导出成功率</Typography.Text>
            <Typography.Title level={2} className="stat-value">
              {metrics?.exportSuccessRate ?? 0}%
            </Typography.Title>
          </Card>
        </Col>
      </Row>

      {/* Main Content Grid */}
      <Row gutter={[16, 16]} className="home-content">
        {/* Quick Entry */}
        <Col span={12}>
          <Card className="home-card" title="快速入口" variant="borderless">
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
              <Button
                block
                size="large"
                icon={<FolderOpenOutlined />}
                onClick={() => navigate('/projects')}
              >
                查看所有项目
              </Button>
               <Button
                block
                size="large"
                icon={<PlusOutlined />}
                onClick={handleEnterWorkbench}
              >
                进入项目工作台
              </Button>
            </Space>
          </Card>
        </Col>

        {/* Recent Exports */}
        <Col span={12}>
          <Card
            className="home-card"
            title="最近导出记录"
            variant="borderless"
            extra={
              <Button type="link" onClick={handleOpenExportDirectory}>
                打开导出目录 <ArrowRightOutlined />
              </Button>
            }
          >
            {recentExports.length === 0 ? (
              <Typography.Text type="secondary">暂无导出记录</Typography.Text>
            ) : (
              <List
                dataSource={recentExports}
                renderItem={(record) => (
                  <List.Item className="export-list-item">
                    <List.Item.Meta
                      title={record.fileName}
                      description={
                        <Space direction="vertical" size={0}>
                          <Typography.Text type="secondary">
                            计划: {record.planName}
                          </Typography.Text>
                          <Typography.Text type="secondary">
                            {record.recordCount.toLocaleString()} 条记录 ·{' '}
                            {(record.fileSize / 1024).toFixed(1)} KB
                          </Typography.Text>
                        </Space>
                      }
                    />
                    <Tag color={record.status === 'success' ? 'success' : 'error'}>
                      {record.status === 'success' ? '成功' : '失败'}
                    </Tag>
                  </List.Item>
                )}
              />
            )}
          </Card>
        </Col>
      </Row>
    </div>
  );
};
