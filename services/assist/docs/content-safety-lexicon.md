# ASSIST 内容安全本地词库（M1 基线）

> 版本：v1.0 · 2026-11-10 · 状态：待合规会签
> 载体：[`src/assist/data/content_safety_terms.json`](../src/assist/data/content_safety_terms.json)
> 运行时：`ContentSafety.from_config()` 优先读 Nacos `assist.switches.content_safety_terms`；配置缺失/为空时回退本文件（随包发布）。
> 依据：PRD R-06 / J-06；`docs/design/产品设计文档.md` §7.4 大模型对话合规；tasks 9.4 / design G14。

## 1. 分类与条目

| 分类 | 含义 | 条目数（v1） | 处置 |
|---|---|---|---|
| `political` | 涉政违法内容 | 7 | 命中即拦截，记录审计事件（不含原文） |
| `porn` | 色情/性交易 | 7 | 拦截 |
| `violence` | 暴力/恐怖/武器 | 7 | 拦截 |
| `illegal_trade` | 赌博/诈骗/洗钱/假证/毒品等 | 13 | 拦截 |
| `minor_protection` | 未成年人保护 | 8 | 拦截；未成年人账号全量加严 |
| `data_abuse` | 个人信息买卖/开盒/人肉 | 4 | 拦截；与脱敏前置叠加 |

词条以 JSON 的 `terms[]` 为准；`category` / `severity` 供治理与复盘使用，运行时只取 `term`。

## 2. 匹配与处置口径

- 归一化：去空白 + 小写后做**子串**匹配（与现有 `ContentSafety.check` 一致）；
- 命中：返回 `blocked=True`，`reason=LOCAL_TERM:<term>`；上层把回答替换为固定话术，并写审计事件（事件不含对话原文）；
- 未成年：`minor=true` 全量加严；年龄未知时仅对 `娱乐/网吧/医美/酒类` 敏感品类加严（主 spec R1）；
- 外部通道：本地词库始终是**第一道闸**；外部审核故障时降级本地，不阻断普通问答。

## 3. 维护与发布

1. **Owner**：合规/内容安全负责人（唯一发布人）；业务域只提候选词。
2. **新增/修改**：必须给出法律或平台规则依据；不得加入个人信息、真实姓名、具体政治人物姓名。
3. **评审**：合规会签 → 版本号 +1 → 通过 Nacos `assist.switches.content_safety_terms` 灰度 → 全量；变更留痕。
4. **回滚**：Nacos 保留上一版，一键回滚；本文件同步更新版本与 `updated_at`。
5. **误伤处理**：命中后用户可走人工入口；误伤词条 24h 内评估，必要时先移除再补评审。

## 4. 外部内容安全通道（建议）

- 选型：国内持牌厂商（阿里云内容安全 / 腾讯云天御等），签数据合规协议、不用于训练；
- 只送**脱敏后文本**；超时 300ms、熔断、故障回退本地；
- 代码侧：实现 `assist.port.content_safety.ContentSafetyPort`，由组合根注入；开关 `assist.switches.content_safety_external`；
- 当前 M1：**只启用本地词库**；外部通道灰度前不打开开关。

## 5. 验收

- `tests/unit/test_content_safety.py::test_baseline_lexicon_is_packaged_and_categorized`（非空、去重、覆盖分类）
- `::test_baseline_lexicon_blocks_real_term`（真实词命中）
- `::test_from_config_empty_terms_falls_back_to_baseline`（空配置回退基线）
- `::test_external_failure_degrades_to_local_terms`（外部故障仍由本地拦截）

## 6. 待办

- 合规会签（`reviewer` 字段当前为待会签）；
- 词库扩充到运营评审版（建议按季度复盘命中率与误伤率）；
- 若启用外部通道，补厂商接口地址、密钥注入与超时/熔断压测。
