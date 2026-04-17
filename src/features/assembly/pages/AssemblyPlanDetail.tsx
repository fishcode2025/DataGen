import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Empty,
  Input,
  InputNumber,
  message,
  Select,
  Space,
  Tag,
  Typography,
  Modal,
  Steps,
  Divider,
  Badge,
  Spin,
  Collapse,
  Switch,
} from 'antd';
import {
  ArrowLeftOutlined,
  CheckOutlined,
  LaptopOutlined,
  DownloadOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  DeploymentUnitOutlined,
  EyeOutlined,
  CheckCircleOutlined,
  PlusOutlined,
  DownOutlined,
} from '@ant-design/icons';
import { ContentSection } from '@/components/page/ContentSection';
import type { AssemblyPlan, DetailTable, MasterTable, PlanSheet, SharedGroup, SlotSamplingConfig } from '@/types/models';

const { Panel } = Collapse;

interface AssemblyPlanDetailProps {
  projectId: string;
  planId: string;
  onBack: () => void;
  onPreview: () => void;
  onExport: () => void;
}

export const AssemblyPlanDetail = ({ projectId, planId, onBack, onPreview, onExport }: AssemblyPlanDetailProps) => {
  const [isPreviewModalOpen, setIsPreviewModalOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportStep, setExportStep] = useState(0);
  const [plan, setPlan] = useState<AssemblyPlan | null>(null);
  const [draftPlan, setDraftPlan] = useState<AssemblyPlan | null>(null);
  const [masterTables, setMasterTables] = useState<MasterTable[]>([]);
  const [detailTables, setDetailTables] = useState<DetailTable[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [previewPath, setPreviewPath] = useState('');
  const [previewOpened, setPreviewOpened] = useState<boolean | null>(null);
  const [previewSheetCount, setPreviewSheetCount] = useState(0);
  const [previewRecordCount, setPreviewRecordCount] = useState(0);
  const [exportFileName, setExportFileName] = useState('');
  const [exportDirectory, setExportDirectory] = useState('/Users/demo/Exports');
  const [exportPath, setExportPath] = useState('');
  const [exportSheetCount, setExportSheetCount] = useState(0);
  const [exportRecordCount, setExportRecordCount] = useState(0);

  useEffect(() => {
    let isDisposed = false;

    const loadPlan = async () => {
      setIsLoading(true);
      setLoadError(null);

      try {
        const [nextPlan, nextMasterTables, nextDetailTables] = await Promise.all([
          window.desktopApi.getAssemblyPlan(projectId, planId),
          window.desktopApi.listMasterTables(projectId),
          window.desktopApi.listDetailTables(projectId),
        ]);

        if (!isDisposed) {
          const normalizedPlan = normalizeAssemblyPlanForEditor(nextPlan);
          setPlan(normalizedPlan);
          setDraftPlan(normalizedPlan);
          setMasterTables(nextMasterTables);
          setDetailTables(nextDetailTables);
        }
      } catch (error) {
        if (!isDisposed) {
          setPlan(null);
          setDraftPlan(null);
          setMasterTables([]);
          setDetailTables([]);
          const nextError = getErrorMessage(error, '装配计划加载失败');
          setLoadError(nextError);
        }
      } finally {
        if (!isDisposed) {
          setIsLoading(false);
        }
      }
    };

    void loadPlan();

    return () => {
      isDisposed = true;
    };
  }, [projectId, planId]);

  if (isLoading) {
    return (
      <ContentSection>
        <div style={{ display: 'grid', placeItems: 'center', minHeight: 160 }}>
          <Spin size="large" />
        </div>
      </ContentSection>
    );
  }

  if (!plan || !draftPlan) {
    return (
      <ContentSection>
        <Empty description={loadError ?? '未找到装配计划'} />
      </ContentSection>
    );
  }

  const readyMasterTables = masterTables.filter((table) => table.status === 'ready');
  const readyDetailTables = detailTables.filter((table) => table.status === 'ready');
  const hasUnsavedChanges = serializeAssemblyPlan(plan) !== serializeAssemblyPlan(draftPlan);
  const validationIssues = validateAssemblyPlanDraft(draftPlan, masterTables, detailTables);
  const totalPreviewRows = draftPlan.sheets.reduce((accumulator, sheet) => {
    return accumulator + (sheet.generationCount ?? 20);
  }, 0);

  const handleSave = () => {
    void persistDraft(draftPlan, '装配计划配置已保存');
  };

  const handlePreview = async () => {
    if (validationIssues.length > 0) {
      message.error(validationIssues[0]);
      return;
    }

    let currentPlan = draftPlan;
    if (hasUnsavedChanges) {
      const savedPlan = await persistDraft(draftPlan, '装配计划配置已保存');
      if (!savedPlan) {
        return;
      }
      currentPlan = savedPlan;
    }

    const previewedAt = new Date().toISOString();
    const previewedPlan = await persistDraft(
      {
        ...currentPlan,
        lastPreviewAt: previewedAt,
      },
      '已记录最近预览时间',
    );

    if (!previewedPlan) {
      return;
    }

    try {
      const previewResult = await window.desktopApi.generateAssemblyPlanPreview({
        projectId,
        planId: previewedPlan.id,
      });

      setPreviewPath(previewResult.filePath);
      setPreviewOpened(previewResult.opened);
      setPreviewSheetCount(previewResult.sheetCount);
      setPreviewRecordCount(previewResult.recordCount);
      setIsPreviewModalOpen(true);
      onPreview();
    } catch (error) {
      message.error(getErrorMessage(error, '装配计划预览文件生成失败'));
    }
  };

  const handleExport = () => {
    setExportFileName(`${draftPlan.name || '装配计划'}_${new Date().toISOString().split('T')[0]}.xlsx`);
    setExportDirectory('');
    setExportPath('');
    setExportSheetCount(0);
    setExportRecordCount(0);
    setIsExportModalOpen(true);
    setExportStep(0);
  };

  const handleExecuteExport = async () => {
    if (validationIssues.length > 0) {
      message.error(validationIssues[0]);
      return;
    }

    let currentPlan = draftPlan;
    if (hasUnsavedChanges) {
      const savedPlan = await persistDraft(draftPlan, '装配计划配置已保存');
      if (!savedPlan) {
        return;
      }
      currentPlan = savedPlan;
    }

    setExportStep(1);

    const exportedAt = new Date().toISOString();
    const exportedPlan = await persistDraft(
      {
        ...currentPlan,
        lastExportAt: exportedAt,
      },
      '已记录最近导出时间',
    );

    if (!exportedPlan) {
      setExportStep(0);
      return;
    }

    try {
      const exportResult = await window.desktopApi.exportAssemblyPlanFile({
        projectId,
        planId: exportedPlan.id,
        exportDirectory,
        fileName: exportFileName,
      });

      setExportPath(exportResult.filePath);
      setExportSheetCount(exportResult.sheetCount);
      setExportRecordCount(exportResult.recordCount);
      setExportStep(2);
      onExport();
    } catch (error) {
      setExportStep(0);
      message.error(getErrorMessage(error, '装配计划正式导出失败'));
    }
  };

  function moveSheet(sheetId: string, direction: 'up' | 'down') {
    setDraftPlan((currentPlan) => {
      if (!currentPlan) {
        return currentPlan;
      }

      const index = currentPlan.sheets.findIndex((sheet) => sheet.id === sheetId);
      if (index < 0) {
        return currentPlan;
      }

      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= currentPlan.sheets.length) {
        return currentPlan;
      }

      const nextSheets = [...currentPlan.sheets];
      const [movedSheet] = nextSheets.splice(index, 1);
      nextSheets.splice(targetIndex, 0, movedSheet);

      return {
        ...currentPlan,
        sheets: reorderPlanSheets(nextSheets),
      };
    });
  }

  function addSheet(tableType: PlanSheet['tableType']) {
    const sourceTable = (tableType === 'master' ? readyMasterTables : readyDetailTables)[0];

    if (!sourceTable) {
      message.warning(tableType === 'master' ? '当前没有可加入的就绪主表。' : '当前没有可加入的就绪明细表。');
      return;
    }

    setDraftPlan((currentPlan) => {
      if (!currentPlan) {
        return currentPlan;
      }

      return {
        ...currentPlan,
        sheets: reorderPlanSheets([...currentPlan.sheets, createPlanSheet(sourceTable, tableType, currentPlan.sheets.length + 1)]),
      };
    });
  }

  function updateSheet(sheetId: string, patch: Partial<PlanSheet>) {
    setDraftPlan((currentPlan) => {
      if (!currentPlan) {
        return currentPlan;
      }

      return {
        ...currentPlan,
        sheets: currentPlan.sheets.map((sheet) => (sheet.id === sheetId ? { ...sheet, ...patch } : sheet)),
      };
    });
  }

  function updateSheetTable(sheetId: string, tableId: string) {
    setDraftPlan((currentPlan) => {
      if (!currentPlan) {
        return currentPlan;
      }

      return {
        ...currentPlan,
        sheets: currentPlan.sheets.map((sheet) => {
          if (sheet.id !== sheetId) {
            return sheet;
          }

          const nextTable = (sheet.tableType === 'master' ? readyMasterTables : readyDetailTables).find((table) => table.id === tableId);
          if (!nextTable) {
            return sheet;
          }

          // 如果是明细表，根据表的槽位配置生成默认的槽位取样配置
          const slotSampling = sheet.tableType === 'detail' && 'references' in nextTable
            ? buildDefaultSlotSampling(nextTable)
            : undefined;

          return {
            ...sheet,
            tableId: nextTable.id,
            tableName: nextTable.name,
            sheetName: sheet.sheetName.trim() ? sheet.sheetName : nextTable.name,
            slotSampling,
          };
        }),
      };
    });
  }

  function updateSlotSampling(sheetId: string, slotKey: string, patch: Partial<Omit<SlotSamplingConfig, 'slot' | 'slotLabel'>>) {
    setDraftPlan((currentPlan) => {
      if (!currentPlan) {
        return currentPlan;
      }

      return {
        ...currentPlan,
        sheets: currentPlan.sheets.map((sheet) => {
          if (sheet.id !== sheetId || !sheet.slotSampling) {
            return sheet;
          }

          return {
            ...sheet,
            slotSampling: sheet.slotSampling.map((slotConfig) => {
              if (slotConfig.slot !== slotKey) {
                return slotConfig;
              }

              const updated = { ...slotConfig, ...patch };

              // 如果 sampleCount 不是 1，清除 sharedGroup
              if (updated.sampleCount !== 1) {
                updated.sharedGroup = undefined;
              }

              return updated;
            }),
          };
        }),
      };
    });
  }

  function removeSheet(sheetId: string) {
    setDraftPlan((currentPlan) => {
      if (!currentPlan) {
        return currentPlan;
      }

      const nextSheets = currentPlan.sheets.filter((sheet) => sheet.id !== sheetId);

      return {
        ...currentPlan,
        sheets: reorderPlanSheets(nextSheets),
        sharedGroups: currentPlan.sharedGroups
          .map((group) => ({
            ...group,
            sheetIds: group.sheetIds.filter((currentSheetId) => currentSheetId !== sheetId),
          }))
          .filter((group) => group.sheetIds.length > 0),
      };
    });
  }

  function addSharedGroup() {
    setDraftPlan((currentPlan) => {
      if (!currentPlan) {
        return currentPlan;
      }

      const defaultSheetIds = currentPlan.sheets.slice(0, 1).map((sheet) => sheet.id);

      return {
        ...currentPlan,
        sharedGroups: [
          ...currentPlan.sharedGroups,
          {
            id: `group-${Date.now()}`,
            name: `shared_group_${currentPlan.sharedGroups.length + 1}`,
            description: '',
            sheetIds: defaultSheetIds,
          },
        ],
      };
    });
  }

  function updateSharedGroup(groupId: string, patch: Partial<SharedGroup>) {
    setDraftPlan((currentPlan) => {
      if (!currentPlan) {
        return currentPlan;
      }

      return {
        ...currentPlan,
        sharedGroups: currentPlan.sharedGroups.map((group) => (group.id === groupId ? { ...group, ...patch } : group)),
      };
    });
  }

  function removeSharedGroup(groupId: string) {
    setDraftPlan((currentPlan) => {
      if (!currentPlan) {
        return currentPlan;
      }

      return {
        ...currentPlan,
        sharedGroups: currentPlan.sharedGroups.filter((group) => group.id !== groupId),
      };
    });
  }

  async function persistDraft(nextDraft: AssemblyPlan, successMessage?: string): Promise<AssemblyPlan | null> {
    setIsSaving(true);

    try {
      const updateAssemblyPlan = getUpdateAssemblyPlan(window.desktopApi);
      if (!updateAssemblyPlan) {
        throw new Error('当前桌面桥接未包含 updateAssemblyPlan，请重启应用后重试保存。');
      }

      const normalizedDraft = normalizeAssemblyPlanForEditor(nextDraft);
      const savedPlan = normalizeAssemblyPlanForEditor(await updateAssemblyPlan({
        projectId,
        planId: normalizedDraft.id,
        name: normalizedDraft.name,
        description: normalizedDraft.description,
        status: normalizedDraft.status,
        sheets: normalizedDraft.sheets,
        sharedGroups: normalizedDraft.sharedGroups,
        lastPreviewAt: normalizedDraft.lastPreviewAt,
        lastExportAt: normalizedDraft.lastExportAt,
      }));

      setPlan(savedPlan);
      setDraftPlan(savedPlan);

      if (successMessage) {
        message.success(successMessage);
      }

      return savedPlan;
    } catch (error) {
      message.error(getErrorMessage(error, '装配计划保存失败'));
      return null;
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <ContentSection
        title={
          <>
            <LaptopOutlined style={{ marginRight: 8, color: '#7170ff' }} />
            {draftPlan.name}
          </>
        }
        description="装配计划定义 sheet 顺序、展开方式和共享策略，是最终预览与导出的执行入口。"
        extra={
          <Space>
            {hasUnsavedChanges && (
              <>
                <Button icon={<CheckOutlined />} loading={isSaving} type="primary" onClick={handleSave}>
                  保存修改
                </Button>
                <Button disabled={isSaving} onClick={() => setDraftPlan(plan)}>
                  撤销未保存修改
                </Button>
              </>
            )}
            {draftPlan.status === 'draft' && (
              <Button
                type="primary"
                icon={<CheckCircleOutlined />}
                disabled={validationIssues.length > 0}
                onClick={() => {
                  if (validationIssues.length > 0) {
                    message.error(validationIssues[0]);
                    return;
                  }

                  void persistDraft({
                    ...draftPlan,
                    status: 'ready',
                  }, '装配计划已转为正式状态');
                }}
              >
                转为正式计划
              </Button>
            )}
            <Button icon={<EyeOutlined />} onClick={handlePreview}>
              生成预览文件
            </Button>
            <Button
              type="primary"
              icon={<DownloadOutlined />}
              onClick={handleExport}
              disabled={draftPlan.status !== 'ready' || validationIssues.length > 0}
            >
              正式导出
            </Button>
          </Space>
        }
      >
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Button icon={<ArrowLeftOutlined />} onClick={onBack}>
            返回列表
          </Button>

          {validationIssues.length > 0 && (
            <Alert
              type="warning"
              showIcon
              message="当前装配计划还有待处理项"
              description={(
                <Space direction="vertical" size={4} style={{ width: '100%' }}>
                  {validationIssues.map((issue) => (
                    <Typography.Text key={issue} type="warning">
                      {issue}
                    </Typography.Text>
                  ))}
                </Space>
              )}
            />
          )}

          {draftPlan.status !== 'ready' && (
            <Tag color="warning">草稿状态的装配计划需要先选择就绪状态的数据表</Tag>
          )}

          <Input
            value={draftPlan.name}
            placeholder="请输入装配计划名称"
            onChange={(event) => setDraftPlan((currentPlan) => (currentPlan ? { ...currentPlan, name: event.target.value } : currentPlan))}
          />

          <Input.TextArea
            rows={3}
            value={draftPlan.description}
            placeholder="请输入装配计划描述"
            onChange={(event) => setDraftPlan((currentPlan) => (currentPlan ? { ...currentPlan, description: event.target.value } : currentPlan))}
          />

          <Descriptions bordered column={2} size="small">
            <Descriptions.Item label="描述">{draftPlan.description || '-'}</Descriptions.Item>
            <Descriptions.Item label="状态">
              <Tag color={draftPlan.status === 'ready' ? 'success' : 'warning'}>
                {draftPlan.status === 'ready' ? '就绪' : '草稿'}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label="数据表数量">{draftPlan.sheets.length} 个</Descriptions.Item>
            <Descriptions.Item label="共享组数">{draftPlan.sharedGroups.length} 个</Descriptions.Item>
            <Descriptions.Item label="最近预览">
              {draftPlan.lastPreviewAt ? new Date(draftPlan.lastPreviewAt).toLocaleString('zh-CN') : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="最近导出">
              {draftPlan.lastExportAt ? new Date(draftPlan.lastExportAt).toLocaleString('zh-CN') : '-'}
            </Descriptions.Item>
          </Descriptions>
        </Space>
      </ContentSection>

      <ContentSection
        title="Sheet 配置"
        description="控制导出文件中的 sheet 顺序、命名、展开模式和槽位采样规则。"
        extra={
          <Space>
            <Button icon={<PlusOutlined />} onClick={() => addSheet('master')} disabled={readyMasterTables.length === 0}>
              添加主表
            </Button>
            <Button icon={<PlusOutlined />} onClick={() => addSheet('detail')} disabled={readyDetailTables.length === 0}>
              添加明细表
            </Button>
          </Space>
        }
      >
        {readyMasterTables.length === 0 && readyDetailTables.length === 0 && (
          <Alert
            type="warning"
            showIcon
            message="当前项目没有可加入装配计划的就绪数据表"
            description="请先在主表或明细表页把至少一张表转为 ready，再回到这里配置装配计划。"
            style={{ marginBottom: 16 }}
          />
        )}

        {draftPlan.sheets.length === 0 ? (
          <Empty description="尚未添加任何 sheet" />
        ) : (
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            {draftPlan.sheets.map((sheet, index) => (
              <SheetConfigCard
                key={sheet.id}
                sheet={sheet}
                index={index}
                totalSheets={draftPlan.sheets.length}
                detailTables={readyDetailTables}
                masterTables={readyMasterTables}
                sharedGroups={draftPlan.sharedGroups}
                onUpdateSheet={updateSheet}
                onUpdateSheetTable={updateSheetTable}
                onUpdateSlotSampling={updateSlotSampling}
                onMoveSheet={moveSheet}
                onRemoveSheet={removeSheet}
              />
            ))}
          </Space>
        )}
      </ContentSection>

      <ContentSection
        title="共享组配置"
        description="共享组用于保证多个 sheet 在生成时消费同一批样本或同一组关联结果。（只有 sampleCount=1 的槽位才能加入共享组）"
        extra={
          <Button icon={<PlusOutlined />} onClick={addSharedGroup} disabled={draftPlan.sheets.length === 0}>
            新增共享组
          </Button>
        }
      >
        {draftPlan.sharedGroups.length > 0 ? (
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            {draftPlan.sharedGroups.map((group) => (
              <Card
                key={group.id}
                size="small"
                title={group.name || '未命名共享组'}
                extra={
                  <Button danger size="small" icon={<DeleteOutlined />} onClick={() => removeSharedGroup(group.id)}>
                    删除
                  </Button>
                }
              >
                <Space direction="vertical" size={12} style={{ width: '100%' }}>
                  <Input
                    value={group.name}
                    placeholder="共享组名称"
                    onChange={(event) => updateSharedGroup(group.id, { name: event.target.value })}
                  />
                  <Input
                    value={group.description}
                    placeholder="共享组描述"
                    onChange={(event) => updateSharedGroup(group.id, { description: event.target.value })}
                  />
                  <Select
                    mode="multiple"
                    placeholder="选择共享的 sheet"
                    value={group.sheetIds}
                    options={draftPlan.sheets.map((sheet) => ({
                      label: `${sheet.sheetName || sheet.tableName}（${sheet.tableName}）`,
                      value: sheet.id,
                    }))}
                    onChange={(sheetIds) => updateSharedGroup(group.id, { sheetIds })}
                  />
                </Space>
              </Card>
            ))}
          </Space>
        ) : (
          <Empty description="尚未配置共享组" />
        )}
      </ContentSection>

      {/* Preview Modal */}
      <Modal
        title="生成预览文件"
        open={isPreviewModalOpen}
        onCancel={() => setIsPreviewModalOpen(false)}
        footer={[
          <Button key="close" onClick={() => setIsPreviewModalOpen(false)}>
            关闭
          </Button>,
          <Button
            key="open"
            type="primary"
            disabled={!previewPath}
            onClick={() => {
              if (!previewPath) {
                return;
              }

              void window.desktopApi.openPath(previewPath).catch((error: unknown) => {
                message.error(getErrorMessage(error, '打开预览文件失败'));
              });
            }}
          >
            打开预览文件
          </Button>,
        ]}
      >
        <Typography.Paragraph type="secondary">
          已根据当前装配计划生成真实预览文件：
        </Typography.Paragraph>
        <Typography.Paragraph>
          <code>{previewPath || '-'}</code>
        </Typography.Paragraph>
        <Typography.Paragraph type="secondary">
          包含 {previewSheetCount || draftPlan.sheets.length} 个 sheet，约 {previewRecordCount || totalPreviewRows} 条记录
        </Typography.Paragraph>
        <Typography.Paragraph type="secondary">
          {previewOpened === null
            ? '最近预览时间已写回本地数据库。'
            : previewOpened
              ? '系统已尝试自动打开预览文件。'
              : '预览文件已生成，但系统未能自动打开，请手动从上方路径打开。'}
        </Typography.Paragraph>
      </Modal>

      {/* Export Modal */}
      <Modal
        title="正式导出"
        open={isExportModalOpen}
        onCancel={() => setIsExportModalOpen(false)}
        footer={
          exportStep === 0
            ? [
                <Button key="cancel" onClick={() => setIsExportModalOpen(false)}>
                  取消
                </Button>,
                <Button key="export" type="primary" onClick={handleExecuteExport} disabled={!exportDirectory.trim()}>
                  开始导出
                </Button>,
              ]
            : exportStep === 2
              ? [
                  <Button key="close" onClick={() => setIsExportModalOpen(false)}>
                    关闭
                  </Button>,
                  <Button
                    key="open-file"
                    type="primary"
                    disabled={!exportPath}
                    onClick={() => {
                      if (!exportPath) {
                        return;
                      }

                      void window.desktopApi.openPath(exportPath).catch((error: unknown) => {
                        message.error(getErrorMessage(error, '打开导出文件失败'));
                      });
                    }}
                  >
                    打开导出文件
                  </Button>,
                  <Button
                    key="open"
                    disabled={!exportDirectory}
                    onClick={() => {
                      if (!exportDirectory) {
                        return;
                      }

                      void window.desktopApi.openPath(exportDirectory).catch((error: unknown) => {
                        message.error(getErrorMessage(error, '打开导出目录失败'));
                      });
                    }}
                  >
                    打开导出目录
                  </Button>,
                ]
              : null
        }
      >
        <Steps
          current={exportStep}
          direction="vertical"
          size="small"
          items={[
            { title: '准备导出', description: '校验装配计划配置并保存最新状态' },
            { title: '记录导出', description: '写回最近导出时间与导出参数' },
            { title: '完成', description: '导出任务信息已准备完成' },
          ]}
        />
        {exportStep === 0 && (
          <>
            <Divider />
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
              <div>
                <Typography.Text type="secondary">导出文件名</Typography.Text>
                <Input value={exportFileName} onChange={(event) => setExportFileName(event.target.value)} />
              </div>
              <div>
                <Typography.Text type="secondary">导出目录</Typography.Text>
                <Space.Compact style={{ width: '100%' }}>
                  <Input value={exportDirectory} readOnly placeholder="请选择导出目录" />
                  <Button
                    onClick={() => {
                      void window.desktopApi.chooseDirectory(exportDirectory || undefined)
                        .then((selectedDirectory) => {
                          if (selectedDirectory) {
                            setExportDirectory(selectedDirectory);
                          }
                        })
                        .catch((error: unknown) => {
                          message.error(getErrorMessage(error, '选择导出目录失败'));
                        });
                    }}
                  >
                    选择目录
                  </Button>
                </Space.Compact>
              </div>
            </Space>
          </>
        )}
        {exportStep === 1 && (
          <div style={{ textAlign: 'center', padding: '20px 0' }}>
            <Typography.Paragraph>正在生成正式导出文件...</Typography.Paragraph>
          </div>
        )}
        {exportStep === 2 && (
          <div style={{ textAlign: 'center', padding: '20px 0' }}>
            <CheckCircleOutlined style={{ fontSize: 48, color: '#10b981' }} />
            <Typography.Paragraph style={{ marginTop: 16 }}>正式导出已完成！</Typography.Paragraph>
            <Typography.Paragraph type="secondary">
              {exportPath || `${exportDirectory}/${exportFileName}`}
            </Typography.Paragraph>
            <Typography.Paragraph type="secondary">
              包含 {exportSheetCount || draftPlan.sheets.length} 个 sheet，约 {exportRecordCount || totalPreviewRows} 条记录
            </Typography.Paragraph>
          </div>
        )}
      </Modal>
    </Space>
  );
};

// Sheet 配置卡片组件
interface SheetConfigCardProps {
  sheet: PlanSheet;
  index: number;
  totalSheets: number;
  detailTables: DetailTable[];
  masterTables: MasterTable[];
  sharedGroups: SharedGroup[];
  onUpdateSheet: (sheetId: string, patch: Partial<PlanSheet>) => void;
  onUpdateSheetTable: (sheetId: string, tableId: string) => void;
  onUpdateSlotSampling: (sheetId: string, slotKey: string, patch: Partial<Omit<SlotSamplingConfig, 'slot' | 'slotLabel'>>) => void;
  onMoveSheet: (sheetId: string, direction: 'up' | 'down') => void;
  onRemoveSheet: (sheetId: string) => void;
}

const SheetConfigCard = ({
  sheet,
  index,
  totalSheets,
  detailTables,
  masterTables,
  sharedGroups,
  onUpdateSheet,
  onUpdateSheetTable,
  onUpdateSlotSampling,
  onMoveSheet,
  onRemoveSheet,
}: SheetConfigCardProps) => {
  const availableTables = sheet.tableType === 'master' ? masterTables : detailTables;
  const selectedTable = availableTables.find((t) => t.id === sheet.tableId);
  
  // 获取明细表的槽位信息
  const detailTableSlots = sheet.tableType === 'detail' && 'references' in (selectedTable ?? {})
    ? (selectedTable as DetailTable).references.flatMap((ref) =>
        ref.slots.map((slot) => ({
          slotKey: slot.slotKey,
          slotLabel: slot.slotLabel,
        }))
      ) ?? []
    : [];

  return (
    <Card
      size="small"
      title={
        <Space>
          <Badge count={index + 1} style={{ backgroundColor: '#7170ff' }} />
          <Tag icon={sheet.tableType === 'master' ? <DatabaseOutlined /> : <DeploymentUnitOutlined />}>
            {sheet.tableType === 'master' ? '主表' : '明细表'}
          </Tag>
          <Typography.Text>{sheet.tableName || '未选择数据表'}</Typography.Text>
        </Space>
      }
      extra={
        <Space>
          <Button
            size="small"
            icon={<DownOutlined style={{ transform: 'rotate(90deg)' }} />}
            disabled={index === 0}
            onClick={() => onMoveSheet(sheet.id, 'up')}
          />
          <Button
            size="small"
            icon={<DownOutlined style={{ transform: 'rotate(-90deg)' }} />}
            disabled={index === totalSheets - 1}
            onClick={() => onMoveSheet(sheet.id, 'down')}
          />
          <Button danger size="small" icon={<DeleteOutlined />} onClick={() => onRemoveSheet(sheet.id)}>
            删除
          </Button>
        </Space>
      }
    >
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        {/* 基础信息 */}
        <Space wrap size={16}>
          <div>
            <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>数据表</Typography.Text>
            <Select
              value={sheet.tableId}
              style={{ width: 200 }}
              options={availableTables.map((table) => ({
                label: table.name,
                value: table.id,
              }))}
              onChange={(tableId) => onUpdateSheetTable(sheet.id, tableId)}
            />
          </div>
          <div>
            <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>Sheet 名称</Typography.Text>
            <Input
              value={sheet.sheetName}
              style={{ width: 180 }}
              placeholder="请输入 sheet 名称"
              onChange={(event) => onUpdateSheet(sheet.id, { sheetName: event.target.value })}
            />
          </div>
          <div>
            <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>展开模式</Typography.Text>
            <Select
              value={sheet.expandMode}
              style={{ width: 120 }}
              options={[
                { value: 'flat', label: '平铺' },
                { value: 'nested', label: '嵌套' },
                { value: 'grouped', label: '分组' },
              ]}
              onChange={(expandMode) => onUpdateSheet(sheet.id, { expandMode })}
            />
          </div>
        </Space>

        <Divider style={{ margin: '8px 0' }} />

        {/* 生成数量 */}
        <div>
          <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
            生成数量
            <Typography.Text type="secondary" style={{ fontSize: 12, marginLeft: 8 }}>
              （最终生成多少条明细数据）
            </Typography.Text>
          </Typography.Text>
          <InputNumber
            min={1}
            value={sheet.generationCount ?? 20}
            onChange={(value) => onUpdateSheet(sheet.id, { generationCount: value ?? 20 })}
          />
        </div>

        {/* 槽位取样配置（仅明细表） */}
        {sheet.tableType === 'detail' && sheet.slotSampling && sheet.slotSampling.length > 0 && (
          <div>
            <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 8 }}>
              槽位取样配置
              <Typography.Text type="secondary" style={{ fontSize: 12, marginLeft: 8 }}>
                （每个槽位从主表取几条数据作为映射范围）
              </Typography.Text>
            </Typography.Text>
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
              {sheet.slotSampling.map((slotConfig) => (
                <Card
                  key={slotConfig.slot}
                  size="small"
                  type="inner"
                  title={
                    <Space>
                      <Tag color="purple">{slotConfig.slot}</Tag>
                      <Typography.Text>{slotConfig.slotLabel || '未命名槽位'}</Typography.Text>
                    </Space>
                  }
                >
                  <Space wrap size={16}>
                    <div>
                      <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>取样数量</Typography.Text>
                      <InputNumber
                        min={1}
                        value={slotConfig.sampleCount}
                        onChange={(value) => onUpdateSlotSampling(sheet.id, slotConfig.slot, { sampleCount: value ?? 1 })}
                      />
                      <Typography.Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 4 }}>
                        {slotConfig.sampleCount === 1
                          ? '✓ 可加入共享组'
                          : `从 ${slotConfig.sampleCount} 条主记录中映射`}
                      </Typography.Text>
                    </div>
                    <div>
                      <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>分布方式</Typography.Text>
                      <Select
                        value={slotConfig.distribution}
                        style={{ width: 120 }}
                        options={[
                          { value: 'uniform', label: '均匀' },
                          { value: 'normal', label: '正态' },
                          { value: 'random', label: '随机' },
                        ]}
                        onChange={(distribution) => onUpdateSlotSampling(sheet.id, slotConfig.slot, { distribution })}
                      />
                    </div>
                    <div>
                      <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
                        共享组
                        <Typography.Text type="secondary" style={{ fontSize: 12, marginLeft: 4 }}>
                          （仅 sampleCount=1 可用）
                        </Typography.Text>
                      </Typography.Text>
                      <Select
                        value={slotConfig.sharedGroup}
                        style={{ width: 160 }}
                        placeholder="选择共享组"
                        disabled={slotConfig.sampleCount !== 1}
                        allowClear
                        options={sharedGroups.map((group) => ({
                          label: group.name,
                          value: group.name,
                        }))}
                        onChange={(value) => onUpdateSlotSampling(sheet.id, slotConfig.slot, { sharedGroup: value })}
                      />
                    </div>
                  </Space>
                </Card>
              ))}
            </Space>
          </div>
        )}

        {sheet.tableType === 'detail' && (!sheet.slotSampling || sheet.slotSampling.length === 0) && (
          <Alert
            type="info"
            message="该明细表尚未配置槽位"
            description="请先在明细表详情页配置主表引用和槽位映射"
            showIcon
          />
        )}
      </Space>
    </Card>
  );
};

