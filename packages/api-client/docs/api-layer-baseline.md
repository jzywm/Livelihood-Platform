# 前端接口层基线(入口记录)

> 本文件是 openspec 变更 `add-frontend-api-layer` 的**入口记录**:1.4 在此登记「生成物体积」与「`pnpm typecheck` 耗时」作为后续判据;6.3 的覆盖率与首屏复测数字**追加到本文件末尾**,不另建文件。
>
> 采集环境:Windows / Node `v24.8.0` / pnpm `9.14.0` / `openapi-typescript 7.13.0` / TypeScript `5.9.3`。所有数字均为**当前工作树**实测,命令附在每节末尾,可逐条复跑。

## 1. 生成范围:14 个业务服务 + gateway 单独一份

`tasks.md` 1.2 的名字清单列了 15 个(`acc / aicore / assist / civic / cred / dash / delivery / emp / gateway / prod / profile / settle / ticket / trace / trade`),而 `design.md` D1 的口径是「按服务各产一份,14 份」。二者的对应关系如下,**不是清单写错,而是 gateway 走的另一条生成链**:

| 项 | 契约源 | 生成入口 | 产物 | 份数 |
|---|---|---|---|---|
| 业务服务 | `services/<svc>/docs/openapi.yaml` | `pnpm --filter @minsheng/api-client gen:types`(→ `scripts/gen-types.mjs`,按 `BUSINESS_SERVICES` 循环) | `src/generated/<svc>.d.ts` | **14** |
| 网关 | `services/gateway/docs/openapi.yaml` | `pnpm --filter @minsheng/api-client gen:gateway`(→ `openapi-typescript` CLI) | `src/generated/gateway.d.ts` | 1 |

理由(与 `design.md` D1/D2、`tasks.md` 3.2 一致):

- 网关契约只含运维面 2 个 operation(健康检查/路由表),`tasks.md` 3.2 明确「只保留类型、不建业务端点」,所以它不参与「端点层按服务循环」的生成清单,单独一份即可。
- 14 份业务契约各含一份结构相同的公共结构(`Envelope` / `PageResult` 等被 `_common` 外部 `$ref` 内联),**必须按服务分文件**(D1);网关是同一套公共结构的另一个消费者,放同一目录、同一命名空间聚合方式即可,无需并进循环。
- 两者产物同处 `src/generated/`,由 `src/generated/index.ts` 聚合 14 个命名空间;gateway 仍由 `src/index.ts` 单独导出(见该文件注释)。

因此 `src/generated/` 目录下当前是 **15 个 `.d.ts` + 1 个 `index.ts`**;任务 1.2 验证里的「14 个声明文件齐备」指上表第一行的 14 份业务产物。

## 2. 生成物体积(实测 2026-11-17 14:56)

| 产物 | 字节 | KiB | 相对 acc | 占 14 份合计 |
|---|---|---|---|---|
| `acc.d.ts` | 57,680 | 56.3 | 1.00× | 7.3% |
| `aicore.d.ts` | 70,205 | 68.6 | 1.22× | 8.9% |
| `assist.d.ts` | 38,413 | 37.5 | 0.67× | 4.8% |
| `civic.d.ts` | 68,486 | 66.9 | 1.19× | 8.6% |
| `cred.d.ts` | 49,585 | 48.4 | 0.86× | 6.3% |
| `dash.d.ts` | 34,474 | 33.7 | 0.60× | 4.3% |
| `delivery.d.ts` | 146,397 | 143.0 | 2.54× | 18.5% |
| `emp.d.ts` | 41,260 | 40.3 | 0.72× | 5.2% |
| `prod.d.ts` | 44,628 | 43.6 | 0.77× | 5.6% |
| `profile.d.ts` | 38,921 | 38.0 | 0.67× | 4.9% |
| `settle.d.ts` | 56,990 | 55.7 | 0.99× | 7.2% |
| `ticket.d.ts` | 42,220 | 41.2 | 0.73× | 5.3% |
| `trace.d.ts` | 43,131 | 42.1 | 0.75× | 5.4% |
| `trade.d.ts` | 60,429 | 59.0 | 1.05× | 7.6% |
| **14 份合计** | **792,819** | **774.2** | **13.74×** | 100% |
| `gateway.d.ts`(单独一份) | 7,367 | 7.2 | 0.13× | — |
| **含网关合计** | **800,186** | **781.4** | — | — |

