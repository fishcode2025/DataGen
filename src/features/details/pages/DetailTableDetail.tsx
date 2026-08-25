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
  Modal,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
  Spin,
} from 'antd';
import {
  ArrowDownOutlined,
  ArrowLeftOutlined,
  ArrowUpOutlined,
  CheckCircleOutlined,
  CheckOutlined,
  DeleteOutlined,
  DeploymentUnitOutlined,
  EditOutlined,
  EyeOutlined,
  LinkOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import { getErrorMessage } from '@/utils/error';
import { ContentSection } from '@/components/page/ContentSection';
import type {
  DetailTable,
  DetailTableReference,
  FieldRule,
  MasterTable,
  ReferenceFieldMapping,
  ReferenceSlot,
} from '@/types/models';

interface DetailTableDetailProps {
  projectId: string;
  tableId: string;
  onBack: () => void;
  onPreview: () => void;
}

export const DetailTableDetail = ({ projectId, tableId, onBack, onPreview }: DetailTableDetailProps) => {
  const [isPreviewModalOpen, setIsPreviewModalOpen] = useState(false);
  const [table, setTable] = useState<DetailTable | null>(null);
  const [draftTable, setDraftTable] = useState<DetailTable | null>(null);
  const [masterTables, setMasterTables] = useState<MasterTable[]>([]);
  const [previewSnapshot, setPreviewSnapshot] = useState<DetailPreviewSnapshot | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editingField, setEditingField] = useState<'name' | 'description' | null>(null);
  const [inlineValue, setInlineValue] = useState('');

  useEffect(() => {
    let isDisposed = false;

    const loadTable = async () => {
      setIsLoading(true);
      setLoadError(null);

      try {
        const [nextTable, nextMasterTables] = await Promise.all([
          window.desktopApi.getDetailTable(projectId, tableId),
          window.desktopApi.listMasterTables(projectId),
        ]);

        if (!isDisposed) {
          const normalizedTable = normalizeDetailTableForEditor(nextTable);
          setTable(normalizedTable);
          setDraftTable(normalizedTable);
          setMasterTables(nextMasterTables.map(normalizeMasterTableForReference));
        }
      } catch (error) {
        if (!isDisposed) {
          setTable(null);
          setDraftTable(null);
          setMasterTables([]);
          setLoadError(getErrorMessage(error, '明细表加载失败'));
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
        <Empty description={loadError ?? '未找到明细表'} />
      </ContentSection>
    );
  }

  if (!draftTable) {
    return (
      <ContentSection>
        <Empty description="明细表草稿初始化失败" />
      </ContentSection>
    );
  }

  const syncedTable = syncDetailTableReferenceNames(table, masterTables);
  const syncedDraftTable = syncDetailTableReferenceNames(draftTable, masterTables);
  const hasUnsavedChanges = serializeDetailTable(syncedTable) !== serializeDetailTable(syncedDraftTable);
  const validationIssues = validateDetailTableDraft(syncedDraftTable, masterTables);
  const availableMasterTableOptions = masterTables.map((masterTable) => ({
    label: masterTable.name,
    value: masterTable.id,
  }));
  const referenceBindingMap = buildReferenceBindingMap(syncedDraftTable, masterTables);
  const displayFields = syncedDraftTable.fields.map((field) => applyReferenceBindingToField(field, referenceBindingMap.get(field.id)));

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
        <Input value={value} onChange={(event) => updateField(record.id, { name: event.target.value })} />
      ),
    },
    {
      title: '类型',
      dataIndex: 'type',
      key: 'type',
      width: 140,
      render: (value: FieldRule['type'], record: FieldRule) => (
        <Select
          value={value}
          style={{ width: 120 }}
          options={FIELD_TYPE_OPTIONS}
          disabled={isReferenceControlledField(record)}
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
      render: (value: FieldRule['strategy'], record: FieldRule) => (
        <Select
          value={value}
          style={{ width: 160 }}
          options={getFieldStrategyOptions(record.type, value)}
          disabled={isReferenceControlledField(record)}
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
      title: '可空',
      dataIndex: 'nullable',
      key: 'nullable',
      width: 92,
      render: (value: boolean, record: FieldRule) => (
        <Switch size="small" checked={value} onChange={(nextValue) => updateField(record.id, { nullable: nextValue })} />
      ),
    },
    {
      title: '唯一',
      dataIndex: 'unique',
      key: 'unique',
      width: 92,
      render: (value: boolean, record: FieldRule) => (
        <Switch size="small" checked={value} onChange={(nextValue) => updateField(record.id, { unique: nextValue })} />
      ),
    },
    {
      title: '操作',
      key: 'action',
      width: 110,
      render: (_: unknown, record: FieldRule) => (
        <Button danger size="small" icon={<DeleteOutlined />} onClick={() => removeField(record.id)}>
          删除
        </Button>
      ),
    },
  ];

  const handleConvertToReady = () => {
    if (validationIssues.length > 0) {
      message.error(validationIssues[0]);
      return;
    }

    void persistDraft({
      ...draftTable,
      status: 'ready',
    }, '明细表已转为正式表');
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

    const nextDraft: DetailTable = {
      ...draftTable,
      [field]: nextValue,
    };

    void Modal.confirm({
      title: '保存修改？',
      content: `是否保存${field === 'name' ? '明细表名称' : '明细表描述'}的修改？`,
      okText: '保存',
      cancelText: '取消',
      onOk: async () => {
        await persistDraft(nextDraft, field === 'name' ? '明细表名称已保存' : '明细表描述已保存');
      },
    });
  };

  const updateField = (fieldId: string, patch: Partial<FieldRule>) => {
    setDraftTable((currentTable) => {
      if (!currentTable) {
        return currentTable;
      }

      const nextFields = currentTable.fields.map((field) => (field.id === fieldId ? { ...field, ...patch } : field));
      const fieldNameMap = new Map(nextFields.map((field) => [field.id, field.name]));

      return {
        ...currentTable,
        fields: nextFields,
        references: currentTable.references.map((reference) => ({
          ...reference,
          slots: reference.slots.map((slot) => ({
            ...slot,
            fieldMappings: slot.fieldMappings.map((mapping) => ({
              ...mapping,
              detailFieldName: fieldNameMap.get(mapping.detailFieldId) ?? mapping.detailFieldName,
            })),
          })),
        })),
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
            strategy: 'faker',
            strategyConfig: getDefaultStrategyConfig('faker'),
            nullable: true,
            unique: false,
            order: currentTable.fields.length + 1,
          },
        ],
      };
    });
  };

  const removeField = (fieldId: string) => {
    const field = draftTable?.fields.find((f) => f.id === fieldId);
    Modal.confirm({
      title: '确认删除字段',
      content: `确定要删除字段"${field?.name ?? ''}"吗？该操作不可撤销。`,
      okText: '删除',
      okType: 'danger',
      cancelText: '取消',
      style: { top: 280 },
      onOk: () => {
        setDraftTable((currentTable) => {
          if (!currentTable) {
            return currentTable;
          }

          return {
            ...currentTable,
            fields: currentTable.fields
              .filter((f) => f.id !== fieldId)
              .map((f, index) => ({ ...f, order: index + 1 })),
            references: currentTable.references.map((reference) => ({
              ...reference,
              slots: reference.slots.map((slot) => ({
                ...slot,
                fieldMappings: slot.fieldMappings.filter((mapping) => mapping.detailFieldId !== fieldId),
              })),
            })),
          };
        });
      },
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

  const addReference = () => {
    setDraftTable((currentTable) => {
      if (!currentTable) {
        return currentTable;
      }

      const usedMasterIds = new Set(currentTable.references.map((reference) => reference.masterTableId));
      const nextMaster = masterTables.find((masterTable) => !usedMasterIds.has(masterTable.id));
      if (!nextMaster) {
        message.warning('没有可新增的主表引用，请先创建主表或调整现有引用。');
        return currentTable;
      }

      return {
        ...currentTable,
        references: [...currentTable.references, buildDefaultReference(nextMaster, currentTable.fields)],
      };
    });
  };

  const removeReference = (referenceIndex: number) => {
    setDraftTable((currentTable) => {
      if (!currentTable) {
        return currentTable;
      }

      return {
        ...currentTable,
        references: currentTable.references.filter((_, index) => index !== referenceIndex),
      };
    });
  };

  const updateReferenceMaster = (referenceIndex: number, masterTableId: string) => {
    setDraftTable((currentTable) => {
      if (!currentTable) {
        return currentTable;
      }

      const masterTable = masterTables.find((item) => item.id === masterTableId);
      if (!masterTable) {
        return currentTable;
      }

      return {
        ...currentTable,
        references: currentTable.references.map((reference, index) => {
          if (index !== referenceIndex) {
            return reference;
          }

          const masterFieldOptions = masterTable.fields;

          return {
            ...reference,
            masterTableId: masterTable.id,
            masterTableName: masterTable.name,
            slots: reference.slots.map((slot) => ({
              ...slot,
              fieldMappings: slot.fieldMappings.map((mapping) => {
                const nextMasterField = masterFieldOptions.find((field) => field.id === mapping.masterFieldId) ?? masterFieldOptions[0];
                return {
                  ...mapping,
                  masterFieldId: nextMasterField?.id ?? '',
                  masterFieldName: nextMasterField?.name ?? '',
                };
              }),
            })),
          };
        }),
      };
    });
  };

  const updateReferenceSlotCount = (referenceIndex: number, slotCount: number) => {
    setDraftTable((currentTable) => {
      if (!currentTable) {
        return currentTable;
      }

      return {
        ...currentTable,
        references: currentTable.references.map((reference, index) => {
          if (index !== referenceIndex) {
            return reference;
          }

          const nextSlotCount = Math.min(5, Math.max(1, slotCount));
          const nextSlots = [...reference.slots];
          while (nextSlots.length < nextSlotCount) {
            nextSlots.push(buildDefaultSlot(reference.masterTableId, masterTables, currentTable.fields, nextSlots.length + 1));
          }

          return {
            ...reference,
            excludeSelfAssociation: nextSlotCount > 1 ? reference.excludeSelfAssociation : undefined,
            slots: nextSlots.slice(0, nextSlotCount),
          };
        }),
      };
    });
  };

  const updateReferenceExcludeSelfAssociation = (referenceIndex: number, checked: boolean) => {
    setDraftTable((currentTable) => {
      if (!currentTable) {
        return currentTable;
      }

      return {
        ...currentTable,
        references: currentTable.references.map((reference, index) => (
          index === referenceIndex
            ? { ...reference, excludeSelfAssociation: checked ? true : undefined }
            : reference
        )),
      };
    });
  };

  const removeSlot = (referenceIndex: number, slotIndex: number) => {
    setDraftTable((currentTable) => {
      if (!currentTable) {
        return currentTable;
      }

      return {
        ...currentTable,
        references: currentTable.references.map((reference, index) => {
          if (index !== referenceIndex) {
            return reference;
          }

          const nextSlots = reference.slots.filter((_, i) => i !== slotIndex);
          return {
            ...reference,
            excludeSelfAssociation: nextSlots.length > 1 ? reference.excludeSelfAssociation : undefined,
            slots: nextSlots,
          };
        }),
      };
    });
  };

  const updateSlot = (referenceIndex: number, slotIndex: number, patch: Partial<ReferenceSlot>) => {
    setDraftTable((currentTable) => {
      if (!currentTable) {
        return currentTable;
      }

      return {
        ...currentTable,
        references: currentTable.references.map((reference, currentReferenceIndex) => ({
          ...reference,
          slots: reference.slots.map((slot, currentSlotIndex) => (
            currentReferenceIndex === referenceIndex && currentSlotIndex === slotIndex
              ? { ...slot, ...patch }
              : slot
          )),
        })),
      };
    });
  };

  const addFieldMapping = (referenceIndex: number, slotIndex: number) => {
    setDraftTable((currentTable) => {
      if (!currentTable) {
        return currentTable;
      }

      const reference = currentTable.references[referenceIndex];
      if (!reference) {
        return currentTable;
      }

      const masterTable = masterTables.find((item) => item.id === reference.masterTableId);
      const availableDetailFields = getAvailableDetailFields(currentTable, referenceIndex, slotIndex);
      const detailField = availableDetailFields[0];
      const masterField = masterTable?.fields[0];

      if (!detailField || !masterField) {
        message.warning('请先准备可映射的明细字段和主表字段。');
        return currentTable;
      }

      return {
        ...currentTable,
        references: currentTable.references.map((currentReference, currentReferenceIndex) => ({
          ...currentReference,
          slots: currentReference.slots.map((slot, currentSlotIndex) => (
            currentReferenceIndex === referenceIndex && currentSlotIndex === slotIndex
              ? {
                  ...slot,
                  fieldMappings: [
                    ...slot.fieldMappings,
                    {
                      detailFieldId: detailField.id,
                      detailFieldName: detailField.name,
                      masterFieldId: masterField.id,
                      masterFieldName: masterField.name,
                    },
                  ],
                }
              : slot
          )),
        })),
      };
    });
  };

  const updateFieldMapping = (
    referenceIndex: number,
    slotIndex: number,
    mappingIndex: number,
    patch: Partial<ReferenceFieldMapping>,
  ) => {
    setDraftTable((currentTable) => {
      if (!currentTable) {
        return currentTable;
      }

      const reference = currentTable.references[referenceIndex];
      const masterTable = masterTables.find((item) => item.id === reference?.masterTableId);

      return {
        ...currentTable,
        references: currentTable.references.map((currentReference, currentReferenceIndex) => ({
          ...currentReference,
          slots: currentReference.slots.map((slot, currentSlotIndex) => ({
            ...slot,
            fieldMappings: slot.fieldMappings.map((mapping, currentMappingIndex) => {
              if (
                currentReferenceIndex !== referenceIndex
                || currentSlotIndex !== slotIndex
                || currentMappingIndex !== mappingIndex
              ) {
                return mapping;
              }

              const nextDetailFieldId = patch.detailFieldId ?? mapping.detailFieldId;
              const nextMasterFieldId = patch.masterFieldId ?? mapping.masterFieldId;
              const detailField = currentTable.fields.find((field) => field.id === nextDetailFieldId);
              const masterField = masterTable?.fields.find((field) => field.id === nextMasterFieldId);

              return {
                detailFieldId: nextDetailFieldId,
                detailFieldName: detailField?.name ?? patch.detailFieldName ?? mapping.detailFieldName,
                masterFieldId: nextMasterFieldId,
                masterFieldName: masterField?.name ?? patch.masterFieldName ?? mapping.masterFieldName,
              };
            }),
          })),
        })),
      };
    });
  };

  const removeFieldMapping = (referenceIndex: number, slotIndex: number, mappingIndex: number) => {
    const currentTable = draftTable;
    const mapping = currentTable?.references[referenceIndex]?.slots[slotIndex]?.fieldMappings[mappingIndex];
    Modal.confirm({
      title: '确认删除映射',
      content: `确定要删除"${mapping?.detailFieldName ?? ''} ↔ ${mapping?.masterFieldName ?? ''}"的字段映射吗？`,
      okText: '删除',
      okType: 'danger',
      cancelText: '取消',
      style: { top: 280 },
      onOk: () => {
        setDraftTable((table) => {
          if (!table) {
            return table;
          }

          return {
            ...table,
            references: table.references.map((currentReference, currentReferenceIndex) => ({
              ...currentReference,
              slots: currentReference.slots.map((slot, currentSlotIndex) => (
                currentReferenceIndex === referenceIndex && currentSlotIndex === slotIndex
                  ? {
                      ...slot,
                      fieldMappings: slot.fieldMappings.filter((_, currentMappingIndex) => currentMappingIndex !== mappingIndex),
                    }
                  : slot
              )),
            })),
          };
        });
      },
    });
  };

  const resetDraft = () => {
    setDraftTable(table);
  };

  const handleSave = () => {
    void persistDraft(draftTable, '明细表配置已保存');
  };

  const openPreviewModal = async () => {
    onPreview();
    setIsPreviewModalOpen(true);
    setIsPreviewLoading(true);
    setPreviewError(null);

    try {
      const nextPreviewSnapshot = await buildDetailPreviewSnapshot(syncedDraftTable, masterTables, window.desktopApi);
      setPreviewSnapshot(nextPreviewSnapshot);
    } catch (error) {
      setPreviewSnapshot(null);
      setPreviewError(getErrorMessage(error, '单条预览生成失败'));
    } finally {
      setIsPreviewLoading(false);
    }
  };

  async function persistDraft(nextDraft: DetailTable, successMessage: string): Promise<void> {
    setIsSaving(true);

    try {
      const updateDetailTable = getUpdateDetailTable(window.desktopApi);
      if (!updateDetailTable) {
        throw new Error('当前桌面桥接未包含 updateDetailTable，请重启应用后重试保存。');
      }

      const normalizedDraft = syncDetailTableReferenceNames(normalizeDetailTableForEditor(nextDraft), masterTables);
      const savedTable = normalizeDetailTableForEditor(await updateDetailTable({
        projectId,
        tableId: normalizedDraft.id,
        name: normalizedDraft.name,
        description: normalizedDraft.description,
        status: normalizedDraft.status,
        fields: normalizedDraft.fields,
        references: normalizedDraft.references,
      }));

      setTable(savedTable);
      setDraftTable(savedTable);
      message.success(successMessage);
    } catch (error) {
      message.error(getErrorMessage(error, '明细表保存失败'));
    } finally {
      setIsSaving(false);
    }
  }

  const renderStrategyConfigEditor = (field: FieldRule) => {
    if (field.strategy === 'name') {
      return (
        <Space wrap>
          <Select
            value={toStringValue(field.strategyConfig.category) || 'custom'}
            style={{ width: 120 }}
            options={NAME_CATEGORY_OPTIONS}
            onChange={(value) => updateFieldStrategyConfig(field.id, { category: value })}
          />
          <Select
            value={toStringValue(field.strategyConfig.gender) || 'any'}
            style={{ width: 120 }}
            options={NAME_GENDER_OPTIONS}
            onChange={(value) => updateFieldStrategyConfig(field.id, { gender: value })}
          />
          <Select
            value={toStringValue(field.strategyConfig.world) || 'any'}
            style={{ width: 120 }}
            options={NAME_WORLD_OPTIONS}
            onChange={(value) => updateFieldStrategyConfig(field.id, { world: value })}
          />
          <InputNumber
            min={1}
            max={20}
            placeholder="长度"
            value={toNumberValue(field.strategyConfig.length)}
            onChange={(value) => updateFieldStrategyConfig(field.id, { length: value ?? undefined })}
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
            placeholder="位数"
            min={1}
            max={15}
            value={toNumberValue(field.strategyConfig.digits) ?? 4}
            onChange={(value) => updateFieldStrategyConfig(field.id, { digits: value ?? 4 })}
          />
          <Typography.Text type="secondary">位</Typography.Text>
        </Space>
      );
    }

    if (field.strategy === 'random_int') {
      return (
        <Space wrap>
          <InputNumber
            placeholder="最小值"
            value={toNumberValue(field.strategyConfig.min)}
            onChange={(value) => updateFieldStrategyConfig(field.id, { min: value ?? 0 })}
          />
          <InputNumber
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
            placeholder="最小值"
            value={toNumberValue(field.strategyConfig.min)}
            onChange={(value) => updateFieldStrategyConfig(field.id, { min: value ?? 0 })}
          />
          <InputNumber
            placeholder="最大值"
            value={toNumberValue(field.strategyConfig.max)}
            onChange={(value) => updateFieldStrategyConfig(field.id, { max: value ?? 0 })}
          />
          <InputNumber
            min={0}
            max={8}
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
          value={toArrayValue(field.strategyConfig.values).join(',')}
          onChange={(event) => updateFieldStrategyConfig(field.id, { values: splitCsv(event.target.value) })}
        />
      );
    }

    if (field.strategy === 'date_range') {
      return (
        <Space wrap>
          <Input
            placeholder="开始日期 YYYY-MM-DD"
            value={toStringValue(field.strategyConfig.from)}
            onChange={(event) => updateFieldStrategyConfig(field.id, { from: event.target.value })}
          />
          <Input
            placeholder="结束日期 YYYY-MM-DD"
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
            value={toStringValue(field.strategyConfig.prefix)}
            onChange={(event) => updateFieldStrategyConfig(field.id, { prefix: event.target.value })}
          />
          <InputNumber
            placeholder="起始值"
            value={toNumberValue(field.strategyConfig.start)}
            onChange={(value) => updateFieldStrategyConfig(field.id, { start: value ?? 1 })}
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

    if (field.strategy === 'reference') {
      const referencePath = toStringValue(field.strategyConfig.referencePath);
      return <Typography.Text type="secondary">{referencePath || '该字段由下方引用配置区维护'}</Typography.Text>;
    }

    return <Typography.Text type="secondary">当前策略暂无额外参数</Typography.Text>;
  };

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <ContentSection
        title={
          <Space align="center" size={8}>
            <DeploymentUnitOutlined style={{ color: '#7170ff' }} />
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
                {syncedDraftTable.name}
              </span>
            )}
            <Button size="small" icon={<EditOutlined />} onClick={() => openInlineEditor('name')} />
          </Space>
        }
        description="明细表定义事实记录结构，以及它与主表之间的槽位映射关系。"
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
              <Button icon={<EyeOutlined />} onClick={openPreviewModal}>
                预览 1 条
              </Button>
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
                  title: '确认删除明细表',
                  content: `确定要删除明细表"${syncedDraftTable.name}"吗？该操作不可撤销。`,
                  okText: '确认删除',
                  okType: 'danger',
                  cancelText: '取消',
                  onOk: async () => {
                    await window.desktopApi.deleteDetailTable(projectId, tableId);
                    message.success('明细表已删除');
                    onBack();
                  },
                });
              }}
            >
              删除明细表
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
              <Tag color={syncedDraftTable.status === 'ready' ? 'success' : 'warning'}>
                {syncedDraftTable.status === 'ready' ? '就绪' : '草稿'}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label="字段数">{syncedDraftTable.fields.length} 个</Descriptions.Item>
            <Descriptions.Item label="引用主表数">{syncedDraftTable.references.length} 个</Descriptions.Item>
            <Descriptions.Item label="来源类型">
              <Tag color={syncedDraftTable.sourceId ? 'blue' : 'default'}>{syncedDraftTable.sourceId ? 'Excel 派生' : '手工创建'}</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="最后更新">
              {syncedDraftTable.updatedAt ? new Date(syncedDraftTable.updatedAt).toLocaleString('zh-CN') : '-'}
            </Descriptions.Item>
          </Descriptions>
        </Space>
      </ContentSection>

      <ContentSection
        title="引用配置"
        description="每个主表引用都可以拆成多个槽位；同槽位下的字段映射会共用同一条主记录。"
        extra={
          <Button icon={<PlusOutlined />} onClick={addReference} disabled={availableMasterTableOptions.length === 0}>
            新增主表引用
          </Button>
        }
      >
        {availableMasterTableOptions.length === 0 && (
          <Alert
            type="warning"
            showIcon
            message="当前项目还没有主表"
            description="请先在主表页创建至少一张主表，再回到这里配置明细表引用。"
            style={{ marginBottom: 16 }}
          />
        )}

        {syncedDraftTable.references.length > 0 ? (
          syncedDraftTable.references.map((ref, referenceIndex) => {
            const selectedMasterTable = masterTables.find((masterTable) => masterTable.id === ref.masterTableId);
            const selectableMasterTableOptions = availableMasterTableOptions.map((option) => ({
              ...option,
              disabled: syncedDraftTable.references.some((currentReference, currentIndex) => currentIndex !== referenceIndex && currentReference.masterTableId === option.value),
            }));

            return (
            <Card
              key={`${ref.masterTableId}-${referenceIndex}`}
              size="small"
              style={{ marginBottom: 16 }}
              title={
                <Space>
                  <LinkOutlined />
                  <Select
                    value={ref.masterTableId}
                    style={{ width: 240 }}
                    options={selectableMasterTableOptions}
                    onChange={(value) => updateReferenceMaster(referenceIndex, value)}
                  />
                </Space>
              }
              extra={
                <Space>
                  <InputNumber
                    min={1}
                    max={2}
                    value={ref.slots.length}
                    onChange={(value) => updateReferenceSlotCount(referenceIndex, value ?? 1)}
                  />
                  <Tag color="blue">槽位 {ref.slots.length} 个</Tag>
                  <Button
                    danger
                    size="small"
                    icon={<DeleteOutlined />}
                    onClick={() => {
                      Modal.confirm({
                        title: '确认删除',
                        content: `确定要删除引用"${ref.masterTableName}"吗？`,
                        okText: '删除',
                        okType: 'danger',
                        cancelText: '取消',
                        style: { top: 280 },
                        onOk: () => removeReference(referenceIndex),
                      });
                    }}
                  >
                    删除引用
                  </Button>
                </Space>
              }
            >
              <Space direction="vertical" style={{ width: '100%' }}>
                <Typography.Text type="secondary">当前引用主表：{ref.masterTableName}</Typography.Text>
                {ref.slots.length > 1 && (
                  <Space>
                    <Switch
                      size="small"
                      checked={ref.excludeSelfAssociation === true}
                      onChange={(checked) => updateReferenceExcludeSelfAssociation(referenceIndex, checked)}
                    />
                    <span>排除自关联</span>
                  </Space>
                )}
                {ref.slots.map((slot, slotIndex) => (
                  <Card key={`${ref.masterTableId}-${slot.slotKey}`} type="inner" title={
                    <Space>
                      <Tag color="purple">{slot.slotKey}</Tag>
                      <Input
                        value={slot.slotLabel}
                        placeholder="槽位名称"
                        onChange={(event) => updateSlot(referenceIndex, slotIndex, { slotLabel: event.target.value })}
                        style={{ width: 220 }}
                      />
                    </Space>
                  } extra={
                    <Space>
                      <Button icon={<PlusOutlined />} size="small" onClick={() => addFieldMapping(referenceIndex, slotIndex)}>
                        新增映射
                      </Button>
                      {ref.slots.length > 1 && (
                        <Button
                          danger
                          size="small"
                          icon={<DeleteOutlined />}
                          onClick={() => {
                            Modal.confirm({
                              title: '确认删除槽位',
                              content: `确定要删除槽位"${slot.slotLabel || slot.slotKey}"吗？`,
                              okText: '删除',
                              okType: 'danger',
                              cancelText: '取消',
                              style: { top: 280 },
                              onOk: () => removeSlot(referenceIndex, slotIndex),
                            });
                          }}
                        >
                          删除槽位
                        </Button>
                      )}
                    </Space>
                  }>
                    <Space direction="vertical" style={{ width: '100%' }}>
                      <Space size={24} style={{ width: '100%' }}>
                        <Typography.Text type="secondary" style={{ width: 240 }}>
                          明细表字段
                        </Typography.Text>
                        <Typography.Text type="secondary" style={{ width: 240 }}>
                          引用主表字段
                        </Typography.Text>
                      </Space>
                      {slot.fieldMappings.length > 0 ? (
                        slot.fieldMappings.map((mapping, mappingIndex) => {
                          const detailFieldOptions = getSelectableDetailFieldOptions(
                            syncedDraftTable,
                            referenceIndex,
                            slotIndex,
                            mappingIndex,
                          ).map((field) => ({ label: field.name, value: field.id }));
                          const masterFieldOptions = (selectedMasterTable?.fields ?? []).map((field) => ({
                            label: field.name,
                            value: field.id,
                          }));

                          return (
                            <Space key={`${slot.slotKey}-${mappingIndex}`} wrap style={{ width: '100%' }}>
                              <Select
                                value={mapping.detailFieldId}
                                style={{ width: 240 }}
                                placeholder="选择明细字段"
                                options={detailFieldOptions}
                                onChange={(value) => updateFieldMapping(referenceIndex, slotIndex, mappingIndex, { detailFieldId: value })}
                              />
                              <Select
                                value={mapping.masterFieldId}
                                style={{ width: 240 }}
                                placeholder="选择主表字段"
                                options={masterFieldOptions}
                                onChange={(value) => updateFieldMapping(referenceIndex, slotIndex, mappingIndex, { masterFieldId: value })}
                              />
                              <Button
                                danger
                                size="small"
                                icon={<DeleteOutlined />}
                                onClick={() => removeFieldMapping(referenceIndex, slotIndex, mappingIndex)}
                              >
                                删除映射
                              </Button>
                            </Space>
                          );
                        })
                      ) : (
                        <Typography.Text type="secondary">当前槽位还没有字段映射</Typography.Text>
                      )}
                    </Space>
                  </Card>
                ))}
              </Space>
            </Card>
          )})
        ) : (
          <Typography.Text type="secondary">当前尚未配置主表引用</Typography.Text>
        )}
      </ContentSection>

      <ContentSection
        title="完整性校验"
        description="转为正式表前，明细表需要满足最小结构与引用映射要求。"
      >
        {validationIssues.length > 0 ? (
          <Alert
            type="error"
            showIcon
            message="当前还有未完成的配置"
            description={
              <Space direction="vertical" size={4}>
                {validationIssues.map((issue) => (
                  <Typography.Text key={issue}>{issue}</Typography.Text>
                ))}
              </Space>
            }
          />
        ) : (
          <Alert type="success" showIcon message="校验通过，可转为正式表或保存当前配置。" />
        )}
      </ContentSection>

      <ContentSection
        title="字段规则"
        description="字段规则定义事实数据如何生成，以及哪些列需要唯一或允许为空。"
        extra={
          <Button icon={<PlusOutlined />} onClick={addField}>
            新增字段
          </Button>
        }
      >
        <Table
          columns={fieldColumns}
          dataSource={displayFields}
          rowKey="id"
          pagination={false}
          size="small"
          scroll={{ x: 'max-content' }}
        />
      </ContentSection>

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
          以下是根据字段规则和引用配置生成的单条预览数据（不入库）：
        </Typography.Paragraph>
        {isPreviewLoading ? (
          <div className="coming-soon" style={{ minHeight: 180, placeItems: 'center' }}>
            <Spin size="large" />
          </div>
        ) : previewError ? (
          <Alert type="error" showIcon message={previewError} />
        ) : previewSnapshot ? (
          <Descriptions column={1} bordered size="small">
            {displayFields.map((field) => (
              <Descriptions.Item key={field.id} label={field.name}>
                {formatPreviewValue(previewSnapshot.fieldValues[field.id])}
              </Descriptions.Item>
            ))}
            {syncedDraftTable.references.map((ref) => (
              <Descriptions.Item key={ref.masterTableId} label={`引用: ${ref.masterTableName}`}>
                {ref.slots
                  .map((slot) => `${slot.slotLabel}: ${previewSnapshot.slotSummaries[`${ref.masterTableId}:${slot.slotKey}`] ?? '未配置映射'}`)
                  .join(', ')}
              </Descriptions.Item>
            ))}
          </Descriptions>
        ) : null}
      </Modal>
    </Space>
  );
};



