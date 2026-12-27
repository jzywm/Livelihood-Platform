# W152 · MP 端 07 截图清单

本清单只登记截图/页面验证码图片；页面关键计数以 `mp/02-dom.json` 回读值为准，不以截图判读计数。  
**本目录全部截图均标注：未经人工目视核对。** 执行 Bot 无图像输入，未做真人目视。

## 最终复走截图（7 张）

截图由 `miniprogram-automator` 页面截图产生，尺寸均为 351×760。

| 序号 | 文件 | 时间（UTC） | 字节 | SHA-256 | 目视核对 |
| --- | --- | --- | ---: | --- | --- |
| 01 | `shots/W152-07-MP-01-login-captcha.png` | 2026-12-20T11:37:55.986Z | 32,591 | `341193d8523d16c121a4eac393eaea15eb5979fc76ab290cbf5b5c4465f30fe3` | 未经人工目视核对 |
| 02 | `shots/W152-07-MP-02-login-filled.png` | 2026-12-20T11:39:33.487Z | 29,432 | `e6a0ad3cbea5e5f0aa8626f50ffc77f1d65461653232f93123caad3654323ec4` | 未经人工目视核对 |
| 03 | `shots/W152-07-MP-03-mine-after-login.png` | 2026-12-20T11:39:36.913Z | 45,597 | `dd4e669bde9741d64f518ea32caf2bece448c66811c55bf8b57c04e98d2ef540` | 未经人工目视核对 |
| 04 | `shots/W152-07-MP-04-home.png` | 2026-12-20T11:39:44.607Z | 84,642 | `59b0225413e64c0ffe247d5c355fbc779ef070c49ff9ca38f6842f6906738149` | 未经人工目视核对 |
| 05 | `shots/W152-07-MP-05-assistant-welcome.png` | 2026-12-20T11:39:48.067Z | 31,901 | `a4d06b0287534986336327f525fd3574e7e425a063f20c9b1bf2a2b673061fce` | 未经人工目视核对 |
| 06 | `shots/W152-07-MP-06-assistant-input.png` | 2026-12-20T11:39:49.518Z | 33,298 | `b27c4f1ff9ff8cce274667eae55654d2ac3d439e50bae4d680e8a7fb410522ed` | 未经人工目视核对 |
| 07 | `shots/W152-07-MP-07-assistant-reply.png` | 2026-12-20T11:39:54.841Z | 93,602 | `41a3251559c0abf4f7c37513882e64a759a626cb70283d1e09330e1d523d99fe` | 未经人工目视核对 |

## 登录页图形验证码图片

| 文件 | 尺寸 | 字节 | SHA-256 | 来源 | 核对状态 |
| --- | --- | ---: | --- | --- | --- |
| `mp/mp-captcha.original.png` | 120×44 | 3,568 | `893238a466cbc0eb54b9c3269fd982968764ffa959f2a549994b3d1c64f978fc` | 01 脚本从登录页 `.login__captcha-image` 当前渲染 data URL 解码；`imageFromResponseMatchesRendered=true` | 未经人工目视核对；执行 Bot 以主色分离 ASCII 位图辅助转写 |

另有两张辅助证据图/文本：`mp/mp-captcha-ascii-threshold.txt`、`mp/mp-captcha-template-check.txt`；不是页面截图，也不作为人工目视证据。

## 失败尝试保留截图（不纳入最终复走判定）

以下文件保留两次失败尝试，供审计；同样均**未经人工目视核对**。失败原因见 `INDEX.md` 的「失败尝试与调整」。

| 文件 | 尺寸 | 字节 | SHA-256 |
| --- | --- | ---: | --- |
| `mp/attempt1-wrong-read/W152-07-MP-01-login-captcha.png` | 351×760 | 32,655 | `68d5f3918f216ca73129635c0da880c090271a7549b5bc83036c1b50c873438f` |
| `mp/attempt1-wrong-read/W152-07-MP-02-login-filled.png` | 351×760 | 29,060 | `d8ddf205d9a1beaf6d71bcd4bdec3db69957325c35598011a7cd215a055ee461` |
| `mp/attempt1-wrong-read/W152-07-MP-90-login-verify-failed.png` | 351×760 | 34,965 | `eed7764852c9567ef23c56f3bdc26c6336c08df9c296988ee4a250f5a478eb38` |
| `mp/attempt1-wrong-read/W152-07-MP-90-walk-failed.png` | 351×760 | 34,965 | `eed7764852c9567ef23c56f3bdc26c6336c08df9c296988ee4a250f5a478eb38` |
| `mp/attempt1-wrong-read/mp-captcha.original.png` | 120×44 | 3,206 | `f179df18f94cde4a4ae0c98674ae685f9d55316f69cd22504e54f7cd182ed0dd` |
| `mp/attempt2-home-selector/W152-07-MP-02-login-filled.png` | 351×760 | 30,561 | `d5a9c4344f78744fa8e0f9bab4fa1331a263b48dd1a8f24d5fa0320a3c484373` |
| `mp/attempt2-home-selector/W152-07-MP-03-mine-after-login.png` | 351×760 | 45,592 | `324ad540285beea4a49c099849dcfcef39f55eed0b6080cd4cbe13ed952f49b1` |
| `mp/attempt2-home-selector/W152-07-MP-90-walk-failed.png` | 351×760 | 65,595 | `a7465531de8bc9c541bdd6ffe8f214bf8bde5131273b993b0b4cdfd4a1b4e45a` |

## 说明

- 最终路径 `shots/` 只有上述 7 张；失败截图只保存在 `mp/attempt1-wrong-read/` 与 `mp/attempt2-home-selector/`。
- 01 登录页验证码截图只用于记录登录页状态；正式走查 02 未重复保存该页。
- 截图不用于证明「人工目视核对」，也不用于替代接口/DOM 证据。
