## MODIFIED Requirements

### Requirement: 注册表条目声明交付归属

每条路由 MUST 声明交付归属，取值限于「PC 主线」「技术底座」「非 PC 承载」；路由树 MUST 只挂载前两类。交付归属 MUST 由注册表单一事实源派生，MUST NOT 在路由生成处另建第二份清单。新增或补挂到 PC 主线交付面的条目 MUST 同时具备页面组件映射与 `delivery`，MUST NOT 只补其一；只补 `delivery` 而页面未落地的条目 MUST 仍渲染唯一占位并展示页面编号、名称与里程碑。

#### Scenario: 非 PC 承载的条目不挂路由

- **WHEN** 审阅路由树
- **THEN** 交付归属为「非 PC 承载」的条目不在其中，直达其路径不渲染页面本体

#### Scenario: 调整归属不改路由文件

- **WHEN** 把某条目从「非 PC 承载」改为「PC 主线」
- **THEN** 路由可达性与导航随之变化，MUST NOT 需要手改路由生成文件

#### Scenario: 补挂条目两件齐

- **WHEN** 某条目被补挂到 PC 主线交付面
- **THEN** 该条目同时存在页面组件映射与 `delivery:'in-scope'`，直达其路径渲染页面本体而非占位；缺少 `delivery` 或缺少组件映射的条目 MUST NOT 被计为已交付
