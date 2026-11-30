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

## ⚠️ 依赖版本说明(重要)

`@dcloudio/*` 系列包必须**锁定到同一个 build 版本**,当前为 `3.0.0-4020920240930001`。
混用不同 build 的 `@dcloudio` 包会导致运行时报版本不一致错误。

如需升级到最新稳定 build,推荐用官方模板生成并复制其版本号:

```bash
npx degit dcloudio/uni-preset-vue#vite /tmp/uni-template
# 复制 /tmp/uni-template/package.json 中的 @dcloudio/* 版本号,整体替换本 package.json 里的版本
```

> 本仓库沙箱环境无法直连 npm registry 核实实时版本,故采用官方模板已知稳定 build;升级时请以官方模板为准。
