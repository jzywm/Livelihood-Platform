# apps/miniprogram · 移动端(uni-app Vue3)

uni-app(Vue 3 + Vite)移动端。技术选型与目录骨架见 [docs/03-技术选型与目录骨架.md](docs/03-技术选型与目录骨架.md)(已定档 uni-app,不再是待选项)。

## 开发

脚本都定义在**仓库根** `package.json`,在仓库根执行:

```bash
pnpm dev:mp            # H5 开发(转发到本工程 dev:h5)
pnpm dev:mp:weixin     # 微信小程序开发(转发到本工程 dev:mp-weixin;产物在 dist/dev/mp-weixin,用微信开发者工具打开)
pnpm build:mp          # H5 构建(转发到本工程 build:h5)
pnpm build:mp:weixin   # 微信小程序构建(转发到本工程 build:mp-weixin)
```

工程内脚本(如 `dev:h5` / `dev:mp-weixin` / `build:h5` / `build:mp-weixin`)是上述根脚本的转发目标,只供根脚本与 CI 调用,不要对外当成公共命令名引用。

## 演示通道(已收敛为空)

演示通道只给**后端尚未落地**的 operation 兜底,不是整端 mock;DELIVERY 的 4 公开 + 1 内部 operation 落地后,演示通道**已收敛为空**:`src/demo/routes.ts` 的 `DEMO_ROUTES` 长度 **0**、`DEMO_BLOCKS` 为空,没有任何页面走演示通道。P-09 改打真实接口——进入时 `GET /delivery/orders/{orderId}/track` 拉历史轨迹,之后轮询 `GET /delivery/orders/{orderId}/rider-location`;返回 `422 + 3007`(`LOCATION_NOT_VISIBLE`)即进终态并**停止轮询**。P-09 的演示构建器 `src/demo/data.ts` 已删除。

- **开关**:环境变量 `VITE_MP_DEMO_ENABLED`,只有字面量 `true` 才启用,未设置 / `false` / 生产构建一律关闭;`installMiniProgramDataChannel()` 在 `src/main.js` 启动时按开关装配通道。
- **覆盖范围**:`DEMO_ROUTES` 长度 0,无 operation 命中演示通道;所有页面(含 P-09)一律打真接口,切开关不改页面代码。
- **标注与交付状态**:界面不再有演示标注;`readDataChannelStatus().pendingBlocks` 恒为空,`isDemo` / `mode` 只说明本次运行是否装配演示通道,不表示联调通过或失败。
- **应急**:开关保留但已无路由可生效;日后若再有后端未落地的 operation,回到 `src/demo/routes.ts` 登记一条路由并在 `DEMO_BLOCKS` 标「未联调」,演示块不得记为联调通过(与 `docs/02-页面接口映射.md` §十四 同一口径)。

## ⚠️ 依赖版本说明(重要)

`@dcloudio/*` 系列包必须**锁定到同一个 build 版本**,当前为 `3.0.0-4020920240930001`。
混用不同 build 的 `@dcloudio` 包会导致运行时报版本不一致错误。

如需升级到最新稳定 build,推荐用官方模板生成并复制其版本号:

```bash
npx degit dcloudio/uni-preset-vue#vite /tmp/uni-template
# 复制 /tmp/uni-template/package.json 中的 @dcloudio/* 版本号,整体替换本 package.json 里的版本
```

> 本仓库沙箱环境无法直连 npm registry 核实实时版本,故采用官方模板已知稳定 build;升级时请以官方模板为准。
