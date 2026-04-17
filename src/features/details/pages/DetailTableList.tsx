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
} from 'antd';
import {
  PlusOutlined,
  DeploymentUnitOutlined,
  SearchOutlined,
  ArrowRightOutlined,
  LinkOutlined,
} from '@ant-design/icons';
import { ContentSection } from '@/components/page/ContentSection';
import type { DetailTable } from '@/types/models';

interface DetailTableListProps {
  projectId: string;
  onSelect: (id: string) => void;
}

export const DetailTableList = ({ projectId, onSelect }: DetailTableListProps) => {
  const [searchText, setSearchText] = useState('');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createForm] = Form.useForm();
  const [tables, setTables] = useState<DetailTable[]>([]);

  useEffect(() => {
    let isDisposed = false;

    const loadTables = async () => {
      setIsLoading(true);

      try {
        const nextTables = await window.desktopApi.listDetailTables(projectId);

        if (!isDisposed) {
          setTables(nextTables);
        }
      } catch (error) {
        if (!isDisposed) {
          message.error(getErrorMessage(error, '明细表列表加载失败'));
        }
      } finally {
        if (!isDisposed) {
          setIsLoading(false);
        }
      }
    };

    void loadTables();

    return () => {
      isDisposed = true;
    };
  }, [projectId]);

  const filteredTables = tables.filter(
    (table) =>
      table.name.toLowerCase().includes(searchText.toLowerCase()) ||
      table.description.toLowerCase().includes(searchText.toLowerCase())
  );

  const handleCreate = async (values: { name: string; description?: string }) => {
    setIsSubmitting(true);

    try {
      const newTable = await window.desktopApi.createDetailTable({
        projectId,
        name: values.name,
        description: values.description,
      });

      setTables((previousTables) => [newTable, ...previousTables]);
      message.success('明细表创建成功');
      setIsCreateModalOpen(false);
      createForm.resetFields();
      onSelect(newTable.id);
    } catch (error) {
      message.error(getErrorMessage(error, '明细表创建失败'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const columns = [
    {
      title: '表名',
      dataIndex: 'name',
      key: 'name',
      render: (text: string) => (
        <Space>
          <DeploymentUnitOutlined style={{ color: '#7170ff' }} />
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
      title: '字段数',
      dataIndex: 'fields',
      key: 'fields',
      render: (fields: unknown[]) => fields.length,
    },
    {
      title: '引用主表',
      key: 'references',
      render: (_: unknown, record: { references: { masterTableName: string }[] }) => (
        <Space size={4} wrap>
          {record.references.map((ref, i) => (
            <Tag key={i} icon={<LinkOutlined />}>
              {ref.masterTableName}
            </Tag>
          ))}
        </Space>
      ),
    },
    {
      title: '来源',
      key: 'source',
      render: (_: unknown, record: { sourceId?: string }) => (
        <Tag color={record.sourceId ? 'blue' : 'default'}>
          {record.sourceId ? 'Excel 派生' : '手工创建'}
        </Tag>
      ),
    },
    {
      title: '操作',
      key: 'action',
      render: (_: unknown, record: { id: string }) => (
        <Button type="link" onClick={() => onSelect(record.id)}>
          详情 <ArrowRightOutlined />
        </Button>
      ),
    },
  ];

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <ContentSection
        title="明细表定义"
        description="管理事实类明细表，并维护它们对主表的引用关系。"
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setIsCreateModalOpen(true)}>
            新建明细表
          </Button>
        }
      >
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Input
            placeholder="搜索表名或描述"
            prefix={<SearchOutlined />}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ maxWidth: 400 }}
          />

          <Table
            columns={columns}
            dataSource={filteredTables}
            loading={isLoading}
            rowKey="id"
            pagination={{ pageSize: 5 }}
          />
        </Space>
      </ContentSection>

      <ContentSection
        title="明细表说明"
        description="明细表记录事件或流水，本身不独立存在，需要通过槽位映射挂接到主表。"
      >
        <Typography.Paragraph type="secondary">
          明细表是事实记录表，依赖主表数据（如通话记录、交易流水）。每个明细表需要配置一个或多个主表引用，
          并在每个主表下显式定义 1 到 2 个槽位绑定。
        </Typography.Paragraph>
        <Typography.Paragraph type="secondary">
          生成数据时，系统按槽位取样并一次性填充该槽位下全部字段，保证同槽位字段来自同一条主记录。
        </Typography.Paragraph>
      </ContentSection>

      <Modal
        title="新建明细表"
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
            label="表名"
            rules={[{ required: true, message: '请输入表名' }]}
          >
            <Input placeholder="例如：通话明细表" prefix={<DeploymentUnitOutlined />} />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea rows={3} placeholder="可选：输入表描述" />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  );
};

const getErrorMessage = (error: unknown, fallbackMessage: string): string => {
  return error instanceof Error ? error.message : fallbackMessage;
};