- 最大三份:`delivery` 146,397 B(18.5%)、`aicore` 70,205 B(8.9%)、`civic` 68,486 B(8.6%);最小的 `dash` 34,474 B。
- 每份都恰好有 1 个 `export interface paths`(逐份 `grep -c '^export interface paths'` 均为 **1**),即一分契约一份声明、无合并重叠。
- 生成耗时:`gen:types` 14 份 **338 ms**(脚本内计时;含 pnpm 启动的墙钟 2.09 s)。产物不进运行时包,只影响 `tsc` 与编辑器。
- 采集时点说明:当前工作树里 `services/{delivery,prod,civic}/docs/openapi.yaml` 有在途改动(别的变更在改契约),故 `civic.d.ts` 等数字随契约走;契约收敛后 6.3 复测应以本节命令重取一遍。

## 3. 与 `design.md` 的量级对照

| design 的口径 | 实测 | 结论 |
|---|---|---|
| 「acc 单份 **57.7 KB**」(`design.md` Context) | acc = **57,680 B = 57.7 kB = 56.3 KiB** | **完全一致**(design 用的是十进制 kB) |
| 「14 份粗估 **400~600 KB**」(`design.md` Risks) | 实测 **774.2 KiB / 792.8 kB**,比粗估上限高 **29%**(按 KiB)~**32%**(按十进制 kB) | design 粗估**偏低**,原因见下 |

为什么粗估偏低:design 的 400~600 KB 是按「acc 量级 × 14」以外的直觉给的,而 acc(57.7 kB)在 14 份里只是中位偏下——`delivery` 一份就是 acc 的 2.54 倍(146,397 B,撑起合计的 18.5%)。用 acc 量级外推反而更准:**57,680 × 14 = 807,520 B,与实测 792,819 B 只差 1.8%**。所以本变更后续若再引用体量,判据取**实测合计 ≈ 775 KiB(业务 14 份)/ 781 KiB(含网关)**;「400~600 KB」不再作为估算基线。

## 4. `pnpm typecheck` 耗时(实测 2026-11-17)

| 命令 | 耗时 | exit | 说明 |
|---|---|---|---|
| `pnpm typecheck`(仓库根,连跑两次) | **7.4 s / 7.0 s** | 0 / 0 | 四份 tsconfig 串行:`apps/pc` → `packages/shared` → `packages/api-client` → `packages/ui`,均带 `--strict --noUnusedLocals --noUnusedParameters --noFallthroughCasesInSwitch` |
| `pnpm --filter @minsheng/api-client typecheck` | **2.5 s** | 0 | 只看 14 份生成物 + 传输层/请求层的成本 |

- 判据口径:根 `pnpm typecheck` 以 **7.0~7.4 s** 为现值。`design.md` Risks 的「若 `tsc` 明显变慢,再考虑按服务拆 tsconfig 引用」的触发线,本变更按「相对 7.0 s 翻倍(≈14 s)」观察;此刻**不拆**。
- 冷缓存未单独测:上述两次为同一台机器连续运行(第二次略有 JIT/文件缓存收益),没有做 `--incremental` 缓存清理对照。

## 5. 漂移门禁证据(任务 1.3)

门禁实现:`scripts/check-contract-drift.mjs`(生成逻辑复用 `packages/api-client/scripts/gen-types.mjs`,不另写一份服务清单)。它把 14 份契约重新生成到系统临时目录,与入库产物**逐字节**比较;`--check` 是本门禁的显式开关(`design.md` D7 / `tasks.md` 1.3、6.2 把「生成器 `--check`」作为正式入口,本脚本恒为检查模式,故该开关不改变行为)。