const getUpdateDetailTable = (
  desktopApi: Window['desktopApi'],
): Window['desktopApi']['updateDetailTable'] | null => {
  const updateDetailTable = (desktopApi as Window['desktopApi'] & {
    updateDetailTable?: Window['desktopApi']['updateDetailTable'];
  }).updateDetailTable;

  return typeof updateDetailTable === 'function' ? updateDetailTable : null;
};

const normalizeDetailTableForEditor = (table: DetailTable): DetailTable => {
  const normalizedFields = table.fields.map(normalizeFieldRuleForEditor);
  const fieldNameMap = new Map(normalizedFields.map((field) => [field.id, field.name]));

  return {
    ...table,
    fields: normalizedFields,
    references: table.references.map((reference) => ({
      ...reference,
      slots: reference.slots.map((slot) => ({
        ...slot,
        fieldMappings: slot.fieldMappings.map((mapping) => ({
          ...mapping,
          detailFieldName: fieldNameMap.get(mapping.detailFieldId) ?? mapping.detailFieldName,
        })),
      })),
    })),
  };
};

const syncDetailTableReferenceNames = (table: DetailTable, masterTables: MasterTable[]): DetailTable => {
  if (table.references.length === 0 || masterTables.length === 0) {
    return table;
  }

  const masterTableNameMap = new Map(masterTables.map((masterTable) => [masterTable.id, masterTable.name]));

  return {
    ...table,
    references: table.references.map((reference) => ({
      ...reference,
      masterTableName: masterTableNameMap.get(reference.masterTableId) ?? reference.masterTableName,
    })),
  };
};