// 辅助函数

/**
 * 根据明细表的引用配置生成默认的槽位取样配置
 * 第一个槽位默认取样 1 条，其他槽位默认取样 20 条
 */
const buildDefaultSlotSampling = (detailTable: DetailTable): SlotSamplingConfig[] => {
  const allSlots = detailTable.references.flatMap((ref) =>
    ref.slots.map((slot) => ({
      slot: slot.slotKey,
      slotLabel: slot.slotLabel,
    }))
  );

  return allSlots.map((slotInfo, index) => ({
    ...slotInfo,
    // 第一个槽位默认取样 1 条，其他槽位默认取样 20 条
    sampleCount: index === 0 ? 1 : 20,
    distribution: 'random' as const,
  }));
};

const normalizeAssemblyPlanForEditor = (plan: AssemblyPlan): AssemblyPlan => ({
  ...plan,
  name: plan.name.trim(),
  description: plan.description.trim(),
  sheets: reorderPlanSheets(plan.sheets.map((sheet) => ({
    ...sheet,
    id: sheet.id.trim(),
    tableId: sheet.tableId.trim(),
    tableName: sheet.tableName.trim(),
    sheetName: sheet.sheetName.trim(),
    // 主表默认生成 1 条，明细表默认生成 20 条
    generationCount: Number.isFinite(sheet.generationCount)
      ? Math.max(1, sheet.generationCount)
      : sheet.tableType === 'master' ? 1 : 20,
    // slotSampling 已经是数组格式
    slotSampling: sheet.slotSampling?.map((slotConfig) => ({
      ...slotConfig,
      slot: slotConfig.slot.trim(),
      slotLabel: (slotConfig.slotLabel || '').trim(),
      sampleCount: Math.max(1, slotConfig.sampleCount),
    })),
  }))),
  sharedGroups: plan.sharedGroups.map((group) => ({
    ...group,
    id: group.id.trim(),
    name: group.name.trim(),
    description: group.description.trim(),
    sheetIds: group.sheetIds.map((sheetId) => sheetId.trim()).filter(Boolean),
  })),
});