| 验证项 | 命令 | 结果 |
|---|---|---|
| 可复现(第 1 次) | `node scripts/check-contract-drift.mjs --check` | **exit 0**,`14 份生成物与契约逐字节一致,无漂移` |
| 可复现(第 2 次) | 同上 | **exit 0**,同上 |
| 重复生成产物一致 | 两次 `--check` 各自把 14 份重新生成到临时目录(两次独立生成)均逐字节命中入库产物;另跑一次 `gen:types`,前后 14 份 SHA256 全部不变 | **两次生成内容完全相同**,差异为空 |
| 漂移可检出(契约改字段、不重生成) | 临时把 `services/dash/docs/openapi.yaml` 的 `品类筛选` 改成 `品类筛选（漂移探针，临时改动）` → `node scripts/check-contract-drift.mjs --check` | **exit 1**:`dash.d.ts` 与契约的生成结果不一致(第 23 行起,入库 34,474 B / 重新生成 34,507 B) |
| 同一状态下用生成器自带 `--check` | `openapi-typescript services/dash/docs/openapi.yaml -o packages/api-client/src/generated/dash.d.ts --check` | **exit 1**,`✘ Generated types are not up-to-date!`(与 design D7 的判断一致) |
| 恢复后 | 撤销改动(契约 SHA256 回到 `CA50060C…788D`)→ `gen:types` → `--check` | **exit 0**,无漂移 |
| 缺产物 / 陈旧产物也能判红 | 往临时副本追加 1 字节 / 删掉 1 份 → `--check --generated-dir <临时目录>` | 均 **exit 1**(分别报「不一致」与「缺失」) |

门禁当前**未覆盖** `gateway.d.ts`(`gen:gateway` 走 CLI,不在 14 份循环内)。实测网关用同一生成函数可做到逐字节复现(7,367 B 与入库产物完全相同),故纳入只是把 `gateway` 加进比对清单的增量工作;是否纳入由 6.2 收口时裁定,本记录只登记该缺口。

## 6. 复测命令(逐条可复制)

```bash
# 1. 生成 14 份业务产物(产物入库,须与契约同批提交)
pnpm --filter @minsheng/api-client gen:types
# 2. 网关单独一份
pnpm --filter @minsheng/api-client gen:gateway
# 3. 漂移门禁(连跑两次应为 exit 0)
node scripts/check-contract-drift.mjs --check
# 4. 体积:逐份字节数 + 每份 paths 声明数(应为 1)
cd packages/api-client/src/generated && wc -c *.d.ts && grep -c '^export interface paths' *.d.ts
# 5. typecheck 耗时
cd ../../../ && node -e "const t=Date.now();require('node:child_process').execSync('pnpm typecheck',{stdio:'ignore'});console.log((Date.now()-t)/1000+' s')"
```

## 7. 待办(6.3 及之后往本文件追加)

- 6.3:`pnpm run test:coverage` 的行/函数/分支覆盖率与首屏字节复测(对齐 `apps/docs/05` §8.1 基线)追加到本文件第 8 节。
- 6.2:`--check` 接入本地钩子与 CI 后,在此登记钩子/CI 的步骤名与失败样例。
- 契约收敛(delivery / prod / civic 等在途改动合入)后,按 §6 重取一遍 §2/§4 的数字。

---

*创建:2026-11-17 · 归口:变更 `add-frontend-api-layer` 任务 1.4(6.3 续写)*

---

## 8. 任务 6.3:覆盖率与首屏体积复测(2026-11-17 实测)

> 按第 7 节「待办」的指向续写本节(1–6 节的数字采集于当日 14:56 前后,未改动)。6.3 的验证要求是「两条输出写进入口记录」:**覆盖率输出见 8.1,构建/首屏体积输出见 8.2**;逐条复跑命令见 8.6。