const normalizeMasterTableForReference = (table: MasterTable): MasterTable => {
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

  return field;
};

const serializeDetailTable = (table: DetailTable | null): string => {
  if (!table) {
    return 'null';
  }

  return JSON.stringify({
    ...table,
    fields: [...table.fields].sort((left, right) => left.order - right.order),
    references: [...table.references]
      .sort((left, right) => left.masterTableId.localeCompare(right.masterTableId))
      .map((reference) => ({
        ...reference,
        slots: [...reference.slots]
          .sort((left, right) => left.slotKey.localeCompare(right.slotKey))
          .map((slot) => ({
            ...slot,
            fieldMappings: [...slot.fieldMappings].sort((left, right) => left.detailFieldId.localeCompare(right.detailFieldId)),
          })),
      })),
  });
};

const buildDefaultReference = (masterTable: MasterTable, fields: FieldRule[]): DetailTableReference => {
  return {
    masterTableId: masterTable.id,
    masterTableName: masterTable.name,
    slots: [buildDefaultSlot(masterTable.id, [masterTable], fields, 1)],
  };
};

const buildDefaultSlot = (
  masterTableId: string,
  masterTables: MasterTable[],
  fields: FieldRule[],
  slotNumber: number,
): ReferenceSlot => {
  const masterTable = masterTables.find((item) => item.id === masterTableId);
  const detailField = fields[slotNumber - 1] ?? fields[0];
  const masterField = masterTable?.fields[slotNumber - 1] ?? masterTable?.fields[0];

  return {
    slotKey: `slot${slotNumber}`,
    slotLabel: `槽位${slotNumber}`,
    fieldMappings: detailField && masterField
      ? [
          {
            detailFieldId: detailField.id,
            detailFieldName: detailField.name,
            masterFieldId: masterField.id,
            masterFieldName: masterField.name,
          },
        ]
      : [],
  };
};

