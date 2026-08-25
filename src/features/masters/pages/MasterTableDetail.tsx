import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Descriptions,
  Empty,
  Input,
  InputNumber,
  message,
  Modal,
  Radio,
  Select,
  Space,
  Switch,
  Table,
  Tabs,
  Tag,
  Typography,
  Spin,
} from 'antd';
import {
  ArrowDownOutlined,
  ArrowLeftOutlined,
  ArrowUpOutlined,
  CheckOutlined,
  DeleteOutlined,
  DatabaseOutlined,
  EditOutlined,
  PlusOutlined,
  PlayCircleOutlined,
  CheckCircleOutlined,
  EyeOutlined,
} from '@ant-design/icons';
import { getErrorMessage } from '@/utils/error';
import { ContentSection } from '@/components/page/ContentSection';
import type { FieldRule, KeyConstraint, MasterTable, MasterTableRecord } from '@/types/models';

interface MasterTableDetailProps {
  projectId: string;
  tableId: string;
  onBack: () => void;
}

export const MasterTableDetail = ({ projectId, tableId, onBack }: MasterTableDetailProps) => {
  const [isGenerateModalOpen, setIsGenerateModalOpen] = useState(false);
  const [generateMode, setGenerateMode] = useState<'replace' | 'append'>('replace');
  const [generateCount, setGenerateCount] = useState(100);
  const [isPreviewModalOpen, setIsPreviewModalOpen] = useState(false);
  const [table, setTable] = useState<MasterTable | null>(null);
  const [draftTable, setDraftTable] = useState<MasterTable | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [isRecordsLoading, setIsRecordsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [recordsError, setRecordsError] = useState<string | null>(null);
  const [editingField, setEditingField] = useState<'name' | 'description' | null>(null);
  const [inlineValue, setInlineValue] = useState('');
  const [previewRecord, setPreviewRecord] = useState<MasterTableRecord | null>(null);
  const [generatedRecords, setGeneratedRecords] = useState<MasterTableRecord[]>([]);
  const [activeTabKey, setActiveTabKey] = useState('fields');

  useEffect(() => {
    let isDisposed = false;

    const loadTable = async () => {
      setIsLoading(true);
      setLoadError(null);

      try {
        const [loadedTable, loadedRecords] = await Promise.all([
          window.desktopApi.getMasterTable(projectId, tableId),
          window.desktopApi.listMasterTableRecords(projectId, tableId),
        ]);
        const nextTable = normalizeMasterTableForEditor(loadedTable);

        if (!isDisposed) {
          setTable(nextTable);
          setDraftTable(nextTable);
          setGeneratedRecords(loadedRecords);
          setRecordsError(null);
        }
      } catch (error) {
        if (!isDisposed) {
          setTable(null);
          setDraftTable(null);
          setGeneratedRecords([]);
          setLoadError(getErrorMessage(error, '主表加载失败'));
        }
      } finally {
        if (!isDisposed) {
          setIsLoading(false);
        }
      }
    };

    void loadTable();

    return () => {
      isDisposed = true;
    };
  }, [projectId, tableId]);

  useEffect(() => {
    if (!draftTable) {
      setPreviewRecord(null);
      setPreviewError(null);
      return;
    }

    let isDisposed = false;

    const loadPreviewRecord = async () => {
      setIsPreviewLoading(true);
      setPreviewError(null);

      try {
        const nextPreviewRecord = await window.desktopApi.previewMasterTableRecord({
          fields: draftTable.fields,
          keyConstraints: draftTable.keyConstraints,
        });

        if (!isDisposed) {
          setPreviewRecord(nextPreviewRecord);
        }
      } catch (error) {
        if (!isDisposed) {
          setPreviewRecord(null);
          setPreviewError(getErrorMessage(error, '预览生成失败'));
        }
      } finally {
        if (!isDisposed) {
          setIsPreviewLoading(false);
        }
      }
    };

    void loadPreviewRecord();

    return () => {
      isDisposed = true;
    };
  }, [draftTable]);

  if (isLoading) {
    return (
      <ContentSection>
        <div className="coming-soon" style={{ minHeight: 240, placeItems: 'center' }}>
          <Spin size="large" />
        </div>
      </ContentSection>
    );
  }

  if (!table || loadError) {
    return (
      <ContentSection>
        <Empty description={loadError ?? '未找到主表'} />
      </ContentSection>
    );
  }

  if (!draftTable) {
    return (
      <ContentSection>
        <Empty description="主表草稿初始化失败" />
      </ContentSection>
    );
  }

  const hasUnsavedChanges = serializeMasterTable(table) !== serializeMasterTable(draftTable);

  const availableFieldOptions = draftTable.fields.map((field) => ({ label: field.name, value: field.id }));
  const fieldEditorStats = getFieldEditorStats(draftTable.fields);
  const fieldEditorIssues = getFieldEditorIssues(draftTable.fields);
  const getFieldPreviewText = (fieldId: string) => {
    if (previewRecord) {
      return formatRecordValue(previewRecord.values[fieldId]);
    }

    if (previewError) {
      return '预览失败';
    }

    return isPreviewLoading ? '生成中...' : '-';
  };
  const recordColumns = [
    {
      title: '#',
      dataIndex: 'rowNumber',
      key: 'rowNumber',
      width: 80,
      fixed: 'left' as const,
    },
    ...draftTable.fields.map((field) => ({
      title: field.name,
      dataIndex: field.id,
      key: field.id,
      width: 180,
      render: (value: unknown) => (
        <Typography.Text ellipsis={{ tooltip: formatRecordValue(value) }}>
          {formatRecordValue(value)}
        </Typography.Text>
      ),
    })),
  ];
  const recordTableData = generatedRecords.map((record) => ({
    key: record.rowId,
    rowNumber: record.rowNumber,
    ...record.values,
  }));

  const fieldColumns = [
    {
      title: '排序',
      key: 'order',
      width: 100,
      render: (_: unknown, record: FieldRule, index: number) => (
        <Space size={4}>
          <Button
            size="small"
            icon={<ArrowUpOutlined />}
            disabled={index === 0}
            onClick={() => moveField(record.id, 'up')}
          />
          <Button
            size="small"
            icon={<ArrowDownOutlined />}
            disabled={index === draftTable.fields.length - 1}
            onClick={() => moveField(record.id, 'down')}
          />
        </Space>
      ),
    },
    {
      title: '字段名',
      dataIndex: 'name',
      key: 'name',
      width: 220,
      render: (value: string, record: FieldRule) => (
        <Input
          value={value}
          placeholder="请输入字段名"
          status={isBlankFieldName(value) || isDuplicateFieldName(draftTable.fields, record.id, value) ? 'error' : ''}
          onChange={(event) => updateField(record.id, { name: event.target.value })}
        />
      ),
    },
    {
      title: '类型',
      dataIndex: 'type',
      key: 'type',
      width: 140,
      align: 'center' as const,
      render: (value: FieldRule['type'], record: FieldRule) => (
        <Select
          value={value}
          style={{ width: 120 }}
          options={FIELD_TYPE_OPTIONS}
          onChange={(nextValue) => {
            const allowedStrategies = STRATEGIES_BY_TYPE[nextValue] || [];
            const patch: Partial<FieldRule> = { type: nextValue };
            if (!allowedStrategies.includes(record.strategy)) {
              const fallback = allowedStrategies[0];
              patch.strategy = fallback;
              patch.strategyConfig = getDefaultStrategyConfig(fallback);
            }
            updateField(record.id, patch);
          }}
        />
      ),
    },
    {
      title: '生成策略',
      dataIndex: 'strategy',
      key: 'strategy',
      width: 180,
      align: 'center' as const,
      render: (value: FieldRule['strategy'], record: FieldRule) => (
        <Select
          value={value}
          style={{ width: 160 }}
          options={getFieldStrategyOptions(record.type, value)}
          onChange={(nextValue) => updateField(record.id, { strategy: nextValue, strategyConfig: getDefaultStrategyConfig(nextValue) })}
        />
      ),
    },
    {
      title: '策略参数',
      key: 'strategyConfig',
      width: 360,
      render: (_: unknown, record: FieldRule) => renderStrategyConfigEditor(record),
    },
    {
      title: '示例预览',
      key: 'preview',
      width: 180,
      render: (_: unknown, record: FieldRule) => (
        <Typography.Text type="secondary" ellipsis={{ tooltip: getFieldPreviewText(record.id) }}>
          {getFieldPreviewText(record.id)}
        </Typography.Text>
      ),
    },
    {
      title: '可空',
      dataIndex: 'nullable',
      key: 'nullable',
      width: 92,
      align: 'center' as const,
      render: (value: boolean, record: FieldRule) => (
        <Switch size="small" checked={value} onChange={(nextValue) => updateField(record.id, { nullable: nextValue })} />
      ),
    },
    {
      title: '唯一',
      dataIndex: 'unique',
      key: 'unique',
      width: 92,
      align: 'center' as const,
      render: (value: boolean, record: FieldRule) => (
        <Switch size="small" checked={value} onChange={(nextValue) => updateField(record.id, { unique: nextValue })} />
      ),
    },
    {
      title: '操作',
      key: 'action',
      width: 110,
      align: 'center' as const,
      render: (_: unknown, record: FieldRule) => (
        <Button
          danger
          size="small"
          icon={<DeleteOutlined />}
          onClick={() => {
            Modal.confirm({
              title: '确认删除',
              content: `确定要删除字段"${record.name}"吗？`,
              okText: '删除',
              okType: 'danger',
              cancelText: '取消',
              style: { top: 280 },
              onOk: () => removeField(record.id),
            });
          }}
        >
          删除
        </Button>
      ),
    },
  ];

  const handleConvertToReady = () => {
    if (draftTable.fields.length === 0) {
      message.error('至少保留一个字段后再转为正式表。');
      return;
    }

    void persistDraft({
      ...draftTable,
      status: 'ready',
    }, '主表已转为正式表');
  };

  const handleGenerate = async () => {
    setIsGenerating(true);

    try {
      let currentTable = draftTable;

      if (hasUnsavedChanges) {
        const savedTable = await persistDraft(draftTable, '主表配置已保存');
        if (!savedTable) {
          return;
        }

        currentTable = savedTable;
      }

      const result = await window.desktopApi.generateMasterTableData({
        projectId,
        tableId: currentTable.id,
        mode: generateMode,
        count: generateCount,
      });
      const normalizedTable = normalizeMasterTableForEditor(result.table);

      setTable(normalizedTable);
      setDraftTable(normalizedTable);
      setGeneratedRecords(result.records);
      setRecordsError(null);
      setIsGenerateModalOpen(false);
      setActiveTabKey('records');
      message.success(`已${generateMode === 'replace' ? '重新生成' : '追加生成'} ${generateCount.toLocaleString()} 条主表数据`);
    } catch (error) {
      message.error(getErrorMessage(error, '主表数据生成失败'));
    } finally {
      setIsGenerating(false);
    }
  };

  const openInlineEditor = (field: 'name' | 'description') => {
    setEditingField(field);
    setInlineValue(draftTable[field]);
  };

  const finishInlineEdit = () => {
    if (!editingField) {
      return;
    }

    const nextValue = inlineValue.trim();
    const currentValue = draftTable[editingField].trim();
    const field = editingField;
    setEditingField(null);

    if (!nextValue || nextValue === currentValue) {
      setInlineValue('');
      return;
    }

    const nextDraft: MasterTable = {
      ...draftTable,
      [field]: nextValue,
    };

    void Modal.confirm({
      title: '保存修改？',
      content: `是否保存${field === 'name' ? '主表名称' : '主表描述'}的修改？`,
      okText: '保存',
      cancelText: '取消',
      onOk: async () => {
        await persistDraft(nextDraft, field === 'name' ? '主表名称已保存' : '主表描述已保存');
      },
    });
  };

  const updateField = (fieldId: string, patch: Partial<FieldRule>) => {
    setDraftTable((currentTable) => {
      if (!currentTable) {
        return currentTable;
      }

      return {
        ...currentTable,
        fields: currentTable.fields.map((field) => (field.id === fieldId ? { ...field, ...patch } : field)),
      };
    });
  };

  const updateFieldStrategyConfig = (fieldId: string, patch: Record<string, unknown>) => {
    setDraftTable((currentTable) => {
      if (!currentTable) {
        return currentTable;
      }

      return {
        ...currentTable,
        fields: currentTable.fields.map((field) => (
          field.id === fieldId
            ? { ...field, strategyConfig: { ...field.strategyConfig, ...patch } }
            : field
        )),
      };
    });
  };

  const addField = () => {
    setDraftTable((currentTable) => {
      if (!currentTable) {
        return currentTable;
      }

      return {
        ...currentTable,
        fields: [
          ...currentTable.fields,
          {
            id: `field-${Date.now()}`,
            name: `新字段${currentTable.fields.length + 1}`,
            type: 'string',
            strategy: 'name',
            strategyConfig: getDefaultStrategyConfig('name'),
            nullable: true,
            unique: false,
            order: currentTable.fields.length + 1,
          },
        ],
      };
    });
  };

  const removeField = (fieldId: string) => {
    setDraftTable((currentTable) => {
      if (!currentTable) {
        return currentTable;
      }

      const nextFields = currentTable.fields
        .filter((field) => field.id !== fieldId)
        .map((field, index) => ({ ...field, order: index + 1 }));
      const nextConstraints = currentTable.keyConstraints
        .map((constraint) => ({
          ...constraint,
          fields: constraint.fields.filter((currentFieldId) => currentFieldId !== fieldId),
        }))
        .filter((constraint) => constraint.fields.length > 0);

      return {
        ...currentTable,
        fields: nextFields,
        keyConstraints: nextConstraints,
      };
    });
  };

  const moveField = (fieldId: string, direction: 'up' | 'down') => {
    setDraftTable((currentTable) => {
      if (!currentTable) {
        return currentTable;
      }

      const index = currentTable.fields.findIndex((field) => field.id === fieldId);
      if (index < 0) {
        return currentTable;
      }

      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= currentTable.fields.length) {
        return currentTable;
      }

      const nextFields = [...currentTable.fields];
      const [movedField] = nextFields.splice(index, 1);
      nextFields.splice(targetIndex, 0, movedField);

      return {
        ...currentTable,
        fields: nextFields.map((field, currentIndex) => ({
          ...field,
          order: currentIndex + 1,
        })),
      };
    });
  };

  const addConstraint = () => {
    setDraftTable((currentTable) => {
      if (!currentTable) {
        return currentTable;
      }

      const hasUnique = currentTable.keyConstraints.some((c) => c.type === 'unique');

      return {
        ...currentTable,
        keyConstraints: [
          ...currentTable.keyConstraints,
          {
            id: `constraint-${Date.now()}`,
            type: hasUnique ? 'primary' : 'unique',
            fields: currentTable.fields[0] ? [currentTable.fields[0].id] : [],
          },
        ],
      };
    });
  };

  const updateConstraint = (constraintId: string, patch: Partial<KeyConstraint>) => {
    if (patch.type === 'unique') {
      const hasExistingUnique = draftTable?.keyConstraints.some(
        (c) => c.type === 'unique' && c.id !== constraintId,
      );

      if (hasExistingUnique) {
        message.warning('唯一键已存在，已自动变为主键');
      }

      setDraftTable((currentTable) => {
        if (!currentTable) {
          return currentTable;
        }

        const shouldOverride = currentTable.keyConstraints.some(
          (c) => c.type === 'unique' && c.id !== constraintId,
        );

        return {
          ...currentTable,
          keyConstraints: currentTable.keyConstraints.map((constraint) =>
            constraint.id === constraintId
              ? { ...constraint, type: shouldOverride ? 'primary' : 'unique' }
              : constraint,
          ),
        };
      });
      return;
    }

    setDraftTable((currentTable) => {
      if (!currentTable) {
        return currentTable;
      }

      return {
        ...currentTable,
        keyConstraints: currentTable.keyConstraints.map((constraint) => (
          constraint.id === constraintId ? { ...constraint, ...patch } : constraint
        )),
      };
    });
  };

  const removeConstraint = (constraintId: string) => {
    setDraftTable((currentTable) => {
      if (!currentTable) {
        return currentTable;
      }

      return {
        ...currentTable,
        keyConstraints: currentTable.keyConstraints.filter((constraint) => constraint.id !== constraintId),
      };
    });
  };

  const resetDraft = () => {
    setDraftTable(table);
  };

  const handleSave = () => {
    void persistDraft(draftTable, '主表配置已保存');
  };

  async function persistDraft(nextDraft: MasterTable, successMessage: string): Promise<MasterTable | null> {
    setIsSaving(true);

    try {
      const updateMasterTable = getUpdateMasterTable(window.desktopApi);
      if (!updateMasterTable) {
        throw new Error('当前桌面桥接未包含 updateMasterTable，请重启应用后重试保存。');
      }

      const normalizedDraft = normalizeMasterTableForEditor(nextDraft);
      const savedTable = normalizeMasterTableForEditor(await updateMasterTable({
        projectId,
        tableId: normalizedDraft.id,
        name: normalizedDraft.name,
        description: normalizedDraft.description,
        status: normalizedDraft.status,
        fields: normalizedDraft.fields,
        keyConstraints: normalizedDraft.keyConstraints,
      }));

      setTable(savedTable);
      setDraftTable(savedTable);
      message.success(successMessage);
      return savedTable;
    } catch (error) {
      message.error(getErrorMessage(error, '主表保存失败'));
      return null;
    } finally {
      setIsSaving(false);
    }
  }

  const renderStrategyConfigEditor = (field: FieldRule) => {
    if (field.strategy === 'name') {
      const category = toStringValue(field.strategyConfig.category) || 'custom';
      const world = toStringValue(field.strategyConfig.world) || 'any';
      const sourceValue = category === 'custom' ? 'custom' : (world === 'any' ? 'world_all' : `world_${world}`);

      return (
        <Space wrap>
          <Select
            value={sourceValue}
            style={{ width: 140 }}
            options={NAME_SOURCE_OPTIONS}
            onChange={(value) => {
              if (value === 'custom') {
                updateFieldStrategyConfig(field.id, { category: 'custom', world: 'any' });
              } else if (value === 'world_all') {
                updateFieldStrategyConfig(field.id, { category: 'world', world: 'any' });
              } else {
                updateFieldStrategyConfig(field.id, { category: 'world', world: value.replace('world_', '') });
              }
            }}
          />
          <Select
            value={toStringValue(field.strategyConfig.gender) || 'any'}
            style={{ width: 120 }}
            options={NAME_GENDER_OPTIONS}
            onChange={(value) => updateFieldStrategyConfig(field.id, { gender: value })}
          />
          <InputNumber
            min={1}
            max={20}
            placeholder="长度（留空则不限制）"
            value={toNumberValue(field.strategyConfig.length)}
            onChange={(value) => {
              if (value === null) {
                setDraftTable((current) => {
                  if (!current) return current;
                  return {
                    ...current,
                    fields: current.fields.map((f) =>
                      f.id === field.id
                        ? { ...f, strategyConfig: (() => { const { length: _, ...rest } = f.strategyConfig; return rest; })() }
                        : f
                    ),
                  };
                });
              } else {
                updateFieldStrategyConfig(field.id, { length: value });
              }
            }}
          />
        </Space>
      );
    }

    if (field.strategy === 'faker') {
      return (
        <Select
          value={toStringValue(field.strategyConfig.subtype) || 'address'}
          style={{ width: 160 }}
          options={FAKER_SUBTYPE_OPTIONS}
          onChange={(value) => updateFieldStrategyConfig(field.id, { subtype: value })}
        />
      );
    }

    if (field.strategy === 'fixed_digit') {
      return (
        <Space wrap>
          <InputNumber
            style={{ width: 120 }}
            placeholder="位数"
            min={1}
            max={15}
            value={toNumberValue(field.strategyConfig.digits) ?? 4}
            onChange={(value) => updateFieldStrategyConfig(field.id, { digits: value ?? 4 })}
          />
          <Typography.Text type="secondary">位（如 4 位生成 1000-9999）</Typography.Text>
        </Space>
      );
    }

    if (field.strategy === 'random_int') {
      return (
        <Space wrap>
          <InputNumber
            style={{ width: 120 }}
            placeholder="最小值"
            value={toNumberValue(field.strategyConfig.min)}
            onChange={(value) => updateFieldStrategyConfig(field.id, { min: value ?? 0 })}
          />
          <InputNumber
            style={{ width: 120 }}
            placeholder="最大值"
            value={toNumberValue(field.strategyConfig.max)}
            onChange={(value) => updateFieldStrategyConfig(field.id, { max: value ?? 0 })}
          />
        </Space>
      );
    }

    if (field.strategy === 'random_decimal') {
      return (
        <Space wrap>
          <InputNumber
            style={{ width: 120 }}
            placeholder="最小值"
            value={toNumberValue(field.strategyConfig.min)}
            onChange={(value) => updateFieldStrategyConfig(field.id, { min: value ?? 0 })}
          />
          <InputNumber
            style={{ width: 120 }}
            placeholder="最大值"
            value={toNumberValue(field.strategyConfig.max)}
            onChange={(value) => updateFieldStrategyConfig(field.id, { max: value ?? 0 })}
          />
          <InputNumber
            min={0}
            max={8}
            style={{ width: 120 }}
            placeholder="精度"
            value={toNumberValue(field.strategyConfig.precision)}
            onChange={(value) => updateFieldStrategyConfig(field.id, { precision: value ?? 2 })}
          />
        </Space>
      );
    }

    if (field.strategy === 'enum_pick') {
      return (
        <Input
          placeholder="使用逗号分隔枚举值"
          style={{ minWidth: 220 }}
          value={toStringValue(field.strategyConfig._enumRaw) || toArrayValue(field.strategyConfig.values).join(',')}
          onChange={(event) => updateFieldStrategyConfig(field.id, { _enumRaw: event.target.value })}
          onBlur={() => {
            const raw = toStringValue(field.strategyConfig._enumRaw);
            if (raw) {
              const values = splitCsv(raw);
              setDraftTable((current) => {
                if (!current) return current;
                return {
                  ...current,
                  fields: current.fields.map((f) =>
                    f.id === field.id
                      ? { ...f, strategyConfig: (() => { const { _enumRaw, ...rest } = f.strategyConfig; return { ...rest, values }; })() }
                      : f
                  ),
                };
              });
            }
          }}
        />
      );
    }

    if (field.strategy === 'date_range') {
      return (
        <Space wrap>
          <Input
            placeholder="开始日期 YYYY-MM-DD"
            style={{ width: 160 }}
            value={toStringValue(field.strategyConfig.from)}
            onChange={(event) => updateFieldStrategyConfig(field.id, { from: event.target.value })}
          />
          <Input
            placeholder="结束日期 YYYY-MM-DD"
            style={{ width: 160 }}
            value={toStringValue(field.strategyConfig.to)}
            onChange={(event) => updateFieldStrategyConfig(field.id, { to: event.target.value })}
          />
        </Space>
      );
    }

    if (field.strategy === 'sequence') {
      return (
        <Space wrap>
          <Input
            placeholder="前缀"
            style={{ width: 140 }}
            value={toStringValue(field.strategyConfig.prefix)}
            onChange={(event) => updateFieldStrategyConfig(field.id, { prefix: event.target.value })}
          />
          <InputNumber
            placeholder="起始值"
            style={{ width: 120 }}
            value={toNumberValue(field.strategyConfig.start)}
            onChange={(value) => updateFieldStrategyConfig(field.id, { start: value ?? 1 })}
          />
        </Space>
      );
    }

    if (field.strategy === 'chinese_seq_text') {
      return (
        <Space wrap>
          <Input
            placeholder='输入文本，用 [n] 表示行号，如"第[n]个人"'
            style={{ width: 320 }}
            value={toStringValue(field.strategyConfig.template)}
            onChange={(event) => updateFieldStrategyConfig(field.id, { template: event.target.value })}
          />
        </Space>
      );
    }

    if (field.strategy === 'expression') {
      return (
        <Space wrap>
          <Input
            placeholder='输入表达式，用 n 表示行号，如 (n+1)*2'
            style={{ width: 320 }}
            value={toStringValue(field.strategyConfig.template)}
            onChange={(event) => updateFieldStrategyConfig(field.id, { template: event.target.value })}
          />
        </Space>
      );
    }

    if (field.strategy === 'boolean') {
      return (
        <Space wrap>
          <InputNumber
            min={0}
            max={100}
            style={{ width: 160 }}
            placeholder='结果为是的百分比'
            value={toNumberValue(field.strategyConfig.probability) ?? 50}
            onChange={(value) => updateFieldStrategyConfig(field.id, { probability: value ?? 50 })}
          />
          <Typography.Text type="secondary">%（结果为"是"的概率）</Typography.Text>
        </Space>
      );
    }

    return <Typography.Text type="secondary">当前策略暂无额外参数</Typography.Text>;
  };

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <ContentSection
        title={
          <Space align="center" size={8}>
            <DatabaseOutlined style={{ color: '#7170ff' }} />
            {editingField === 'name' ? (
              <Input
                autoFocus
                value={inlineValue}
                onChange={(event) => setInlineValue(event.target.value)}
                onBlur={finishInlineEdit}
                onPressEnter={finishInlineEdit}
                style={{ minWidth: 320 }}
              />
            ) : (
              <span onDoubleClick={() => openInlineEditor('name')} style={{ cursor: 'text' }}>
                {draftTable.name}
              </span>
            )}
            <Button size="small" icon={<EditOutlined />} onClick={() => openInlineEditor('name')} />
          </Space>
        }
        description="主表负责承载稳定实体数据；当结构和键约束完整后即可生成正式数据。"
        extra={
          <Space>
            {hasUnsavedChanges && (
              <>
                <Button icon={<CheckOutlined />} loading={isSaving} type="primary" onClick={handleSave}>
                  保存修改
                </Button>
                <Button disabled={isSaving} onClick={resetDraft}>
                  撤销未保存修改
                </Button>
              </>
            )}
            {draftTable.status === 'draft' && (
              <Button type="primary" icon={<CheckCircleOutlined />} onClick={handleConvertToReady}>
                转为正式表
              </Button>
            )}
            {draftTable.status === 'ready' && (
              <>
                <Button icon={<EyeOutlined />} onClick={() => setIsPreviewModalOpen(true)}>
                  预览 1 条
                </Button>
                <Button
                  type="primary"
                  icon={<PlayCircleOutlined />}
                  onClick={() => setIsGenerateModalOpen(true)}
                >
                  生成主表数据
                </Button>
              </>
            )}
          </Space>
        }
      >
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Space>
            <Button icon={<ArrowLeftOutlined />} onClick={onBack}>
              返回列表
            </Button>
            <Button
              danger
              icon={<DeleteOutlined />}
              onClick={() => {
                Modal.confirm({
                  title: '确认删除主表',
                  content: `确定要删除主表"${draftTable.name}"吗？该操作不可撤销，所有已生成的数据也会一并删除。`,
                  okText: '确认删除',
                  okType: 'danger',
                  cancelText: '取消',
                  onOk: async () => {
                    await window.desktopApi.deleteMasterTable(projectId, tableId);
                    message.success('主表已删除');
                    onBack();
                  },
                });
              }}
            >
              删除主表
            </Button>
          </Space>

          <Descriptions bordered column={2} size="small">
            <Descriptions.Item label="描述">
              {editingField === 'description' ? (
                <Input
                  autoFocus
                  value={inlineValue}
                  onChange={(event) => setInlineValue(event.target.value)}
                  onBlur={finishInlineEdit}
                  onPressEnter={finishInlineEdit}
                />
              ) : (
                <span onDoubleClick={() => openInlineEditor('description')} style={{ cursor: 'text' }}>
                  {draftTable.description || '双击编辑描述'}
                </span>
              )}
            </Descriptions.Item>
            <Descriptions.Item label="状态">
              <Tag color={draftTable.status === 'ready' ? 'success' : 'warning'}>
                {draftTable.status === 'ready' ? '就绪' : '草稿'}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label="字段数">{draftTable.fields.length} 个</Descriptions.Item>
            <Descriptions.Item label="键约束数">{draftTable.keyConstraints.length} 个</Descriptions.Item>
            <Descriptions.Item label="当前记录数">
              {draftTable.recordCount.toLocaleString()} 条
            </Descriptions.Item>
            <Descriptions.Item label="最近生成">
              {draftTable.lastGeneratedAt
                ? new Date(draftTable.lastGeneratedAt).toLocaleString('zh-CN')
                : '-'}
            </Descriptions.Item>
          </Descriptions>
        </Space>
      </ContentSection>

      <Tabs
        activeKey={activeTabKey}
        onChange={setActiveTabKey}
        items={[
          {
            key: 'fields',
            label: '字段规则',
            children: (
              <ContentSection
                title="字段规则"
                description="字段策略决定了单条主表记录如何生成，以及哪些列允许为空或要求唯一。"
                extra={
                  <Button icon={<PlusOutlined />} onClick={addField}>
                    新增字段
                  </Button>
                }
              >
                <Space direction="vertical" size={12} style={{ width: '100%' }}>
                  <Space wrap size={[8, 8]}>
                    <Tag color="blue">字段数 {fieldEditorStats.total}</Tag>
                    <Tag color="green">必填 {fieldEditorStats.required}</Tag>
                    <Tag color="purple">唯一 {fieldEditorStats.unique}</Tag>
                  </Space>

                  {previewError && (
                    <Alert type="warning" showIcon message="当前示例预览生成失败" description={previewError} />
                  )}

                  {fieldEditorIssues.length > 0 && (
                    <Alert
                      type="warning"
                      showIcon
                      message="字段规则中还有待处理项"
                      description={(
                        <Space direction="vertical" size={4} style={{ width: '100%' }}>
                          {fieldEditorIssues.map((issue) => (
                            <Typography.Text key={issue} type="warning">
                              {issue}
                            </Typography.Text>
                          ))}
                        </Space>
                      )}
                    />
                  )}

                  <Table
                    columns={fieldColumns}
                    dataSource={draftTable.fields}
                    rowKey="id"
                    pagination={false}
                    size="small"
                    loading={isPreviewLoading}
                    scroll={{ x: 'max-content' }}
                  />
                </Space>
              </ContentSection>
            ),
          },
          {
            key: 'records',
            label: `主表数据${draftTable.recordCount > 0 ? ` (${draftTable.recordCount})` : ''}`,
            children: (
              <ContentSection
                title="主表数据"
                description="这里展示已经生成并保存到当前主表的数据记录。"
              >
                <Space direction="vertical" size={12} style={{ width: '100%' }}>
                  <Space wrap size={[8, 8]}>
                    <Tag color="blue">当前记录数 {draftTable.recordCount.toLocaleString()}</Tag>
                    <Tag color="purple">本页展示 {generatedRecords.length.toLocaleString()}</Tag>
                  </Space>

                  {recordsError && <Alert type="warning" showIcon message="主表数据加载失败" description={recordsError} />}

                  {generatedRecords.length > 0 ? (
                    <Table
                      columns={recordColumns}
                      dataSource={recordTableData}
                      size="small"
                      loading={isRecordsLoading}
                      pagination={{ pageSize: 20, showSizeChanger: true }}
                      scroll={{ x: 'max-content' }}
                    />
                  ) : (
                    <Empty description={draftTable.recordCount === 0 ? '尚未生成主表数据' : '暂无可展示记录'} />
                  )}
                </Space>
              </ContentSection>
            ),
          },
          {
            key: 'constraints',
            label: '键约束',
            children: (
              <ContentSection
                title="键约束"
                description="主键、唯一键和索引用于约束实体唯一性，也影响后续关联和装配。"
                extra={
                  <Button icon={<PlusOutlined />} onClick={addConstraint} disabled={draftTable.fields.length === 0}>
                    新增键约束
                  </Button>
                }
              >
                {draftTable.keyConstraints.length > 0 ? (
                  <Space direction="vertical" style={{ width: '100%' }}>
                    {draftTable.keyConstraints.map((constraint) => (
                      <Space key={constraint.id} wrap style={{ width: '100%', justifyContent: 'space-between' }}>
                        <Select
                          value={constraint.type}
                          style={{ width: 140 }}
                          options={KEY_CONSTRAINT_TYPE_OPTIONS}
                          onChange={(value) => updateConstraint(constraint.id, { type: value })}
                        />
                        <Select
                          mode="multiple"
                          placeholder="选择约束字段"
                          style={{ minWidth: 360, flex: 1 }}
                          value={constraint.fields}
                          options={availableFieldOptions}
                          onChange={(value) => updateConstraint(constraint.id, { fields: value })}
                        />
                        <Button
                          danger
                          icon={<DeleteOutlined />}
                          onClick={() => {
                            const typeLabel = KEY_CONSTRAINT_TYPE_OPTIONS.find((opt) => opt.value === constraint.type)?.label ?? constraint.type;
                            Modal.confirm({
                              title: '确认删除',
                              content: `确定要删除${typeLabel}"${constraint.fields.map((fid) => {
                                const field = draftTable?.fields.find((f) => f.id === fid);
                                return field?.name ?? fid;
                              }).join('、')}"吗？`,
                              okText: '删除',
                              okType: 'danger',
                              cancelText: '取消',
                              style: { top: 280 },
                              onOk: () => removeConstraint(constraint.id),
                            });
                          }}
                        >
                          删除
                        </Button>
                      </Space>
                    ))}
                  </Space>
                ) : (
                  <Typography.Text type="secondary">暂无键约束</Typography.Text>
                )}
              </ContentSection>
            ),
          },
        ]}
      />

      {/* Generate Modal */}
      <Modal
        title="生成主表数据"
        open={isGenerateModalOpen}
        onCancel={() => setIsGenerateModalOpen(false)}
        onOk={() => void handleGenerate()}
        okText="生成"
        cancelText="取消"
        confirmLoading={isGenerating}
      >
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Typography.Paragraph>选择数据生成模式：</Typography.Paragraph>
          <Radio.Group
            value={generateMode}
            onChange={(e) => setGenerateMode(e.target.value)}
            style={{ width: '100%' }}
          >
            <Space direction="vertical" style={{ width: '100%' }}>
              <Radio value="replace">
                <strong>替换 (Replace)</strong>
                <br />
                <Typography.Text type="secondary">删除现有数据，重新生成</Typography.Text>
              </Radio>
              <Radio value="append">
                <strong>追加 (Append)</strong>
                <br />
                <Typography.Text type="secondary">保留现有数据，追加新记录</Typography.Text>
              </Radio>
            </Space>
          </Radio.Group>
          <div>
            <Typography.Text>生成数量</Typography.Text>
            <InputNumber
              min={1}
              max={10000}
              style={{ width: '100%', marginTop: 8 }}
              value={generateCount}
              onChange={(value) => setGenerateCount(value ?? 100)}
            />
          </div>
        </Space>
      </Modal>

      {/* Preview Modal */}
      <Modal
        title="单条预览"
        open={isPreviewModalOpen}
        onCancel={() => setIsPreviewModalOpen(false)}
        footer={[
          <Button key="close" onClick={() => setIsPreviewModalOpen(false)}>
            关闭
          </Button>,
        ]}
      >
        <Typography.Paragraph type="secondary">
          以下是根据字段规则生成的单条预览数据（不入库）：
        </Typography.Paragraph>
        {previewError ? (
          <Alert type="warning" showIcon message="单条预览生成失败" description={previewError} />
        ) : isPreviewLoading ? (
          <div className="coming-soon" style={{ minHeight: 160, placeItems: 'center' }}>
            <Spin />
          </div>
        ) : (
          <Descriptions column={1} bordered size="small">
            {draftTable.fields.map((field) => (
              <Descriptions.Item key={field.id} label={field.name}>
                {getFieldPreviewText(field.id)}
              </Descriptions.Item>
            ))}
          </Descriptions>
        )}
      </Modal>
    </Space>
  );
};