### 8.1 覆盖率:三项均 ≥80%(**2026-11-17 终局读数** 98.49 / 90.23 / 98.94)

| 指标 | 实测 | 阈值 | 余量 | 结论 |
|---|---|---|---|---|
| 行(lines) | **98.49%**(7,779 / 7,898) | 80% | **+18.49 pt** | 通过(已远离阈值) |
| 分支(branches) | **90.23%**(1,626 / 1,802) | 80% | +10.23 pt | 通过 |
| 函数(functions) | **98.94%**(565 / 571) | 80% | +18.94 pt | 通过 |

- **2026-11-17 终局读数**:`pnpm run test:coverage`(= `vitest run --coverage`)**exit 0**;`Test Files 75 passed (75)`、`Tests 898 passed (898)` —— **含 `apps/pc/src/mocks/handlers/handlers.test.ts` 的 83 条运行时用例**(把 63 个 GET 端点放进 `msw/node` 实跑,断言信封与分页形状)。
- **历史读数与取代关系(两个数都保留)**:本节最初登记的是 **74 文件 / 815 用例 / 行 80.33%(6,345 / 7,898)/ 分支 93.66%(1,523 / 1,626)/ 函数 96.51%(554 / 574)**,那是**加入该 mocks 运行时测试之前**的保守读数,已被本行取代。两次数值差得这么多,不是代码变了,而是第二次把此前 0% 的 `apps/pc/src/mocks/**` 纳入了执行(原因见 8.5)。
- 阈值来源:仓库根 `vitest.config.ts` 的 `test.coverage.thresholds.{lines,functions,branches} = 80`,依据 `DEVELOPMENT_CONSTRAINTS.md` §3「新代码单元测试覆盖率 ≥80%(行 / 函数 / 分支)」。三项任一低于阈值,Vitest 即以非零码退出,不需要另加判定脚本。
- 机器可读件:`coverage/coverage-summary.json`(终局采集 **19:27:41**),上表三个分数即其 `total` 节点(`lines 7,779/7,898`、`branches 1,626/1,802`、`functions 565/571`)。
- **现状**:行覆盖 98.49% 已**远离** 80% 阈值(+18.49 pt),原先「唯一紧贴红线的指标」不成立;全仓现在只剩 `apps/pc/src/mocks/browser.ts` 一个 0% 文件(12 行,Service Worker 入口、jsdom 下不执行,属预期)。分支项比初次登记低 3.43 pt,是**分母扩大**(1,626 → 1,802,新增 mocks 的条件分支),不是回退。「紧贴阈值」的长期趋势风险仍成立,改写进 8.5。

### 8.2 首屏体积:三文件 raw / gzip9,与 §8.1 第五轮补充复测对照

gzip 列为 node `zlib.gzipSync({level:9})` 实测(与 §8.1 第五轮同口径;历史轮次的 `.NET GZipStream` 与它同量级、非逐字节相等)。

| 文件 | 角色 | raw 字节 | gzip9 字节 |
|---|---|---|---|
| `index.html` | 首屏必需 | 412 | 300 |
| `assets/index-Cgt_O00Y.js` | **首屏入口 chunk** | **568,039** | **186,636** |
| `assets/index-CVv2nIi0.css` | **首屏必需**(设计令牌 CSS 变量) | **1,129** | **465** |
| 首屏合计(3 个文件) | — | **569,580** | **187,401** |
| 全部产物合计(12 个文件) | — | 1,069,928 | — |
| `assets/HomePage-Csc00yHD.js` | 懒加载(首页,**不入首屏**) | 41,154 | 12,705 |

