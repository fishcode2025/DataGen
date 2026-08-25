import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Descriptions,
  Form,
  Input,
  Modal,
  Pagination,
  Popconfirm,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
  type TableColumnsType,
  message,
} from 'antd';
import {
  PlusOutlined,
  SearchOutlined,
  FolderOpenOutlined,
  CopyOutlined,
  SnippetsOutlined,
  DeleteOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { ContentSection } from '@/components/page/ContentSection';
import { PageHeader } from '@/components/page/PageHeader';
import { PageLayout } from '@/components/page/PageLayout';
import { getErrorMessage } from '@/utils/error';
import type {
  AssemblyPlan,
  DetailTable,
  ExcelSource,
  MasterTable,
  Project,
} from '@/types/models';

export const ProjectsPage = () => {
  const navigate = useNavigate();
  const [searchText, setSearchText] = useState('');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingProjectId, setDeletingProjectId] = useState<string | null>(null);
  const [clipboardProject, setClipboardProject] = useState<Project | null>(null);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [detailProject, setDetailProject] = useState<Project | null>(null);
  const [detailExcelSources, setDetailExcelSources] = useState<ExcelSource[]>([]);
  const [detailMasterTables, setDetailMasterTables] = useState<MasterTable[]>([]);
  const [detailDetailTables, setDetailDetailTables] = useState<DetailTable[]>([]);
  const [detailAssemblyPlans, setDetailAssemblyPlans] = useState<AssemblyPlan[]>([]);
  const [isDetailLoading, setIsDetailLoading] = useState(false);
  const [createForm] = Form.useForm();
  const [editForm] = Form.useForm();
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

  const handleOpenProject = (_projectId: string) => {
    navigate(`/workbench/${_projectId}`);
  };

  const handleShowDetail = useCallback(async (project: Project) => {
    setDetailProject(project);
    setIsDetailModalOpen(true);
    setIsDetailLoading(true);

    try {
      const [sources, masters, details, plans] = await Promise.all([
        window.desktopApi.listExcelSources(project.id),
        window.desktopApi.listMasterTables(project.id),
        window.desktopApi.listDetailTables(project.id),
        window.desktopApi.listAssemblyPlans(project.id),
      ]);
      setDetailExcelSources(sources);
      setDetailMasterTables(masters);
      setDetailDetailTables(details);
      setDetailAssemblyPlans(plans);
    } catch (error) {
      message.error(getErrorMessage(error, '加载项目详情失败'));
    } finally {
      setIsDetailLoading(false);
    }
  }, []);

  const handleCloseDetail = () => {
    setIsDetailModalOpen(false);
    setDetailProject(null);
  };

  const handleRename = (project: Project) => {
    setEditingProject(project);
    editForm.setFieldsValue({ name: project.name, description: project.description });
  };

  const handleEditSubmit = async (values: { name: string; description?: string }) => {
    if (!editingProject) return;

    setIsSubmitting(true);
    try {
      const updated = await window.desktopApi.updateProject(editingProject.id, values);
      setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      message.success('项目重命名成功');
      setEditingProject(null);
      editForm.resetFields();
    } catch (error) {
      message.error(getErrorMessage(error, '项目重命名失败'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopy = (project: Project) => {
    if (clipboardProject?.id === project.id) {
      setClipboardProject(null);
      message.info(`已取消复制: ${project.name}`);
      return;
    }
    setClipboardProject(project);
    message.success(`已复制: ${project.name}`);
  };

  const handlePaste = async () => {
    if (!clipboardProject) return;

    setIsSubmitting(true);
    const newName = `${clipboardProject.name} - 副本`;

    try {
      const created = await window.desktopApi.createProject({
        name: newName,
        description: clipboardProject.description,
      });
      setProjects((prev) => [created, ...prev]);
      setCurrentPage(1);
      message.success(`已粘贴项目: ${created.name}`);
      setClipboardProject(null);
    } catch (error) {
      message.error(getErrorMessage(error, '粘贴项目失败'));
    } finally {
      setIsSubmitting(false);
    }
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

  const columns: TableColumnsType<Project> = [
    {
      title: '项目名称',
      dataIndex: 'name',
      key: 'name',
      width: 200,
      ellipsis: true,
      render: (text: string, record: Project) => (
        <div className="project-name-cell">
          <FolderOpenOutlined style={{ color: '#7170ff' }} />
          <Typography.Text
            ellipsis
            className="project-name-text project-name-clickable"
            onClick={() => handleRename(record)}
          >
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
            onClick={() => handleShowDetail(record)}
          >
            详情
          </Button>
          <Button
            type="link"
            size="small"
            onClick={() => handleOpenProject(record.id)}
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
          <Space>
            {clipboardProject && (
              <Button
                type="primary"
                icon={<SnippetsOutlined />}
                onClick={handlePaste}
                loading={isSubmitting}
              >
                粘贴项目 ({clipboardProject.name})
              </Button>
            )}
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => setIsCreateModalOpen(true)}
            >
              创建项目
            </Button>
          </Space>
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
            rowClassName={(record) => clipboardProject?.id === record.id ? 'project-row-copied' : ''}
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

      <Modal
        title="重命名项目"
        open={!!editingProject}
        onCancel={() => { setEditingProject(null); editForm.resetFields(); }}
        onOk={() => editForm.submit()}
        okText="保存"
        cancelText="取消"
        width={480}
        confirmLoading={isSubmitting}
      >
        <Form form={editForm} layout="vertical" onFinish={handleEditSubmit}>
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

      <Modal
        title={`项目详情 - ${detailProject?.name ?? ''}`}
        open={isDetailModalOpen}
        onCancel={handleCloseDetail}
        footer={<Button onClick={handleCloseDetail}>关闭</Button>}
        width={640}
      >
        <Spin spinning={isDetailLoading}>
          <Descriptions column={1} bordered size="small" style={{ marginTop: 16 }}>
            <Descriptions.Item label="Excel 来源">
              {detailExcelSources.length > 0
                ? detailExcelSources.map((s) => <Tag key={s.id}>{s.fileName}</Tag>)
                : <Typography.Text type="secondary">无</Typography.Text>}
            </Descriptions.Item>
            <Descriptions.Item label="主表">
              {detailMasterTables.length > 0
                ? detailMasterTables.map((t) => <Tag key={t.id}>{t.name}</Tag>)
                : <Typography.Text type="secondary">无</Typography.Text>}
            </Descriptions.Item>
            <Descriptions.Item label="明细表">
              {detailDetailTables.length > 0
                ? detailDetailTables.map((t) => <Tag key={t.id}>{t.name}</Tag>)
                : <Typography.Text type="secondary">无</Typography.Text>}
            </Descriptions.Item>
            <Descriptions.Item label="装配计划">
              {detailAssemblyPlans.length > 0
                ? detailAssemblyPlans.map((p) => <Tag key={p.id}>{p.name}</Tag>)
                : <Typography.Text type="secondary">无</Typography.Text>}
            </Descriptions.Item>
          </Descriptions>
        </Spin>
      </Modal>
    </PageLayout>
  );
};