const getAvailableDetailFields = (
  table: DetailTable,
  referenceIndex: number,
  slotIndex: number,
  mappingIndex?: number,
): FieldRule[] => {
  const usedFieldIds = new Set<string>();

  table.references.forEach((reference, currentReferenceIndex) => {
    reference.slots.forEach((slot, currentSlotIndex) => {
      slot.fieldMappings.forEach((mapping, currentMappingIndex) => {
        if (
          currentReferenceIndex === referenceIndex
          && currentSlotIndex === slotIndex
          && currentMappingIndex === mappingIndex
        ) {
          return;
        }

        usedFieldIds.add(mapping.detailFieldId);
      });
    });
  });

  return table.fields.filter((field) => !usedFieldIds.has(field.id));
};

const getSelectableDetailFieldOptions = (
  table: DetailTable,
  referenceIndex: number,
  slotIndex: number,
  mappingIndex: number,
): FieldRule[] => {
  const currentMapping = table.references[referenceIndex]?.slots[slotIndex]?.fieldMappings[mappingIndex];
  const availableFields = getAvailableDetailFields(table, referenceIndex, slotIndex, mappingIndex);

  if (!currentMapping) {
    return availableFields;
  }

  const currentField = table.fields.find((field) => field.id === currentMapping.detailFieldId);
  if (!currentField) {
    return availableFields;
  }

  return availableFields.some((field) => field.id === currentField.id) ? availableFields : [currentField, ...availableFields];
};

