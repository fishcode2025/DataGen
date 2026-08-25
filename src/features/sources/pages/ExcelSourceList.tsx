import { useEffect, useState } from 'react';
import {
  Button,
  Input,
  Space,
  Table,
  Tag,
  Typography,
  Modal,
  Form,
  message,
  Spin,
  Empty,
  Popconfirm,
} from 'antd';
import {
  FileExcelOutlined,
  SearchOutlined,
  ArrowRightOutlined,
  FolderOpenOutlined,
} from '@ant-design/icons';
import { getErrorMessage } from '@/utils/error';
import { ContentSection } from '@/components/page/ContentSection';
import type { ExcelSource } from '@/types/models';

interface ExcelSourceListProps {
  projectId: string;
  onSelect: (id: string) => void;
  importRequestKey?: number;
}

export const ExcelSourceList = ({ projectId, onSelect, importRequestKey = 0 }: ExcelSourceListProps) => {
  const [searchText, setSearchText] = useState('');
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isImporting, setIsImporting] = useState(false);
  const [importForm] = Form.useForm();
  const [sources, setSources] = useState<ExcelSource[]>([]);

  useEffect(() => {
    void loadSources();
  }, [projectId]);

  useEffect(() => {
    if (!projectId || importRequestKey === 0) {
      return;
    }

    setIsImportModalOpen(true);
  }, [importRequestKey, projectId]);

  const loadSources = async () => {
    setIsLoading(true);

    try {
      const nextSources = await window.desktopApi.listExcelSources(projectId);
      setSources(nextSources);
    } catch (error) {
      message.error(getErrorMessage(error, 'Excel 来源列表加载失败'));
    } finally {
      setIsLoading(false);
    }
  };

  const filteredSources = sources.filter(
    (source) =>
      source.fileName.toLowerCase().includes(searchText.toLowerCase()) ||
      source.summaryHash.toLowerCase().includes(searchText.toLowerCase())
  );

  const handleImport = async (values: { filePath: string }) => {
    setIsImporting(true);

    try {
      const result = await window.desktopApi.importExcelSource({
        projectId,
        filePath: values.filePath,
      });
      await loadSources();
      setIsImportModalOpen(false);
      importForm.resetFields();
      message[result.isDuplicateSource ? 'info' : 'success'](
        result.isDuplicateSource ? '检测到重复来源，已打开现有档案' : 'Excel 导入成功'
      );
      onSelect(result.source.id);
    } catch (error) {
      message.error(getErrorMessage(error, 'Excel 导入失败'));
    } finally {
      setIsImporting(false);
    }
  };

  const handleDelete = async (sourceId: string) => {
    try {
      await window.desktopApi.deleteExcelSource(projectId, sourceId);
      await loadSources();
      message.success('Excel 来源已删除');
    } catch (error) {
      message.error(getErrorMessage(error, '删除失败'));
    }
  };

  const handleChooseFile = async () => {
    try {
      const filePath = await window.desktopApi.chooseExcelFile();

      if (filePath) {
        importForm.setFieldValue('filePath', filePath);
      }
    } catch (error) {
      message.error(getErrorMessage(error, '文件选择失败'));
    }
  };

  const columns = [
    {
      title: '文件名',
      dataIndex: 'fileName',
      key: 'fileName',
      render: (text: string) => (
        <Space>
          <FileExcelOutlined style={{ color: '#10b981' }} />
          <span>{text}</span>
        </Space>
      ),
    },
    {
      title: 'Sheet 数量',
      dataIndex: 'sheetCount',
      key: 'sheetCount',
      render: (count: number) => `${count} 个`,
    },
    {
      title: '摘要 Hash',
      dataIndex: 'summaryHash',
      key: 'summaryHash',
      render: (hash: string) => (
        <Typography.Text code style={{ fontSize: '12px' }}>
          {hash}
        </Typography.Text>
      ),
    },
    {
      title: '导入时间',
      dataIndex: 'importedAt',
      key: 'importedAt',
      render: (date: string) => new Date(date).toLocaleString('zh-CN'),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      render: (status: string) => (
        <Tag color={status === 'active' ? 'success' : 'default'}>
          {status === 'active' ? '有效' : '已废弃'}
        </Tag>
      ),
    },
    {
      title: '操作',
      key: 'action',
      render: (_: unknown, record: { id: string }) => (
        <Space>
          <Button type="link" onClick={() => onSelect(record.id)}>
            详情 <ArrowRightOutlined />
          </Button>
          <Popconfirm
            title="确认删除"
            description="删除后将无法恢复，已派生的表定义来源引用将被清空。确定要删除吗？"
            onConfirm={() => handleDelete(record.id)}
            okText="确认删除"
            cancelText="取消"
          >
            <Button type="link" danger>
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <ContentSection
        title="Excel 来源档案"
        description="按文件结构管理可复用的 Excel 来源，并支持从来源继续派生主表或明细表。"
      >
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Input
            placeholder="搜索文件名或摘要 Hash"
            prefix={<SearchOutlined />}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ maxWidth: 400 }}
          />

          <Table
            columns={columns}
            dataSource={filteredSources}
            rowKey="id"
            loading={isLoading}
            pagination={{ pageSize: 5 }}
            locale={{
              emptyText: isLoading ? <Spin size="small" /> : <Empty description="当前项目还没有 Excel 来源" />,
            }}
          />
        </Space>
      </ContentSection>

      <ContentSection
        title="导入提示"
        description="导入会先做结构扫描和去重，再决定是创建新档案还是直接复用现有来源。"
      >
        <Typography.Paragraph type="secondary">
          导入 Excel 后，系统会扫描所有有效 sheet 并生成结构摘要。同一工作簿可多次导入，系统会根据摘要
          Hash 识别是否已存在相同结构的来源档案。
        </Typography.Paragraph>
        <Typography.Paragraph type="secondary">
          如果命中已有来源，系统会提示关联的项目和装配计划，方便快速复用。
        </Typography.Paragraph>
      </ContentSection>

      <Modal
        title="导入 Excel"
        open={isImportModalOpen}
        onCancel={() => setIsImportModalOpen(false)}
        onOk={() => importForm.submit()}
        okText="导入"
        cancelText="取消"
        width={520}
        confirmLoading={isImporting}
      >
        <Form form={importForm} layout="vertical" onFinish={handleImport}>
          <Form.Item
            name="filePath"
            label="文件路径"
            rules={[{ required: true, message: '请输入 Excel 文件路径' }]}
          >
            <Input
              placeholder="/Users/demo/Documents/example.xlsx"
              prefix={<FileExcelOutlined />}
              addonAfter={
                <Button type="link" icon={<FolderOpenOutlined />} onClick={() => void handleChooseFile()}>
                  选择文件
                </Button>
              }
            />
          </Form.Item>
          <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
            当前仅支持导入 .xlsx 文件。系统会按项目范围做来源去重，重复导入会直接定位到现有档案。
          </Typography.Paragraph>
        </Form>
      </Modal>
    </Space>
  );
};


