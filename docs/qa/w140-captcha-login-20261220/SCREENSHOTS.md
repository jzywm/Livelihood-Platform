# W141 截图索引（W140 人机验证图片修复后 01 登录组复走）

- 说明：以下截图的验证码字符由执行 Bot 从页面图读取后手工输入；**截图未经人工目视核对**（执行模型无图像输入；未使用 OCR）。
- 正式目录：`成果/03-测试截图/`（W140-CAPTCHA-* 共 15 个 PNG）。失败尝试原始截图另存于本证据目录 `w138entry-attempt1-failed/`，不计入正式截图。
- H5 的 02/04/06 三张单独裁剪图 SHA-256 完全相同（`e6ab0050…`），原因未确认，仅作辅助；换图判定以页面实际渲染的原图 SHA、请求的 captchaId/图片 SHA 变化为准。另从 01/03 两张整页截图按同一坐标 `(40,500,325,615)` 裁剪验证码区域，保存为 `h5-fullpage-captcha-crop-before.png` / `h5-fullpage-captcha-crop-after.png`，SHA-256 分别为 `372fe7d9b80d6cdee34d434391b529473dfde43c08575af818b40609ef61e924` / `2662322dc34e0fdff3486b778eb0d94638722262f486db4bab4cc3ecf6046ef7`，不同；像素比较 28135/32775 个像素不同，见 `h5-fullpage-crop-check.json`。
- MP 截图为 184×397（设备窗口 390×671 或 390×753，DPR 3 的设备截图）；H5 整页为 1280×800。

## 正式截图

| 文件 | 阶段 | 尺寸 | 字节 | SHA-256 | 目视核对 |
|---|---|---|---:|---|---|
| `成果/03-测试截图/W140-CAPTCHA-H5-01-login-idle.png` | H5 登录页空闲：第一张图形验证码 | 1280×800 | 65646 | `5300477196f8357bacb03e51164013f7aabc965269ac9ed3d6a26227dce074a3` | 未经人工目视核对 |
| `成果/03-测试截图/W140-CAPTCHA-H5-02-captcha-before-zoom.png` | H5 换图前验证码区裁剪（限制：与 04/06 sha 相同，不作为换图判定依据） | 832×306 | 12018 | `e6ab005038aa78c72598ace40963283dd537332b83fb90fc643ae3d479002a2d` | 未经人工目视核对 |
| `成果/03-测试截图/W140-CAPTCHA-H5-03-login-refreshed.png` | H5 点击「换一张」后登录页：第二张图形验证码 | 1280×800 | 65505 | `947ada7e08b22293a1db2f015ba5693ad8e3ebcae0cb6e59d4ed3e99983e14fb` | 未经人工目视核对 |
| `成果/03-测试截图/W140-CAPTCHA-H5-04-captcha-after-zoom.png` | H5 换图后验证码区裁剪（限制：与 02/06 sha 相同，不作为换图判定依据） | 832×306 | 12018 | `e6ab005038aa78c72598ace40963283dd537332b83fb90fc643ae3d479002a2d` | 未经人工目视核对 |
| `成果/03-测试截图/W140-CAPTCHA-H5-05-login-filled.png` | H5 已填入手机号与手工读取的验证码 | 1280×800 | 58933 | `b64d0735a307e8dc00712e98650cef471ee711beeb6d02bc29fa38283995b8b7` | 未经人工目视核对 |
| `成果/03-测试截图/W140-CAPTCHA-H5-06-captcha-filled-zoom.png` | H5 填写后验证码区裁剪（限制：与 02/04 sha 相同，不作为换图判定依据） | 832×306 | 12018 | `e6ab005038aa78c72598ace40963283dd537332b83fb90fc643ae3d479002a2d` | 未经人工目视核对 |
| `成果/03-测试截图/W140-CAPTCHA-H5-07-login-success.png` | H5 登录成功落到首页 | 1280×800 | 45782 | `9abfb23d2ad7ab031646e16c39749d4836bfdbb7b8fff69e1a98bf1d2dec0e98` | 未经人工目视核对 |
| `成果/03-测试截图/W140-CAPTCHA-MP-01-login-idle.png` | MP 主轮（无来路）登录页空闲：第一张图形验证码 | 184×397 | 13839 | `b200d55f9e11546f0267c58000dc8178b8a0a1f95452a585b98076b84fdd2644` | 未经人工目视核对 |
| `成果/03-测试截图/W140-CAPTCHA-MP-03-login-refreshed.png` | MP 主轮（无来路）换一张后：第二张图形验证码 | 184×397 | 13909 | `0c8e279d54e130b8cbae16cb74e3e7f23eda3e5bf4eedce2f8938d682bf3b980` | 未经人工目视核对 |
| `成果/03-测试截图/W140-CAPTCHA-MP-05-login-filled.png` | MP 主轮（无来路）已填入手机号与手工读取的验证码 | 184×397 | 12718 | `b97b85507917c16d9121e2e91f99a9f005b0d3139bb750ea0a1ad7d21c232687` | 未经人工目视核对 |
| `成果/03-测试截图/W140-CAPTCHA-MP-07-login-success.png` | MP 主轮（无来路）登录成功落到首页 pages/home/index | 184×397 | 26748 | `43bd48696300eea5cd101d9dd39df0f1a801f38bed089b38379da2766267313a` | 未经人工目视核对 |
| `成果/03-测试截图/W140-CAPTCHA-MP-W138ENTRY-01-login-idle.png` | MP 补充轮（W138 入口：我的→登录）登录页空闲：第一张图形验证码 | 184×397 | 14248 | `43f12e9deb039b655ff758939b2ecfe478a3b90789f939959ac89db5815db467` | 未经人工目视核对 |
| `成果/03-测试截图/W140-CAPTCHA-MP-W138ENTRY-03-login-refreshed.png` | MP 补充轮（W138 入口）换一张后：第二张图形验证码 | 184×397 | 13877 | `8e9c9a2fdcc837d4b76adb95c0804be758f28f672364b1b4582d5d162d58fb28` | 未经人工目视核对 |
| `成果/03-测试截图/W140-CAPTCHA-MP-W138ENTRY-05-login-filled.png` | MP 补充轮（W138 入口）已填入手机号与手工读取的验证码 | 184×397 | 12726 | `eeafbd18873df234a18614bc7d46e5c66ad32fc75304ce85a4b369db7ee2723c` | 未经人工目视核对 |
| `成果/03-测试截图/W140-CAPTCHA-MP-W138ENTRY-07-login-success.png` | MP 补充轮（W138 入口）登录成功落到我的页 pages/mine/index | 184×397 | 19352 | `60cc8c867104abe266766cf7549413c2f6203a945d2214560b4ebb7b443cb8c5` | 未经人工目视核对 |

