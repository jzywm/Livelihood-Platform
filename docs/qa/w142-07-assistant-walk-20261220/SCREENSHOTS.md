# W146 07 AI 助手线 · 截图索引

- 生成：2026-12-20（Asia/Shanghai）
- 口径：所有图片均为自动化/取证脚本保存的原始文件；**未经人工目视核对**。执行 Bot 的模型不支持图像输入，本单没有做人工目视或 OCR 识别。
- 正式截图：`shots/` 下 18 张；其余为验证码原图与失败/前轮尝试截图，共 28 张 PNG。所有图片的 sha256 见同级 `SHA256SUMS.txt`。

## 一、正式截图（`shots/`，18 张）

| 文件 | 字节 | 端 | 内容与用途 | 目视核对 |
|---|---:|---|---|---|
| shots/W146-07-H5-01-login-captcha.png | 63737 | H5 | 登录页，含页面渲染的图形验证码区域 | 未经人工目视核对 |
| shots/W146-07-H5-02-captcha-zoom.png | 85274 | H5 | 登录页验证码区域放大截图（供 Bot 读取图形验证码） | 未经人工目视核对 |
| shots/W146-07-H5-02b-login-page.png | 63737 | H5 | 登录页整页（与 01 同字节，用于登录前留档） | 未经人工目视核对 |
| shots/W146-07-H5-03-login-filled.png | 57229 | H5 | 已填手机号与图形验证码的登录页（提交前） | 未经人工目视核对 |
| shots/W146-07-H5-04-home.png | 45782 | H5 | 登录后首页 `#/`，含推荐区 | 未经人工目视核对 |
| shots/W146-07-H5-05-assistant-welcome.png | 58139 | H5 | AI 助手页初始态（4 个快捷项） | 未经人工目视核对 |
| shots/W146-07-H5-06-assistant-input.png | 61538 | H5 | 输入「推荐大米，预算50元以内」后 | 未经人工目视核对 |
| shots/W146-07-H5-07-assistant-reply.png | 113055 | H5 | 聊天回复后页面：5 张推荐卡、每条 5 条理由、区域 `ready/chat-reply` | 未经人工目视核对 |
| shots/W146-07-H5-99-failure.png | 72520 | H5 | 此前失败尝试的登录页失败截图（非最终轮） | 未经人工目视核对 |
| shots/W146-07-MP-01-login-captcha.png | 33047 | 微信开发者工具 | 小程序登录页，含页面渲染的图形验证码 | 未经人工目视核对 |
| shots/W146-07-MP-02-login-filled.png | 29899 | 微信开发者工具 | 已填手机号与图形验证码的小程序登录页 | 未经人工目视核对 |
| shots/W146-07-MP-03-mine-after-login.png | 45951 | 微信开发者工具 | 登录成功落地 `pages/mine/index` | 未经人工目视核对 |
| shots/W146-07-MP-04-home.png | 100937 | 微信开发者工具 | 首页 `pages/home/index`（含推荐区文本） | 未经人工目视核对 |
| shots/W146-07-MP-05-assistant-welcome.png | 31920 | 微信开发者工具 | AI 助手页初始态（4 个快捷项） | 未经人工目视核对 |
| shots/W146-07-MP-06-assistant-input.png | 33388 | 微信开发者工具 | 输入消息后 | 未经人工目视核对 |
| shots/W146-07-MP-07-assistant-reply.png | 53440 | 微信开发者工具 | 聊天返回后只读补采：页面只有用户消息、reply、action-label、免责声明和输入区，推荐区 0 | 未经人工目视核对 |
| shots/W146-07-MP-90-resume-failed.png | 53322 | 微信开发者工具 | 03 续跑等待 `.assistant__recommend-card` 20s 超时的失败页 | 未经人工目视核对 |
| shots/W146-07-MP-90-walk-failed.png | 67140 | 微信开发者工具 | 02 脚本等待 `.home-section--recommend` 超时的失败页（脚本查询自定义组件受限；03 后续经 host 查询到区域 `ready`，见 `mp/03-walk.txt`） | 未经人工目视核对 |

## 二、验证码原图与历史尝试（10 张）

| 文件 | 字节 | 说明 | 目视核对 |
|---|---:|---|---|
| h5/captcha-01.original.png | 3094 | H5 最终轮页面渲染的验证码原图（120×44，sha256 `df63f144…b649`），Bot 以主色 ASCII 位图转写 | 未经人工目视核对 |
| h5/attempt-1/captcha-01.original.png | 3155 | H5 第 1 次尝试验证码原图（`cap_128073930068987904`） | 未经人工目视核对 |
| h5/attempt-1/W146-07-H5-99-failure.png | 71388 | H5 第 1 次尝试失败页 | 未经人工目视核对 |
| h5/attempt-2/captcha-01.original.png | 3588 | H5 第 2 次尝试验证码原图 | 未经人工目视核对 |
| h5/attempt-2/captcha-01.original.png | 3588 | H5 第 2 次尝试验证码原图（另存） | 未经人工目视核对 |
| h5/attempt-2/shots/W146-07-H5-01-login-captcha.png | 65268 | H5 第 2 次尝试登录页 | 未经人工目视核对 |
| h5/attempt-2/shots/W146-07-H5-02-captcha-zoom.png | 91991 | H5 第 2 次尝试验证码放大图 | 未经人工目视核对 |
| h5/attempt-2/shots/W146-07-H5-02b-login-page.png | 65268 | H5 第 2 次尝试登录页（另存） | 未经人工目视核对 |
| h5/attempt-2/shots/W146-07-H5-03-login-filled.png | 58956 | H5 第 2 次尝试已填写登录页 | 未经人工目视核对 |
| h5/attempt-2/shots/W146-07-H5-99-failure.png | 72520 | H5 第 2 次尝试失败页 | 未经人工目视核对 |
| mp/mp-captcha.original.png | 3584 | 小程序登录页验证码原图（120×44，`cap_128083073693650944`，sha256 `571d7d5a…cf56d`）；Bot 以主色 ASCII 位图辅助转写，非 OCR、非真人目视 | 未经人工目视核对 |

## 三、核对说明

- 本单的验证码答案来自页面实际渲染 PNG 经颜色分离后的 ASCII 位图，由执行 Bot 转写并手工输入；**没有**调用 `/acc/captcha/test-answer`，**没有**从服务端日志、测试代码或其他 Bot 获取答案。
- 所有截图均未做人工目视核对；对页面渲染的判断来自 DOM/页面文本回读（`h5/walk.json`、`mp/03-dom-observation.json`）和请求响应字段，不来自对图片内容的目视检查。
