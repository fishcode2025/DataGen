import { useEffect, useState } from 'react';
import { Tabs, Button, Breadcrumb, Result, Spin, message, Modal, Form, Input } from 'antd';
import {
  FileExcelOutlined,
  DatabaseOutlined,
  DeploymentUnitOutlined,
  LaptopOutlined,
  ImportOutlined,
  SettingOutlined,
  FolderOpenOutlined,
} from '@ant-design/icons';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ExcelSourceList } from '@/features/sources/pages/ExcelSourceList';
import { ExcelSourceDetail } from '@/features/sources/pages/ExcelSourceDetail';
import { MasterTableList } from '@/features/masters/pages/MasterTableList';
import { MasterTableDetail } from '@/features/masters/pages/MasterTableDetail';
import { DetailTableList } from '@/features/details/pages/DetailTableList';
import { DetailTableDetail } from '@/features/details/pages/DetailTableDetail';
import { AssemblyPlanList } from '@/features/assembly/pages/AssemblyPlanList';
import { AssemblyPlanDetail } from '@/features/assembly/pages/AssemblyPlanDetail';
import { PageHeader } from '@/components/page/PageHeader';
import { PageLayout } from '@/components/page/PageLayout';
import type { Project } from '@/types/models';

export const WorkbenchPage = () => {
  const { projectId } = useParams<{ projectId: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState((location.state as { tab?: string } | null)?.tab ?? 'sources');
  const [selectedSource, setSelectedSource] = useState<string | null>(null);
  const [selectedMaster, setSelectedMaster] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<string | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<string | null>(null);
  const [sourceDetailRefreshKey, setSourceDetailRefreshKey] = useState(0);
  const [project, setProject] = useState<Project | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [importRequestKey, setImportRequestKey] = useState(0);
  const [editForm] = Form.useForm();

  useEffect(() => {
    if (!projectId) {
      setLoadError('缺少项目标识。');
      setIsLoading(false);
      return;
    }

    let isDisposed = false;

    const loadProject = async () => {
      setIsLoading(true);
      setLoadError(null);

      try {
        const nextProject = await window.desktopApi.getProject(projectId);
        if (!isDisposed) {
          setProject(nextProject);
        }
      } catch (error) {
        const nextError = getErrorMessage(error, '项目加载失败');
        if (!isDisposed) {
          setLoadError(nextError);
          setProject(null);
          message.error(nextError);
        }
      } finally {
        if (!isDisposed) {
          setIsLoading(false);
        }
      }
    };

    void loadProject();

    return () => {
      isDisposed = true;
    };
  }, [projectId]);

  const handleBackToList = () => {
    setSelectedSource(null);
    setSelectedMaster(null);
    setSelectedDetail(null);
    setSelectedPlan(null);
  };

  const handleOpenEditModal = () => {
    if (project) {
      editForm.setFieldsValue({
        name: project.name,
        description: project.description,
      });
    }
    setIsEditModalOpen(true);
  };

  const handleOpenImportModal = () => {
    setSelectedSource(null);
    setActiveTab('sources');
    setImportRequestKey((current) => current + 1);
  };

  const handleEditProject = async (values: { name: string; description?: string }) => {
    if (!projectId) return;

    setIsSubmitting(true);

    try {
      const updatedProject = await window.desktopApi.updateProject(projectId, values);
      setProject(updatedProject);
      message.success('项目更新成功');
      setIsEditModalOpen(false);
    } catch (error) {
      message.error(getErrorMessage(error, '项目更新失败'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeriveMaster = async (sourceId: string, sheetId: string) => {
    if (!projectId) {
      return;
    }

    try {
      const result = await window.desktopApi.deriveMasterTable({
        projectId,
        sourceId,
        sheetId,
      });

      setSourceDetailRefreshKey((current) => current + 1);
      setSelectedMaster(result.table.id);
      setActiveTab('masters');
      message.success(result.isExisting ? '已定位到现有主表' : '已创建主表草稿');
    } catch (error) {
      message.error(getErrorMessage(error, '派生主表失败'));
    }
  };

  const handleDeriveDetail = async (sourceId: string, sheetId: string) => {
    if (!projectId) {
      return;
    }

    try {
      const result = await window.desktopApi.deriveDetailTable({
        projectId,
        sourceId,
        sheetId,
      });

      setSourceDetailRefreshKey((current) => current + 1);
      setSelectedDetail(result.table.id);
      setActiveTab('details');
      message.success(result.isExisting ? '已定位到现有明细表' : '已创建明细表草稿');
    } catch (error) {
      message.error(getErrorMessage(error, '派生明细表失败'));
    }
  };

  const tabItems = [
    {
      key: 'sources',
      label: (
        <span>
          <FileExcelOutlined />
          Excel 来源
        </span>
      ),
      children: selectedSource ? (
        <ExcelSourceDetail
          projectId={project?.id ?? ''}
          sourceId={selectedSource}
          refreshKey={sourceDetailRefreshKey}
          onBack={handleBackToList}
          onDeriveMaster={handleDeriveMaster}
          onDeriveDetail={handleDeriveDetail}
        />
      ) : (
        <ExcelSourceList
          projectId={project?.id ?? ''}
          onSelect={setSelectedSource}
          importRequestKey={importRequestKey}
        />
      ),
    },
    {
      key: 'masters',
      label: (
        <span>
          <DatabaseOutlined />
          主表
        </span>
      ),
      children: selectedMaster ? (
        <MasterTableDetail
          projectId={project?.id ?? ''}
          tableId={selectedMaster}
          onBack={handleBackToList}
        />
      ) : (
        <MasterTableList projectId={project?.id ?? ''} onSelect={setSelectedMaster} />
      ),
    },
    {
      key: 'details',
      label: (
        <span>
          <DeploymentUnitOutlined />
          明细表
        </span>
      ),
      children: selectedDetail ? (
        <DetailTableDetail
          projectId={project?.id ?? ''}
          tableId={selectedDetail}
          onBack={handleBackToList}
          onPreview={() => console.log('预览')}
        />
      ) : (
        <DetailTableList projectId={project?.id ?? ''} onSelect={setSelectedDetail} />
      ),
    },
    {
      key: 'plans',
      label: (
        <span>
          <LaptopOutlined />
          装配计划
        </span>
      ),
      children: selectedPlan ? (
        <AssemblyPlanDetail
          projectId={project?.id ?? ''}
          planId={selectedPlan}
          onBack={handleBackToList}
          onPreview={() => console.log('生成预览')}
          onExport={() => console.log('正式导出')}
        />
      ) : (
        <AssemblyPlanList projectId={project?.id ?? ''} onSelect={setSelectedPlan} />
      ),
    },
  ];

  if (isLoading) {
    return (
      <div className="workbench-page">
        <div className="coming-soon" style={{ placeItems: 'center' }}>
          <Spin size="large" />
        </div>
      </div>
    );
  }

  if (!project || loadError) {
    return (
      <div className="workbench-page">
        <Result
          status="404"
          title="项目不存在"
          subTitle={loadError ?? '未找到对应项目，请返回项目列表重新选择。'}
          extra={
            <Button type="primary" onClick={() => navigate('/projects')}>
              返回项目列表
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <PageLayout className="workbench-page" width="full">
      <PageHeader
        className="workbench-header"
        breadcrumb={
          <Breadcrumb
            items={[
              { title: <a onClick={() => navigate('/')}>首页</a> },
              { title: <a onClick={() => navigate('/projects')}><FolderOpenOutlined /> 项目</a> },
              { title: project.name },
            ]}
          />
        }
        title={project.name}
        subtitle={project.description || '暂无项目描述'}
        extra={
          <>
            <Button icon={<ImportOutlined />} onClick={handleOpenImportModal}>
              导入 Excel
            </Button>
            <Button icon={<SettingOutlined />} onClick={handleOpenEditModal}>
              项目设置
            </Button>
          </>
        }
      />

      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={tabItems}
        type="card"
        className="workbench-tabs"
      />

      <Modal
        title="项目设置"
        open={isEditModalOpen}
        onCancel={() => setIsEditModalOpen(false)}
        onOk={() => editForm.submit()}
        okText="保存"
        cancelText="取消"
        width={480}
        confirmLoading={isSubmitting}
      >
        <Form form={editForm} layout="vertical" onFinish={handleEditProject}>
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