const validateDetailTableDraft = (table: DetailTable, masterTables: MasterTable[]): string[] => {
  const issues: string[] = [];
  const fieldIds = new Set(table.fields.map((field) => field.id));
  const mappedDetailFieldIds = new Set<string>();

  if (table.fields.length === 0) {
    issues.push('至少保留一个字段。');
  }

  table.references.forEach((reference) => {
    if (!reference.masterTableId.trim()) {
      issues.push('存在未选择主表的引用配置。');
      return;
    }

    if (reference.slots.length === 0) {
      issues.push(`引用 ${reference.masterTableName} 至少需要一个槽位。`);
    }

    if (reference.slots.length > 5) {
      issues.push(`引用 ${reference.masterTableName} 最多只能配置 5 个槽位。`);
    }

    const slotKeys = new Set<string>();
    const masterTable = masterTables.find((item) => item.id === reference.masterTableId);
    const masterFieldIds = new Set((masterTable?.fields ?? []).map((field) => field.id));

    reference.slots.forEach((slot) => {
      if (!slot.slotLabel.trim()) {
        issues.push(`引用 ${reference.masterTableName} 存在未命名槽位。`);
      }

      if (slotKeys.has(slot.slotKey)) {
        issues.push(`引用 ${reference.masterTableName} 存在重复槽位标识 ${slot.slotKey}。`);
      }
      slotKeys.add(slot.slotKey);

      if (slot.fieldMappings.length === 0) {
        issues.push(`引用 ${reference.masterTableName} 的槽位 ${slot.slotLabel || slot.slotKey} 尚未配置字段映射。`);
      }

      slot.fieldMappings.forEach((mapping) => {
        if (!fieldIds.has(mapping.detailFieldId)) {
          issues.push(`映射字段 ${mapping.detailFieldName} 已不存在，请重新选择。`);
        }

        if (mappedDetailFieldIds.has(mapping.detailFieldId)) {
          issues.push(`明细字段 ${mapping.detailFieldName} 被重复映射，请保持每个字段只映射一次。`);
        }
        mappedDetailFieldIds.add(mapping.detailFieldId);

        if (!mapping.masterFieldId.trim()) {
          issues.push(`槽位 ${slot.slotLabel || slot.slotKey} 存在未选择主表字段的映射。`);
        }

        if (masterTable && !masterFieldIds.has(mapping.masterFieldId)) {
          issues.push(`主表 ${reference.masterTableName} 中不存在字段 ${mapping.masterFieldName}。`);
        }
      });
    });
  });

  return Array.from(new Set(issues));
};

