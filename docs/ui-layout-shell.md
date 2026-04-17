# UI 布局模板

## 目标

统一应用壳层和页面头部职责，避免把页面标题逻辑继续堆回 App.tsx。

## 组件清单

1. AppShell
   - 负责应用整体骨架。
   - 组合 AppSidebar、AppBar 和路由内容区。

2. AppSidebar
   - 只承载应用级导航。
   - 不放项目内部 Tab，不放页面标题。

3. AppBar
   - 只承载全局信息。
   - 当前范围：平台、版本、主题、通知。

4. PageLayout
   - 页面内容容器。
   - 负责统一宽度、留白和纵向间距。

5. PageHeader
   - 页面语义头部。
   - 负责面包屑、标题、副标题、状态、页面级操作。

6. ContentSection
   - 页面内容分区。
   - 用于统一区块标题、说明和卡片视觉。

## 使用规则

### AppBar 放什么

- 平台信息
- Electron / Node 版本
- 主题切换
- 通知或全局状态

### PageHeader 放什么

- 面包屑
- 页面标题
- 页面副标题
- 当前对象状态
- 当前页面操作按钮

### 不要这样做

- 不要在 App.tsx 根据路由路径推导页面标题。
- 不要把项目级操作按钮放进 AppBar。
- 不要把工作台 Tab 放进 AppSidebar。

## 判断规则

1. 切换页面后仍然成立的内容，放 AppBar。
2. 只对当前页面成立的内容，放 PageHeader。
3. 只是内容容器和视觉分区，放 PageLayout 或 ContentSection。

## 新页面接入模板

```tsx
export const ExamplePage = () => {
  return (
    <PageLayout>
      <PageHeader
        title="页面标题"
        subtitle="页面副标题"
        extra={<Button type="primary">主操作</Button>}
      />

      <ContentSection title="区块标题">
        页面内容
      </ContentSection>
    </PageLayout>
  );
};
```

## 工作台页面接入模板

```tsx
export const WorkbenchPage = () => {
  return (
    <PageLayout width="full">
      <PageHeader
        breadcrumb={<Breadcrumb items={...} />}
        title={project.name}
        subtitle={project.description}
        extra={
          <>
            <Button>导入 Excel</Button>
            <Button>项目设置</Button>
          </>
        }
      />

      <Tabs items={tabItems} />
    </PageLayout>
  );
};
```

## 规范放在哪里

这套规则是仓库内约束，不应该写成独立 skill。

- 详细说明放在这个文档里。
- 面向 Copilot 的简短执行约束放在 AGENTS.md。
- 只有当这套模板要跨多个仓库复用，并且需要一套独立的操作手册时，才值得抽成 skill。