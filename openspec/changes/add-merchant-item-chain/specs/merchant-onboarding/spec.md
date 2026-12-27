## Purpose

定义商户入驻 PC 页面的表单契约、证照上传回流与提交结果，使商户能从「填表 → 传照 → 提交」拿到商户号并进入待核验状态，且在不满足前置条件时得到可判定的拒绝原因。

## ADDED Requirements

### Requirement: 入驻表单字段与契约一致

入驻页 SHALL 只采集 `MerchantOnboardRequest` 声明的字段：营业执照号（必填）、营业执照图 `licenseImageKey`（必填，只读回填）、法人 `legalPerson`（必填）、经营范围 `scope`（必填，≤2000 字）、品类 `category`（必填，≤50 字，取值限「农资」「食材」）、许可证图 `permitImageKey`（可选）。表单 MUST NOT 出现商户名称、手机号、联系方式等接口不接收的字段；字段校验失败 MUST 由服务端 `1002` 指向具体输入项，不得只给整页错误。

#### Scenario: 表单字段与请求体一一对应

- **WHEN** 打开 `/manage/onboard` 并审阅全部输入项
- **THEN** 可见字段为上述六项且必填标记与请求体 required 一致，不存在商户名称、手机号、联系方式输入框

#### Scenario: 字段级错误指向具体输入项

- **WHEN** 提交时服务端返回 `1002` 并指明某字段不合法
- **THEN** 错误提示挂在该输入项旁且表单可继续编辑，不回滚已填内容

#### Scenario: 品类越界被拒

- **WHEN** 品类被置为「农资」「食材」之外的值并提交
- **THEN** 提交被拒并提示品类取值非法，`POST /cred/merchant` 不产生成功记录

### Requirement: 证照上传三步回流且 imageKey 原样提交

证照上传 MUST 走三步：先调 `POST /aicore/ocr/uploads` 取回 `{imageKey, uploadUrl}`，再向 `uploadUrl` 直传原图，最后把该 `imageKey` **原样**填入提交体。前端 MUST NOT 拼接、改写、重新生成 `imageKey`，也 MUST NOT 跳过上传直接手填。上传失败 MUST 呈现可重试的错误并阻止提交，MUST NOT 以占位值继续提交。

#### Scenario: 三步回流后原样回填

- **WHEN** 用户选择证照图片
- **THEN** 依次完成取 `uploadUrl`、直传、回填，提交体中的 `licenseImageKey` 与上传接口返回的 `imageKey` 逐字符一致

#### Scenario: 上传失败阻断提交

- **WHEN** 直传失败或上传接口非 2xx
- **THEN** 页面呈现可重试错误，提交按钮不可用，不产生 `POST /cred/merchant` 请求

### Requirement: 入驻提交与成功态

提交 MUST 调 `POST /cred/merchant` 并携带 `Idempotency-Key`。HTTP 200 时页面 MUST 显示服务端返回的 `merchantId` 与核验状态「待核验（PENDING）」，并给出前往商品上架的入口。成功态 MUST NOT 省略商户号，也 MUST NOT 把核验状态写成「已通过」「已核验」等未发生的结论。

#### Scenario: 成功显示商户号与待核验

- **WHEN** 表单合法且提交返回 200
- **THEN** 页面显示该次返回的 `merchantId` 与「待核验（PENDING）」，并提供跳转 `/manage/products` 的入口

#### Scenario: 成功后不重复提交

- **WHEN** 成功态已呈现
- **THEN** 再次点击提交不发起第二条入驻请求，页面停留在结果态

### Requirement: 入驻拒绝分支与一账户一商户约束

服务端拒绝 MUST 按错误码呈现可读原因：`3001`「请先完成实名认证」、`3003`「证照未通过核验，请重传」、`3008`「该营业执照已入驻，请勿重复提交」。已实名账号再次提交同一执照号 MUST 返回 `3008` 且 `cred.merchant` 行数不变。一账户一商户 MUST 由数据库唯一键兜底，前端 MUST NOT 用本地状态或缓存代替服务端判定。

#### Scenario: 未实名账号被拦截

- **WHEN** 未完成实名认证的账号提交入驻
- **THEN** 返回 `3001`，页面提示先完成实名认证，不落库

#### Scenario: 重复执照号不新增商户

- **WHEN** 已入驻过的执照号再次提交
- **THEN** 返回 `3008`，页面提示该营业执照已入驻，`cred.merchant` 行数前后一致

#### Scenario: 账户已有商户时不得出现第二条

- **WHEN** 某账户已绑定一个商户，又以新执照号提交入驻
- **THEN** 数据库 `uk_account` 唯一键拒绝产生第二行，该次提交不产生任何 PENDING 商户