- 构建:`pnpm --filter @minsheng/pc build` **exit 0(7.93 s)**;`index.html` 的 `<script>` 1 个、`<link>` 1 个、`modulepreload` 0 个,首屏请求集合仍是「html + 入口 js + 令牌 css」这三个文件,口径与 §8.1 一致。
- 与 §8.1「第五轮补充复测」(入口 567,982 / 186,603;首屏合计 569,523 / 187,369)对比:
  - 入口 **+57 raw / +33 gzip9**;
  - 首屏合计 **+57 raw / +32 gzip9** —— 与入口差 1 B,来自 `index.html`(412 / **300** 对 412 / **301**);
  - 相对基线 +0.010% raw / +0.017% gzip9,**未破基线**。
- 全部产物合计 1,069,928 B(12 文件),较第五轮 1,068,377 B 多 **1,551 B**;该差异落在懒加载 chunk,不进首屏判据。

### 8.3 变化来源:本轮新增的查询层与联调通道都不在首屏集合里

相对第五轮补充复测,本轮的净新增面只有两处,都不以「组件体量」形式进入入口 chunk:

1. **查询层 `apps/pc/src/query`(任务 4.1–4.3)** —— 应用根只取 `query/client.ts` 的 `QueryClient` 单例(3,681 B 源码;它是 `App.tsx` 里 `QueryClientProvider` 的入参,应用根必需、不能懒加载)。`@tanstack/react-query` 运行时**本来就是入口的一部分**:本轮入口内 `staleTime` 13、`queryKey` 26、`QueryClient` 2、`invalidateQueries` 1、`cancelRefetch` 7 命中,而入口只比基线多 57 B —— 该运行时与 `QueryClient` 单例在第五轮补充复测里已计入入口,本轮没有新增这一层体量。本轮新增的 `keys.ts`(按服务命名空间、覆盖 92 个 GET 端点)与 `useApiQuery` / `useApiPagedQuery` / `useApiInfiniteQuery` / `useApiMutation` 由**首页与示例区按需引用**:首页落 `HomePage-Csc00yHD.js`(41,154 raw / 12,705 gzip9),示例区落 `DemoDataRegion-BbMs-yZ_.js`,均不在首屏集合内。
2. **联调通道 `apps/pc/src/mocks`(任务 5.1–5.3)** —— 唯一挂载点是 `main.tsx` 的 `if (import.meta.env.DEV && typeof __MSW_ENABLED__ !== 'undefined' && __MSW_ENABLED__) { const { enableMocking } = await import('./mocks/browser') … }`;生产构建里 `DEV` 被 `vite.config.ts` 的 `define` 折成字面量 `false`,整段是**打包期死分支**,Rollup 不把 `./mocks/*` 记为依赖。实测:12 个产物逐个计 `msw` / `setupWorker` / `MockServiceWorker` / `mswjs` 均 **0 命中** —— `dist` 内无联调通道痕迹。

因此首屏只涨 57 B,归因是**入口模块表与 chunk 边界重排**(同一批共享模块在入口与懒加载 chunk 之间重新分配、压缩后字符串表随之变化),不含新增组件实现、新增运行时或新增依赖。**不是** `App` 容器、外壳组件或首页业务模块带进来的(第五轮已把 `App` 容器占增量的 91.6% 单独归因,本轮无同类增量)。

### 8.4 判据合规:`apps/docs/05` §8.1 的判据一、判据二(修订版)**均满足**

**判据一(入口 chunk 不含 ECharts,且全产物不含图表库)—— 满足。** 入口 `index-Cgt_O00Y.js` 内 `echarts` 0、`zrender` 0、`_zr` 0、`minsheng-tokens` 0;10 个 js 产物逐个计数同为 0。

**判据二(2026-11-17 修订版:入口组件实现指纹全 0 + 逐轮登记绝对值)—— 满足。**