## 失败尝试截图（W138 入口第 1 次尝试，已保留）

| 文件 | 阶段 | 尺寸 | 字节 | SHA-256 |
|---|---|---|---:|---|
| `docs/qa/w140-captcha-login-20261220/w138entry-attempt1-failed/W140-CAPTCHA-MP-W138ENTRY-01-login-idle.png` | W138 入口第 1 次尝试：登录页空闲（失败尝试） | 184×397 | 14201 | `10752571b15f924bf32c5a5d7e8a8e570867ccb490816554cae433d9e9a11091` |
| `docs/qa/w140-captcha-login-20261220/w138entry-attempt1-failed/W140-CAPTCHA-MP-W138ENTRY-03-login-refreshed.png` | W138 入口第 1 次尝试：换一张后（失败尝试） | 184×397 | 14188 | `85f18fd11cd741adfbd5fd5ab786b5d34a36a5305f69d812e668503d88a2a597` |
| `docs/qa/w140-captcha-login-20261220/w138entry-attempt1-failed/W140-CAPTCHA-MP-W138ENTRY-05-login-filled.png` | W138 入口第 1 次尝试：已填入 8YV6（失败尝试） | 184×397 | 13005 | `4683dd543d327c055e401f50a7f5d38102e4412c3a33eb04874c50b4ff37cde1` |
| `docs/qa/w140-captcha-login-20261220/w138entry-attempt1-failed/W140-CAPTCHA-MP-W138ENTRY-90-login-failed.png` | W138 入口第 1 次尝试：登录失败/留在登录页 | 184×397 | 15269 | `dcf92e3e5f0156ee6bec6d2ba9b26f4d9f954c0bc3130a0e41e59cf8f33fa4af` |
| `docs/qa/w140-captcha-login-20261220/w138entry-attempt1-failed/W140-CAPTCHA-MP-W138ENTRY-90-login-verify-failed.png` | W138 入口第 1 次尝试：verify 失败提示（与 90-login-failed 同字节） | 184×397 | 15269 | `dcf92e3e5f0156ee6bec6d2ba9b26f4d9f954c0bc3130a0e41e59cf8f33fa4af` |

## 备注

- W138 入口第 1 次尝试：读码 `8YV6`，verify HTTP 200/code 0 但 `data.success=false`、`verifyToken=null`，页面提示「验证码不正确或已过期，请重新获取」，未登录成功；未调用 `test-answer`，未用自动答案救场。
- 正式截图 `W140-CAPTCHA-MP-W138ENTRY-01/03/05/07` 为第 2 次成功尝试（读码 `QJCS`，登录后落到 `pages/mine/index`）。
- 失败尝试的 05 与 90 截图在原始捕获中记录为正式截图路径；为避免与成功轮混淆，已归档到 `w138entry-attempt1-failed/`，成功轮截图使用相同正式文件名但内容不同（详见各自 SHA）。
