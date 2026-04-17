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
  DatabaseOutlined,
  SearchOutlined,
  ArrowRightOutlined,
  ClockCircleOutlined,
} from '@ant-design/icons';
import { ContentSection } from '@/components/page/ContentSection';
import type { MasterTable } from '@/types/models';

interface MasterTableListProps {
  projectId: string;
  onSelect: (id: string) => void;
}

export const MasterTableList = ({ projectId, onSelect }: MasterTableListProps) => {
  const [searchText, setSearchText] = useState('');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createForm] = Form.useForm();
  const [tables, setTables] = useState<MasterTable[]>([]);

  useEffect(() => {
    let isDisposed = false;

    const loadTables = async () => {
      setIsLoading(true);

      try {
        const nextTables = await window.desktopApi.listMasterTables(projectId);

        if (!isDisposed) {
          setTables(nextTables);
        }
      } catch (error) {
        if (!isDisposed) {
          message.error(getErrorMessage(error, '主表列表加载失败'));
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
      const newTable = await window.desktopApi.createMasterTable({
        projectId,
        name: values.name,
        description: values.description,
      });

      setTables((previousTables) => [newTable, ...previousTables]);
      message.success('主表创建成功');
      setIsCreateModalOpen(false);
      createForm.resetFields();
      onSelect(newTable.id);
    } catch (error) {
      message.error(getErrorMessage(error, '主表创建失败'));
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
          <DatabaseOutlined style={{ color: '#7170ff' }} />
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
      title: '记录数',
      dataIndex: 'recordCount',
      key: 'recordCount',
      render: (count: number) => count.toLocaleString(),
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
      title: '最近生成',
      dataIndex: 'lastGeneratedAt',
      key: 'lastGeneratedAt',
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
        title="主表定义"
        description="管理实体类主表的结构、状态和数据生成入口。"
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setIsCreateModalOpen(true)}>
            新建主表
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
        title="状态说明"
        description="主表只有通过完整性校验后，才应该进入 ready 状态并参与正式生成。"
      >
        <Space direction="vertical">
          <Typography.Paragraph type="secondary">
            <Badge status="warning" text="草稿 (draft)" />：表定义尚未完成，字段规则或键约束可能不完整。
          </Typography.Paragraph>
          <Typography.Paragraph type="secondary">
            <Badge status="success" text="就绪 (ready)" />
            ：表定义已完成并通过完整性校验，可生成数据或加入装配计划。
          </Typography.Paragraph>
        </Space>
      </ContentSection>

      <Modal
        title="新建主表"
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
            <Input placeholder="例如：人员主表" prefix={<DatabaseOutlined />} />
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