- 指纹:入口内 `ant-btn` / `ant-table` / `ant-modal` / `ant-form` / `ant-select` / `ant-empty` / `ant-spin` / `ant-pagination` / `ant-drawer` / `ant-upload` 与 `rc-table` / `rc-picker` / `rc-field-form` / `rc-pagination` / `rc-drawer` **各 0**;`rc-notification` 2(`App` 容器自带的 message/notification 运行时,属预期)。
- 主题仍在:令牌主色 `1B5FDB` 命中 1。
- 绝对值登记:**本轮入口 568,039 raw / 186,636 gzip9**,相对第五轮补充复测 +57 / +33,增幅原因见 8.3(已按修订版要求写明)。
- 30% 比例只作观测值:本入口 raw 占 §8.1 登记的全量对照 1,666,806 的 **34.1%**、gzip9 占 521,331 的 **35.8%**;**不是红线**,红线是上面两条。

### 8.5 已知遗留与口径边界

- **已知遗留(长期趋势风险,不是当下风险)**:全仓 `test:coverage` 的行覆盖率**历史上长期紧贴 80% 阈值** —— 最早登记的 80.33% 距阈值只有 0.33 pt(约 26 行);**现状已不同:行覆盖 98.49%,离阈值 +18.49 pt**。所以这条遗留今后指**趋势风险**:新增代码若不带测试,行覆盖会重新向阈值滑落,并最终打穿门禁(是「打穿」,不是「缓慢逼近」);**当前不是风险状态**。
- **口径边界(已兑现)**:先前 80.33% 的主要拖低项就是 `apps/pc/src/mocks/**` 当时**全为 0%**(整个 `mocks/` 1,479 行一行未计,其中 9 个服务 handler 1,362 行),原因是那次运行(19:08:10)早于 `apps/pc/src/mocks/handlers/handlers.test.ts`(19:12:59),只统计到 74 个测试文件。纳入这份运行时测试后(现在 **75** 个测试文件 / **898** 用例),mocks 各文件升到 **91%~100%**(`delivery` 305/305、`prod` 172/172、`settle` 150/161、`trade` 100/109……),行覆盖随之到 **98.49%** —— 8.1 原先那句「保守读数、纳入后只会更高」**已兑现**。仍未覆盖的只剩 `mocks/browser.ts`(12 行,Service Worker 入口、jsdom 下不执行,属预期)。80.33% → 98.49% 两个读数在 8.1 并留,便于日后对照「同一工作树两次数值为何差这么多」。

### 8.6 复跑命令(逐条可复制)

```bash
# 1. 覆盖率(期望 exit 0;行/函数/分支各 ≥80,合计读 coverage/coverage-summary.json 的 total)
pnpm run test:coverage
# 2. 生产构建(期望 exit 0)
pnpm --filter @minsheng/pc build
# 3. 首屏三文件 raw + gzip9(文件名以 dist/index.html 实际引用为准)
cd apps/pc/dist && node -e 'const fs=require("node:fs"),z=require("node:zlib");for(const f of ["index.html","assets/index-Cgt_O00Y.js","assets/index-CVv2nIi0.css"]){const b=fs.readFileSync(f);console.log(f,"raw="+b.length,"gzip9="+z.gzipSync(b,{level:9}).length)}'
# 4. 判据一/二的指纹(期望除 rc-notification=2 外全 0)
cd apps/pc/dist/assets && node -e 'const fs=require("node:fs"),s=fs.readFileSync("index-Cgt_O00Y.js","utf8");for(const k of ["echarts","zrender","_zr","minsheng-tokens","1B5FDB","ant-btn","ant-table","ant-modal","ant-form","ant-select","ant-empty","ant-spin","ant-pagination","ant-drawer","ant-upload","rc-table","rc-picker","rc-field-form","rc-pagination","rc-drawer","rc-notification"]){console.log(k+"="+(s.split(k).length-1))}'
# 5. 联调通道不进产物(期望每个 js 产物都是 0;全部无命中时 grep 退出码为 1,属预期)
cd apps/pc/dist/assets && grep -c -E 'msw|setupWorker' *.js
```

---

*续写:2026-11-17 · 任务 6.3(覆盖率与首屏体积复测)· 数字采集于同一工作树,构建产物 `apps/pc/dist` 与 `coverage/coverage-summary.json` 可逐条复核*