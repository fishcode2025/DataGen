import { Collapse, Space, Typography } from 'antd';
import {
  MailOutlined,
} from '@ant-design/icons';
import { ContentSection } from '@/components/page/ContentSection';
import { PageHeader } from '@/components/page/PageHeader';
import { PageLayout } from '@/components/page/PageLayout';

const { Panel } = Collapse;

export const HelpPage = () => {
  return (
    <PageLayout className="help-page">
      <PageHeader title="帮助" subtitle="查看核心概念、操作路径和常见问题。" />

      <Space direction="vertical" size={20} style={{ width: '100%' }}>
        <ContentSection title="核心概念">
          <Collapse ghost>
            <Panel header="什么是 Excel 来源档案？" key="1">
              <Typography.Paragraph>
                Excel 来源档案是导入的工作簿结构记录。导入 Excel
                后，系统会扫描所有有效sheet并保存其结构摘要，供后续派生主表或明细表使用。
              </Typography.Paragraph>
            </Panel>
            <Panel header="主表和明细表的区别？" key="2">
              <Typography.Paragraph>
                <strong>主表</strong>
                是核心维度表，包含独立存在的实体数据（如人员、账户）。主表数据默认入库，可被多个明细表引用。
              </Typography.Paragraph>
              <Typography.Paragraph>
                <strong>明细表</strong>
                是事实记录表，依赖主表数据（如通话记录、交易流水）。明细表通过槽位机制关联主表，生成时自动填充引用数据。
              </Typography.Paragraph>
            </Panel>
            <Panel header="什么是装配计划？" key="3">
              <Typography.Paragraph>
                装配计划将多个 ready 状态的主表和明细表组合成一个多 sheet Excel
                文件。它负责配置 sheet 顺序、展开模式、槽位取样参数和共享组，最终执行预览或导出。
              </Typography.Paragraph>
            </Panel>
            <Panel header="draft 和 ready 状态的区别？" key="4">
              <Typography.Paragraph>
                <strong>draft（草稿）</strong>：表定义尚未完成，字段规则、引用配置等可能不完整。
              </Typography.Paragraph>
              <Typography.Paragraph>
                <strong>ready（就绪）</strong>：表定义已完成并通过完整性校验，可加入装配计划进行导出。
              </Typography.Paragraph>
            </Panel>
          </Collapse>
        </ContentSection>

        <ContentSection title="操作指南">
          <Collapse ghost>
            <Panel header="如何从零开始创建项目？" key="1">
              <ol>
                <li>在首页点击「新建项目」或从菜单进入项目工作台</li>
                <li>填写项目名称和描述</li>
                <li>在项目工作台中，选择以下任一方式：
                  <ul>
                    <li>导入 Excel 文件作为来源</li>
                    <li>直接新建主表</li>
                    <li>直接新建明细表</li>
                  </ul>
                </li>
              </ol>
            </Panel>
            <Panel header="如何将主表转为正式表？" key="2">
              <ol>
                <li>进入主表详情页</li>
                <li>配置字段规则和键约束</li>
                <li>点击「转为正式表」按钮</li>
                <li>系统执行最小结构校验</li>
                <li>状态变为 ready 后可生成数据</li>
              </ol>
            </Panel>
            <Panel header="如何配置明细表的主表引用？" key="3">
              <ol>
                <li>进入明细表详情页</li>
                <li>在「引用配置区」选择一个或多个主表</li>
                <li>为每个主表设置槽位数量（默认1，最大2）</li>
                <li>配置字段映射关系</li>
                <li>如有同源双槽位，可配置「排除自关联」</li>
                <li>执行完整性校验并保存</li>
              </ol>
            </Panel>
          </Collapse>
        </ContentSection>

        <ContentSection title="联系我们">
          <Space direction="vertical">
            <Typography.Text>
              <MailOutlined /> support@datagen.example.com
            </Typography.Text>
          </Space>
        </ContentSection>
      </Space>
    </PageLayout>
  );
};