const formatRecordValue = (value: unknown): string => {
  if (value === null || value === undefined) {
    return '-';
  }

  if (typeof value === 'string') {
    return value || '-';
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  return JSON.stringify(value);
};

const serializeMasterTable = (table: MasterTable | null): string => {
  if (!table) {
    return 'null';
  }

  return JSON.stringify({
    ...table,
    fields: [...table.fields].sort((left, right) => left.order - right.order),
    keyConstraints: [...table.keyConstraints].sort((left, right) => left.id.localeCompare(right.id)),
  });
};

const toStringValue = (value: unknown): string => {
  return typeof value === 'string' ? value : '';
};

const toNumberValue = (value: unknown): number | null => {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
};

const toArrayValue = (value: unknown): string[] => {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
};

const splitCsv = (value: string): string[] => {
  return value.split(',').map((item) => item.trim()).filter(Boolean);
};

const isBlankFieldName = (value: string): boolean => {
  return value.trim().length === 0;
};

const isDuplicateFieldName = (fields: FieldRule[], currentFieldId: string, value: string): boolean => {
  const normalizedValue = value.trim().toLocaleLowerCase();

  if (!normalizedValue) {
    return false;
  }

  return fields.some((field) => field.id !== currentFieldId && field.name.trim().toLocaleLowerCase() === normalizedValue);
};

const getFieldEditorStats = (fields: FieldRule[]) => {
  return {
    total: fields.length,
    required: fields.filter((field) => !field.nullable).length,
    unique: fields.filter((field) => field.unique).length,
  };
};

const getFieldEditorIssues = (fields: FieldRule[]): string[] => {
  const issues: string[] = [];
  const blankFields = fields.filter((field) => isBlankFieldName(field.name)).length;

  if (blankFields > 0) {
    issues.push(`存在 ${blankFields} 个空字段名，保存前需要补全。`);
  }

  const duplicateNames = Array.from(new Set(
    fields
      .map((field) => field.name.trim())
      .filter(Boolean)
      .filter((name, index, list) => list.findIndex((item) => item.toLocaleLowerCase() === name.toLocaleLowerCase()) !== index),
  ));

  if (duplicateNames.length > 0) {
    issues.push(`字段名重复：${duplicateNames.join('、')}。`);
  }

  const enumWithoutValues = fields.filter((field) => field.strategy === 'enum_pick' && toArrayValue(field.strategyConfig.values).length === 0);
  if (enumWithoutValues.length > 0) {
    issues.push(`存在 ${enumWithoutValues.length} 个“枚举选择”字段未配置枚举值。`);
  }

  const dateRangeIncomplete = fields.filter((field) => (
    field.strategy === 'date_range'
    && (!toStringValue(field.strategyConfig.from) || !toStringValue(field.strategyConfig.to))
  ));
  if (dateRangeIncomplete.length > 0) {
    issues.push(`存在 ${dateRangeIncomplete.length} 个“日期区间”字段缺少开始或结束日期。`);
  }

  return issues;
};

const getDefaultStrategyConfig = (strategy: FieldRule['strategy']): Record<string, unknown> => {
  if (strategy === 'name') {
    return { category: 'custom', gender: 'any', world: 'any' };
  }

  if (strategy === 'faker') {
    return { subtype: 'address' };
  }

  if (strategy === 'random_int') {
    return { min: 0, max: 100 };
  }

  if (strategy === 'random_decimal') {
    return { min: 0, max: 100, precision: 2 };
  }

  if (strategy === 'enum_pick') {
    return { values: ['值1', '值2'] };
  }

  if (strategy === 'date_range') {
    return { from: '2026-01-01', to: '2026-01-31' };
  }

  if (strategy === 'sequence') {
    return { prefix: '', start: 1 };
  }

  if (strategy === 'chinese_seq_text') {
    return { template: '第[n]个人' };
  }

  if (strategy === 'expression') {
    return { template: '(n+1)*2' };
  }

  if (strategy === 'fixed_digit') {
    return { digits: 4 };
  }

  if (strategy === 'boolean') {
    return { probability: 50 };
  }

  return {};
};

const FIELD_TYPE_OPTIONS = [
  { label: '字符串', value: 'string' },
  { label: '数字', value: 'number' },
  { label: '布尔', value: 'boolean' },
] satisfies Array<{ label: string; value: FieldRule['type'] }>;

const FIELD_STRATEGY_OPTIONS = [
  { label: '姓名生成', value: 'name' },
  { label: 'Faker 数据', value: 'faker' },
  { label: '随机整数', value: 'random_int' },
  { label: '固定位整数', value: 'fixed_digit' },
  { label: '随机小数', value: 'random_decimal' },
  { label: '枚举选择', value: 'enum_pick' },
  { label: '日期区间', value: 'date_range' },
  { label: '序列', value: 'sequence' },
  { label: '自定义文本', value: 'chinese_seq_text' },
  { label: '表达式', value: 'expression' },
  { label: '布尔', value: 'boolean' },
] satisfies Array<{ label: string; value: FieldRule['strategy'] }>;

const FAKER_SUBTYPE_OPTIONS = [
  { label: '地址', value: 'address' },
  { label: '手机号', value: 'mobile' },
  { label: '身份证号', value: 'id_card' },
  { label: '车牌号', value: 'license_plate' },
];

const NAME_CATEGORY_OPTIONS = [
  { label: '自定义', value: 'custom' },
  { label: '虚拟世界', value: 'world' },
];

const NAME_SOURCE_OPTIONS = [
  { label: '自定义', value: 'custom' },
  { label: '四大名著', value: 'world_all' },
  { label: '西游记', value: 'world_西游记' },
  { label: '三国演义', value: 'world_三国演义' },
  { label: '水浒传', value: 'world_水浒传' },
  { label: '红楼梦', value: 'world_红楼梦' },
];

const NAME_GENDER_OPTIONS = [
  { label: '不限', value: 'any' },
  { label: '男', value: 'male' },
  { label: '女', value: 'female' },
];

const KEY_CONSTRAINT_TYPE_OPTIONS = [
  { label: '主键', value: 'primary' },
  { label: '唯一键', value: 'unique' },
  { label: '索引', value: 'index' },
] satisfies Array<{ label: string; value: KeyConstraint['type'] }>;

const getUpdateMasterTable = (
  desktopApi: Window['desktopApi'],
): Window['desktopApi']['updateMasterTable'] | null => {
  const updateMasterTable = (desktopApi as Window['desktopApi'] & {
    updateMasterTable?: Window['desktopApi']['updateMasterTable'];
  }).updateMasterTable;

  return typeof updateMasterTable === 'function' ? updateMasterTable : null;
};

const normalizeMasterTableForEditor = (table: MasterTable): MasterTable => {
  return {
    ...table,
    fields: table.fields.map(normalizeFieldRuleForEditor),
  };
};

const normalizeFieldRuleForEditor = (field: FieldRule): FieldRule => {
  if (field.strategy === 'mock') {
    const provider = toStringValue(field.strategyConfig.provider);

    if (provider === 'name') {
      return {
        ...field,
        strategy: 'name',
        strategyConfig: getDefaultStrategyConfig('name'),
      };
    }

    if (provider === 'phone') {
      return {
        ...field,
        strategy: 'faker',
        strategyConfig: { subtype: 'mobile' },
      };
    }

    if (provider === 'idCard') {
      return {
        ...field,
        strategy: 'faker',
        strategyConfig: { subtype: 'id_card' },
      };
    }

    if (provider === 'address') {
      return {
        ...field,
        strategy: 'faker',
        strategyConfig: { subtype: 'address' },
      };
    }

    return {
      ...field,
      strategy: 'faker',
      strategyConfig: { subtype: 'address' },
    };
  }

  if (field.strategy === 'random') {
    const values = toArrayValue(field.strategyConfig.values);
    const decimals = toNumberValue((field.strategyConfig as Record<string, unknown>).decimals);
    const precision = toNumberValue(field.strategyConfig.precision);

    if (values.length > 0) {
      return {
        ...field,
        strategy: 'enum_pick',
        strategyConfig: { values },
      };
    }

    if (decimals !== null || precision !== null) {
      return {
        ...field,
        strategy: 'random_decimal',
        strategyConfig: {
          min: toNumberValue(field.strategyConfig.min) ?? 0,
          max: toNumberValue(field.strategyConfig.max) ?? 100,
          precision: precision ?? decimals ?? 2,
        },
      };
    }

    return {
      ...field,
      strategy: 'random_int',
      strategyConfig: {
        min: toNumberValue(field.strategyConfig.min) ?? 0,
        max: toNumberValue(field.strategyConfig.max) ?? 100,
      },
    };
  }

  const { _enumRaw, ...cleanConfig } = field.strategyConfig;
  return { ...field, strategyConfig: cleanConfig };
};

const STRATEGIES_BY_TYPE: Record<FieldRule['type'], FieldRule['strategy'][]> = {
  string: ['name', 'faker', 'enum_pick', 'date_range', 'sequence', 'chinese_seq_text'],
  number: ['random_int', 'fixed_digit', 'random_decimal', 'expression'],
  boolean: ['boolean'],
};

const getFieldStrategyOptions = (type: FieldRule['type'], currentStrategy: FieldRule['strategy']) => {
  const allowed = STRATEGIES_BY_TYPE[type] || [];
  const baseOptions = FIELD_STRATEGY_OPTIONS.filter((opt) => allowed.includes(opt.value));

  if (baseOptions.some((option) => option.value === currentStrategy)) {
    return baseOptions;
  }

  return [
    ...baseOptions,
    {
      label: getLegacyStrategyLabel(currentStrategy),
      value: currentStrategy,
    },
  ];
};

const getLegacyStrategyLabel = (strategy: FieldRule['strategy']): string => {
  if (strategy === 'reference') {
    return '引用（旧配置）';
  }

  if (strategy === 'mock') {
    return '旧 Mock 配置';
  }

  if (strategy === 'random') {
    return '旧 Random 配置';
  }

  return '旧配置';
};
