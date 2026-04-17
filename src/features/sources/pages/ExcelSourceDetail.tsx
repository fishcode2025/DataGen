import { useEffect, useState } from 'react';
import {
  Button,
  Descriptions,
  Empty,
  Result,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
} from 'antd';
import {
  ArrowLeftOutlined,
  FileExcelOutlined,
  DatabaseOutlined,
  DeploymentUnitOutlined,
} from '@ant-design/icons';
import { ContentSection } from '@/components/page/ContentSection';
import type { DetailTable, ExcelSource, ExcelSheet, MasterTable } from '@/types/models';

interface ExcelSourceDetailProps {
  projectId: string;
  sourceId: string;
  refreshKey?: number;
  onBack: () => void;
  onDeriveMaster: (sourceId: string, sheetId: string) => void;
  onDeriveDetail: (sourceId: string, sheetId: string) => void;
}

export const ExcelSourceDetail = ({
  projectId,
  sourceId,
  refreshKey = 0,
  onBack,
  onDeriveMaster,
  onDeriveDetail,
}: ExcelSourceDetailProps) => {
  const [source, setSource] = useState<ExcelSourceWithDerivedStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let isDisposed = false;

    const loadSource = async () => {
      setIsLoading(true);
      setLoadError(null);

      try {
        const [nextSource, masterTables, detailTables] = await Promise.all([
          window.desktopApi.getExcelSource(projectId, sourceId),
          window.desktopApi.listMasterTables(projectId),
          window.desktopApi.listDetailTables(projectId),
        ]);

        if (!isDisposed) {
          setSource(attachDerivedStatus(nextSource, masterTables, detailTables));
        }
      } catch (error) {
        if (!isDisposed) {
          setSource(null);
          setLoadError(getErrorMessage(error, 'Excel 来源加载失败'));
        }
      } finally {
        if (!isDisposed) {
          setIsLoading(false);
        }
      }
    };

    void loadSource();

    return () => {
      isDisposed = true;
    };
  }, [projectId, refreshKey, sourceId]);

  if (isLoading) {
    return (
      <ContentSection>
        <div className="coming-soon" style={{ minHeight: 240, placeItems: 'center' }}>
          <Spin size="large" />
        </div>
      </ContentSection>
    );
  }

  if (!source || loadError) {
    return (
      <ContentSection>
        <Result
          status="404"
          title="未找到来源档案"
          subTitle={loadError ?? '该 Excel 来源可能已被删除。'}
          extra={
            <Button icon={<ArrowLeftOutlined />} onClick={onBack}>
              返回列表
            </Button>
          }
        />
      </ContentSection>
    );
  }

  const sheetColumns = [
    {
      title: 'Sheet 名称',
      dataIndex: 'name',
      key: 'name',
    },
    {
      title: '行数',
      dataIndex: 'rowCount',
      key: 'rowCount',
    },
    {
      title: '列数',
      dataIndex: 'columnCount',
      key: 'columnCount',
    },
    {
      title: '表头',
      dataIndex: 'headers',
      key: 'headers',
      render: (headers: string[]) => (
        <Space size={4} wrap>
          {headers.slice(0, 4).map((h, i) => (
            <Tag key={i} style={{ margin: 0 }}>
              {h}
            </Tag>
          ))}
          {headers.length > 4 && <Tag>+{headers.length - 4}</Tag>}
        </Space>
      ),
    },
    {
      title: '结构状态',
      key: 'structureStatus',
      render: (_: unknown, record: ExcelSheetWithDerivedStatus) => (
        <Tag color={record.isDerived ? 'blue' : record.isDuplicateTableDefinition ? 'gold' : 'success'}>
          {record.isDerived ? '已派生' : record.isDuplicateTableDefinition ? '与现有表定义重复' : '新结构'}
        </Tag>
      ),
    },
    {
      title: '操作',
      key: 'action',
      render: (_: unknown, record: { id: string }) => (
        <Space>
          <Button
            size="small"
            icon={<DatabaseOutlined />}
            onClick={() => onDeriveMaster(sourceId, record.id)}
          >
            派生主表
          </Button>
          <Button
            size="small"
            icon={<DeploymentUnitOutlined />}
            onClick={() => onDeriveDetail(sourceId, record.id)}
          >
            派生明细表
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <ContentSection
        title={
          <>
            <FileExcelOutlined style={{ marginRight: 8, color: '#10b981' }} />
            {source.fileName}
          </>
        }
        description="来源档案记录文件指纹、有效 sheet 结构，以及后续派生主表和明细表的入口。"
      >
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Button icon={<ArrowLeftOutlined />} onClick={onBack}>
            返回列表
          </Button>

          <Descriptions bordered column={2} size="small">
            <Descriptions.Item label="文件路径">{source.filePath}</Descriptions.Item>
            <Descriptions.Item label="文件大小">
              {(source.fileSize / 1024).toFixed(1)} KB
            </Descriptions.Item>
            <Descriptions.Item label="Sheet 数量">{source.sheetCount} 个</Descriptions.Item>
            <Descriptions.Item label="摘要 Hash">
              <Typography.Text code>{source.summaryHash}</Typography.Text>
            </Descriptions.Item>
            <Descriptions.Item label="导入时间">
              {new Date(source.importedAt).toLocaleString('zh-CN')}
            </Descriptions.Item>
            <Descriptions.Item label="状态">
              <Tag color={source.status === 'active' ? 'success' : 'default'}>
                {source.status === 'active' ? '有效' : '已废弃'}
              </Tag>
            </Descriptions.Item>
          </Descriptions>
        </Space>
      </ContentSection>

      <ContentSection
        title="Sheet 列表"
        description="每个有效 sheet 都可以继续派生为主表或明细表草稿。"
      >
        <Table
          columns={sheetColumns}
          dataSource={source.sheets}
          rowKey="id"
          pagination={false}
          locale={{ emptyText: <Empty description="当前来源没有有效 Sheet" /> }}
        />
      </ContentSection>

      <ContentSection
        title="派生操作说明"
        description="先从来源抽出结构，再在主表或明细表页继续补充约束和生成规则。"
      >
        <Typography.Paragraph type="secondary">
          <strong>派生为主表：</strong>适合包含独立实体数据的 sheet（如人员基础信息、账户信息）。
          派生后会创建 draft 状态的主表定义。
        </Typography.Paragraph>
        <Typography.Paragraph type="secondary">
          <strong>派生为明细表：</strong>适合包含事实记录数据的 sheet（如通话记录、交易流水）。
          派生后会创建 draft 状态的明细表定义，需要配置主表引用。
        </Typography.Paragraph>
      </ContentSection>
    </Space>
  );
};

const getErrorMessage = (error: unknown, fallbackMessage: string): string => {
  return error instanceof Error ? error.message : fallbackMessage;
};

type ExcelSheetWithDerivedStatus = ExcelSheet & {
  isDerived: boolean;
};

type ExcelSourceWithDerivedStatus = Omit<ExcelSource, 'sheets'> & {
  sheets: ExcelSheetWithDerivedStatus[];
};

const attachDerivedStatus = (
  source: ExcelSource,
  masterTables: MasterTable[],
  detailTables: DetailTable[],
): ExcelSourceWithDerivedStatus => {
  const derivedSheetIds = new Set<string>([
    ...masterTables.map((table) => table.sourceSheetId).filter((value): value is string => Boolean(value)),
    ...detailTables.map((table) => table.sourceSheetId).filter((value): value is string => Boolean(value)),
  ]);

  return {
    ...source,
    sheets: source.sheets.map((sheet): ExcelSheetWithDerivedStatus => ({
      ...sheet,
      isDerived: derivedSheetIds.has(sheet.id),
    })),
  };
};
