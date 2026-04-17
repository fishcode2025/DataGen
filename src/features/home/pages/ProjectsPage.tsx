import { useEffect, useState } from 'react';
import {
  Button,
  Form,
  Input,
  Modal,
  Pagination,
  Popconfirm,
  Space,
  Table,
  Typography,
  type TableColumnsType,
  message,
} from 'antd';
import {
  PlusOutlined,
  SearchOutlined,
  FolderOpenOutlined,
  EditOutlined,
  CopyOutlined,
  DeleteOutlined,
  ArrowRightOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { ContentSection } from '@/components/page/ContentSection';
import { PageHeader } from '@/components/page/PageHeader';
import { PageLayout } from '@/components/page/PageLayout';
import type { Project } from '@/types/models';

export const ProjectsPage = () => {
  const navigate = useNavigate();
  const [searchText, setSearchText] = useState('');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingProjectId, setDeletingProjectId] = useState<string | null>(null);
  const [createForm] = Form.useForm();
  const [projects, setProjects] = useState<Project[]>([]);
  const pageSize = 10;

  useEffect(() => {
    void loadProjects();
  }, []);

  const filteredProjects = projects.filter(
    (project) =>
      project.name.toLowerCase().includes(searchText.toLowerCase()) ||
      project.description.toLowerCase().includes(searchText.toLowerCase())
  );

  const totalPages = Math.max(1, Math.ceil(filteredProjects.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);

  useEffect(() => {
    if (currentPage !== safeCurrentPage) {
      setCurrentPage(safeCurrentPage);
    }
  }, [currentPage, safeCurrentPage]);

  const paginatedProjects = filteredProjects.slice(
    (safeCurrentPage - 1) * pageSize,
    safeCurrentPage * pageSize
  );

  async function loadProjects() {
    setIsLoading(true);

    try {
      const nextProjects = await window.desktopApi.listProjects();
      setProjects(nextProjects);
    } catch (error) {
      message.error(getErrorMessage(error, '项目列表加载失败'));
    } finally {
      setIsLoading(false);
    }
  }

  const handleCreate = async (values: { name: string; description?: string }) => {
    setIsSubmitting(true);

    try {
      const createdProject = await window.desktopApi.createProject(values);
      setProjects((previousProjects) => [createdProject, ...previousProjects]);
      setCurrentPage(1);
      message.success('项目创建成功');
      setIsCreateModalOpen(false);
      createForm.resetFields();
    } catch (error) {
      message.error(getErrorMessage(error, '项目创建失败'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEdit = (project: Project) => {
    message.info(`编辑项目: ${project.name}`);
  };

  const handleCopy = (project: Project) => {
    message.info(`复制功能暂未开放，将在项目配置持久化完成后支持：${project.name}`);
  };

  const handleDelete = async (projectId: string) => {
    setDeletingProjectId(projectId);

    try {
      await window.desktopApi.deleteProject(projectId);
      setProjects((previousProjects) => previousProjects.filter((project) => project.id !== projectId));
      message.success('项目删除成功');
    } catch (error) {
      message.error(getErrorMessage(error, '项目删除失败'));
    } finally {
      setDeletingProjectId(null);
    }
  };

  const handleOpenProject = (_projectId: string) => {
    navigate(`/workbench/${_projectId}`);
  };

  const columns: TableColumnsType<Project> = [
    {
      title: '项目名称',
      dataIndex: 'name',
      key: 'name',
      width: 200,
      ellipsis: true,
      render: (text: string) => (
        <div className="project-name-cell">
          <FolderOpenOutlined style={{ color: '#7170ff' }} />
          <Typography.Text ellipsis className="project-name-text">
            {text}
          </Typography.Text>
        </div>
      ),
    },
    {
      title: '描述',
      dataIndex: 'description',
      key: 'description',
      width: 240,
      ellipsis: true,
      render: (text: string) => (
        <Typography.Text ellipsis className="project-cell-text">
          {text}
        </Typography.Text>
      ),
    },
    {
      title: '操作',
      key: 'action',
      width: 340,
      render: (_: unknown, record: Project) => (
        <div className="project-table-actions">
          <Button
            type="link"
            size="small"
            onClick={() => handleOpenProject(record.id)}
          >
            详情
          </Button>
          <Button
            type="link"
            size="small"
            onClick={() => handleEdit(record)}
          >
            编辑
          </Button>
          <Button
            type="link"
            size="small"
            onClick={() => handleCopy(record)}
          >
            复制
          </Button>
          <Popconfirm
            title="确认删除"
            description={`确定要删除项目 "${record.name}" 吗？`}
            onConfirm={async () => handleDelete(record.id)}
            okText="删除"
            cancelText="取消"
          >
            <Button
              type="link"
              size="small"
              danger
              loading={deletingProjectId === record.id}
            >
              删除
            </Button>
          </Popconfirm>
        </div>
      ),
    },
  ];

  return (
    <PageLayout className="projects-page" width="full">
      <PageHeader title="项目管理" subtitle="创建新项目、查看状态并进入项目工作台。" />

      <ContentSection
        className="projects-card"
        title="项目列表"
        extra={
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setIsCreateModalOpen(true)}
          >
            创建项目
          </Button>
        }
      >
        <Space direction="vertical" size={16} className="projects-card-body">
          <Input
            className="projects-search"
            placeholder="搜索项目名称或描述"
            prefix={<SearchOutlined />}
            value={searchText}
            onChange={(e) => {
              setSearchText(e.target.value);
              setCurrentPage(1);
            }}
          />

          <Table
            className="projects-table"
            columns={columns}
            dataSource={paginatedProjects}
            rowKey="id"
            loading={isLoading}
            pagination={false}
            scroll={{ x: 'max-content', y: 'calc(100vh - 400px)' }}
          />

          <div className="projects-pagination">
            <Pagination
              current={safeCurrentPage}
              pageSize={pageSize}
              total={filteredProjects.length}
              onChange={setCurrentPage}
              showSizeChanger={false}
            />
          </div>
        </Space>
      </ContentSection>

      <Modal
        title="创建项目"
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
            label="项目名称"
            rules={[{ required: true, message: '请输入项目名称' }]}
          >
            <Input placeholder="例如：人员数据生成项目" />
          </Form.Item>
          <Form.Item name="description" label="项目描述">
            <Input.TextArea rows={3} placeholder="可选：输入项目描述" />
          </Form.Item>
        </Form>
      </Modal>
    </PageLayout>
  );
};

const getErrorMessage = (error: unknown, fallbackMessage: string): string => {
  return error instanceof Error ? error.message : fallbackMessage;
};