interface DetailFieldReferenceBinding {
  masterTableId: string;
  masterTableName: string;
  masterFieldId: string;
  masterFieldName: string;
  slotKey: string;
  slotLabel: string;
  masterField?: FieldRule;
}

const buildReferenceBindingMap = (
  table: DetailTable,
  masterTables: MasterTable[],
): Map<string, DetailFieldReferenceBinding> => {
  const bindingMap = new Map<string, DetailFieldReferenceBinding>();

  for (const reference of table.references) {
    const masterTable = masterTables.find((item) => item.id === reference.masterTableId);

    for (const slot of reference.slots) {
      for (const mapping of slot.fieldMappings) {
        bindingMap.set(mapping.detailFieldId, {
          masterTableId: reference.masterTableId,
          masterTableName: reference.masterTableName,
          masterFieldId: mapping.masterFieldId,
          masterFieldName: mapping.masterFieldName,
          slotKey: slot.slotKey,
          slotLabel: slot.slotLabel,
          masterField: masterTable?.fields.find((field) => field.id === mapping.masterFieldId),
        });
      }
    }
  }

  return bindingMap;
};

const applyReferenceBindingToField = (
  field: FieldRule,
  binding?: DetailFieldReferenceBinding,
): FieldRule => {
  if (!binding) {
    return field;
  }

  return {
    ...field,
    strategy: 'reference',
    strategyConfig: {
      ...field.strategyConfig,
      referencePath: `${binding.masterTableName}.${binding.masterFieldName}`,
      masterTableId: binding.masterTableId,
      masterTableName: binding.masterTableName,
      masterFieldId: binding.masterFieldId,
      masterFieldName: binding.masterFieldName,
      slotKey: binding.slotKey,
      slotLabel: binding.slotLabel,
    },
  };
};

