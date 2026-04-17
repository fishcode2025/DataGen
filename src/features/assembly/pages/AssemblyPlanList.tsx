import { useEffect, useState } from 'react';
import {
  Button,
  Form,
  Input,
  Modal,
  Space,
  Table,
  Tag,
  Typography,
  Badge,
  message,
  Empty,
  Spin,
} from 'antd';
import {
  PlusOutlined,
  LaptopOutlined,
  SearchOutlined,
  ArrowRightOutlined,
  DownloadOutlined,
  ClockCircleOutlined,
  DeleteOutlined,
} from '@ant-design/icons';
import { ContentSection } from '@/components/page/ContentSection';
import type { AssemblyPlan } from '@/types/models';

interface AssemblyPlanListProps {
  projectId: string;
  onSelect: (id: string) => void;
}

export const AssemblyPlanList = ({ projectId, onSelect }: AssemblyPlanListProps) => {
  const [searchText, setSearchText] = useState('');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createForm] = Form.useForm();
  const [plans, setPlans] = useState<AssemblyPlan[]>([]);

  useEffect(() => {
    let isDisposed = false;

    const loadPlans = async () => {
      setIsLoading(true);

      try {
        const nextPlans = await window.desktopApi.listAssemblyPlans(projectId);

        if (!isDisposed) {
          setPlans(nextPlans);
        }
      } catch (error) {
        if (!isDisposed) {
          message.error(getErrorMessage(error, '装配计划列表加载失败'));
        }
      } finally {
        if (!isDisposed) {
          setIsLoading(false);
        }
      }
    };

    void loadPlans();

    return () => {
      isDisposed = true;
    };
  }, [projectId]);

  const filteredPlans = plans.filter(
    (plan) =>
      plan.name.toLowerCase().includes(searchText.toLowerCase()) ||
      plan.description.toLowerCase().includes(searchText.toLowerCase())
  );

  const handleCreate = async (values: { name: string; description?: string }) => {
    setIsSubmitting(true);

    try {
      const newPlan = await window.desktopApi.createAssemblyPlan({
        projectId,
        name: values.name,
        description: values.description,
      });

      setPlans((previousPlans) => [newPlan, ...previousPlans]);
      message.success('装配计划创建成功');
      setIsCreateModalOpen(false);
      createForm.resetFields();
      onSelect(newPlan.id);
    } catch (error) {
      message.error(getErrorMessage(error, '装配计划创建失败'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (planId: string, planName: string) => {
    Modal.confirm({
      title: '确认删除',
      content: `确定要删除装配计划"${planName}"吗？此操作不可撤销。`,
      okText: '删除',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
        try {
          await window.desktopApi.deleteAssemblyPlan(projectId, planId);
          setPlans((previousPlans) => previousPlans.filter((p) => p.id !== planId));
          message.success('装配计划已删除');
        } catch (error) {
          message.error(getErrorMessage(error, '装配计划删除失败'));
        }
      },
    });
  };

  const columns = [
    {
      title: '计划名称',
      dataIndex: 'name',
      key: 'name',
      render: (text: string) => (
        <Space>
          <LaptopOutlined style={{ color: '#7170ff' }} />
          <span>{text}</span>
        </Space>
      ),
    },
    {
      title: '描述',
      dataIndex: 'description',
      key: 'description',
      ellipsis: true,
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      render: (status: string) => (
        <Badge
          status={status === 'ready' ? 'success' : 'warning'}
          text={status === 'ready' ? '就绪' : '草稿'}
        />
      ),
    },
    {
      title: '数据表数量',
      key: 'sheets',
      render: (_: unknown, record: { sheets: unknown[] }) => (
        <Tag>{record.sheets.length} 个 sheet</Tag>
      ),
    },
    {
      title: '共享组',
      key: 'sharedGroups',
      render: (_: unknown, record: { sharedGroups: { name: string }[] }) => (
        <Space size={4} wrap>
          {record.sharedGroups.map((g) => (
            <Tag key={g.name} color="geekblue">
              {g.name}
            </Tag>
          ))}
        </Space>
      ),
    },
    {
      title: '最近预览',
      dataIndex: 'lastPreviewAt',
      key: 'lastPreviewAt',
      render: (date?: string) =>
        date ? (
          <Space size={4}>
            <ClockCircleOutlined />
            {new Date(date).toLocaleDateString('zh-CN')}
          </Space>
        ) : (
          '-'
        ),
    },
    {
      title: '最近导出',
      dataIndex: 'lastExportAt',
      key: 'lastExportAt',
      render: (date?: string) =>
        date ? (
          <Space size={4}>
            <DownloadOutlined />
            {new Date(date).toLocaleDateString('zh-CN')}
          </Space>
        ) : (
          '-'
        ),
    },
    {
      title: '操作',
      key: 'action',
      render: (_: unknown, record: { id: string; name: string }) => (
        <Space>
          <Button type="link" onClick={() => onSelect(record.id)}>
            详情 <ArrowRightOutlined />
          </Button>
          <Button type="link" danger onClick={() => handleDelete(record.id, record.name)}>
            <DeleteOutlined />
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <ContentSection
        title="装配计划"
        description="把 ready 状态的主表与明细表按 sheet 顺序、共享组和采样规则装配成导出文件。"
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setIsCreateModalOpen(true)}>
            新建装配计划
          </Button>
        }
      >
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Input
            placeholder="搜索计划名称或描述"
            prefix={<SearchOutlined />}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ maxWidth: 400 }}
          />

          <Table
            columns={columns}
            dataSource={filteredPlans}
            loading={isLoading}
            rowKey="id"
            pagination={{ pageSize: 5 }}
            locale={{
              emptyText: isLoading ? <Spin size="small" /> : <Empty description="未找到装配计划" />,
            }}
          />
        </Space>
      </ContentSection>

      <ContentSection
        title="装配计划说明"
        description="装配层负责把多个数据表组合成一个多 sheet 交付结果。"
      >
        <Typography.Paragraph type="secondary">
          装配计划将多个 ready 状态的主表和明细表组合成一个多 sheet Excel 文件。
          配置 sheet 顺序、展开模式、槽位取样参数和共享组，然后执行预览或导出。
        </Typography.Paragraph>
        <Typography.Paragraph type="secondary">
          只有状态为 ready 的数据表才能加入装配计划。
        </Typography.Paragraph>
      </ContentSection>

      <Modal
        title="新建装配计划"
        open={isCreateModalOpen}
        onCancel={() => setIsCreateModalOpen(false)}
        onOk={() => createForm.submit()}
        okText="创建"
        cancelText="取消"
        width={480}
        confirmLoading={isSubmitting}
      >
        <Form form={createForm} layout="vertical" onFinish={handleCreate}>
          <Form.Item
            name="name"
            label="计划名称"
            rules={[{ required: true, message: '请输入计划名称' }]}
          >
            <Input placeholder="例如：人员-通话装配" prefix={<LaptopOutlined />} />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea rows={3} placeholder="可选：输入计划描述" />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  );
};

const getErrorMessage = (error: unknown, fallbackMessage: string): string => {
  return error instanceof Error ? error.message : fallbackMessage;
};