const reorderPlanSheets = (sheets: PlanSheet[]): PlanSheet[] => {
  return sheets.map((sheet, index) => ({
    ...sheet,
    order: index + 1,
  }));
};

const serializeAssemblyPlan = (plan: AssemblyPlan): string => {
  return JSON.stringify(normalizeAssemblyPlanForEditor(plan));
};

const createPlanSheet = (
  table: MasterTable | DetailTable,
  tableType: PlanSheet['tableType'],
  order: number,
): PlanSheet => ({
  id: `sheet-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  tableId: table.id,
  tableName: table.name,
  tableType,
  sheetName: table.name,
  order,
  expandMode: tableType === 'master' ? 'flat' : 'nested',
  // 主表默认生成 1 条，明细表默认生成 20 条
  generationCount: tableType === 'master' ? 1 : 20,
  slotSampling: tableType === 'detail' && 'references' in table
    ? buildDefaultSlotSampling(table as DetailTable)
    : undefined,
});

const validateAssemblyPlanDraft = (
  plan: AssemblyPlan,
  masterTables: MasterTable[],
  detailTables: DetailTable[],
): string[] => {
  const issues: string[] = [];
  const sheetIds = new Set<string>();

  if (!plan.name.trim()) {
    issues.push('装配计划名称不能为空。');
  }

  if (plan.sheets.length === 0) {
    issues.push('请至少添加一个 sheet。');
  }

  for (const sheet of plan.sheets) {
    if (!sheet.id.trim()) {
      issues.push('sheet 标识不能为空。');
    }

    if (sheetIds.has(sheet.id)) {
      issues.push('装配计划中的 sheet 标识不能重复。');
    }
    sheetIds.add(sheet.id);

    if (!sheet.sheetName.trim()) {
      issues.push(`sheet「${sheet.tableName || sheet.id}」缺少名称。`);
    }

    const table = (sheet.tableType === 'master' ? masterTables : detailTables).find((item) => item.id === sheet.tableId);
    if (!table) {
      issues.push(sheet.tableType === 'master' ? '装配计划引用了不存在的主表。' : '装配计划引用了不存在的明细表。');
      continue;
    }

    if (table.status !== 'ready') {
      issues.push(`只有 ready 状态的数据表才能加入装配计划：${table.name}`);
    }

    // 验证生成数量
    if (sheet.generationCount && (sheet.generationCount < 1 || !Number.isInteger(sheet.generationCount))) {
      issues.push(`sheet「${sheet.sheetName || table.name}」的生成数量必须为大于 0 的整数。`);
    }

    // 验证槽位取样
    if (sheet.slotSampling) {
      for (const slotConfig of sheet.slotSampling) {
        if (slotConfig.sampleCount < 1 || !Number.isInteger(slotConfig.sampleCount)) {
          issues.push(`槽位「${slotConfig.slotLabel || slotConfig.slot}」的取样数量必须为大于 0 的整数。`);
        }

        // 只有 sampleCount=1 才能配置 sharedGroup
        if (slotConfig.sharedGroup && slotConfig.sampleCount !== 1) {
          issues.push(`槽位「${slotConfig.slotLabel || slotConfig.slot}」的取样数量为 ${slotConfig.sampleCount}，只有取样数量为 1 时才能配置共享组。`);
        }
      }
    }
  }

  for (const group of plan.sharedGroups) {
    if (!group.name.trim()) {
      issues.push('共享组名称不能为空。');
    }

    if (group.sheetIds.length === 0) {
      issues.push(`共享组「${group.name || group.id}」至少需要选择一个 sheet。`);
    }

    for (const sheetId of group.sheetIds) {
      if (!sheetIds.has(sheetId)) {
        issues.push('共享组引用了不存在的 sheet。');
      }
    }
  }

  return Array.from(new Set(issues));
};

const getUpdateAssemblyPlan = (
  desktopApi: Window['desktopApi'],
): Window['desktopApi']['updateAssemblyPlan'] | null => {
  const updateAssemblyPlan = (desktopApi as Window['desktopApi'] & {
    updateAssemblyPlan?: Window['desktopApi']['updateAssemblyPlan'];
  }).updateAssemblyPlan;

  return typeof updateAssemblyPlan === 'function' ? updateAssemblyPlan : null;
};

const getErrorMessage = (error: unknown, fallbackMessage: string): string => {
  return error instanceof Error ? error.message : fallbackMessage;
};