const isReferenceControlledField = (field: FieldRule): boolean => {
  return field.strategy === 'reference' && Boolean(toStringValue(field.strategyConfig.referencePath));
};

interface DetailPreviewSnapshot {
  fieldValues: Record<string, unknown>;
  slotSummaries: Record<string, string>;
}

const buildDetailPreviewSnapshot = async (
  table: DetailTable,
  masterTables: MasterTable[],
  desktopApi: Window['desktopApi'],
): Promise<DetailPreviewSnapshot> => {
  const fieldValues: Record<string, unknown> = {};
  const slotSummaries: Record<string, string> = {};
  const mappedFieldIds = new Set<string>();

  for (const reference of table.references) {
    const masterTable = masterTables.find((item) => item.id === reference.masterTableId);

    for (const slot of reference.slots) {
      const slotRow = masterTable
        ? await desktopApi.previewMasterTableRecord({
            fields: masterTable.fields,
            keyConstraints: masterTable.keyConstraints,
          })
        : null;
      const slotSummaryParts: string[] = [];

      for (const mapping of slot.fieldMappings) {
        const value = slotRow?.values[mapping.masterFieldId];
        fieldValues[mapping.detailFieldId] = value;
        mappedFieldIds.add(mapping.detailFieldId);
        slotSummaryParts.push(`${mapping.masterFieldName}: ${formatPreviewValue(value)}`);
      }

      slotSummaries[`${reference.masterTableId}:${slot.slotKey}`] = slotSummaryParts.join('，');
    }
  }

  const ownFields = table.fields.filter((field) => !mappedFieldIds.has(field.id));
  const ownFieldPreview = ownFields.length > 0
    ? await desktopApi.previewMasterTableRecord({
        fields: ownFields,
        keyConstraints: [],
      })
    : null;

  for (const field of table.fields) {
    if (mappedFieldIds.has(field.id)) {
      continue;
    }

    fieldValues[field.id] = ownFieldPreview?.values[field.id];
  }

  return {
    fieldValues,
    slotSummaries,
  };
};

const formatPreviewValue = (value: unknown): string => {
  if (typeof value === 'string') {
    return value || '-';
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (value === null || value === undefined) {
    return '-';
  }

  return JSON.stringify(value);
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

  if (strategy === 'fixed_digit') {
    return { digits: 4 };
  }

  if (strategy === 'boolean') {
    return { probability: 50 };
  }

  return {};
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
  if (strategy === 'mock') {
    return '旧 Mock 配置';
  }

  if (strategy === 'random') {
    return '旧 Random 配置';
  }

  return '旧配置';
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
  { label: '引用主表', value: 'reference' },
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

const NAME_GENDER_OPTIONS = [
  { label: '不限', value: 'any' },
  { label: '男', value: 'male' },
  { label: '女', value: 'female' },
];

const NAME_WORLD_OPTIONS = [
  { label: '不限', value: 'any' },
  { label: '西游记', value: '西游记' },
  { label: '三国演义', value: '三国演义' },
  { label: '水浒传', value: '水浒传' },
  { label: '红楼梦', value: '红楼梦' },
];
