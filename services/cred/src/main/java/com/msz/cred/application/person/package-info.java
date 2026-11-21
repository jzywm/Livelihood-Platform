/**
 * 人员一人一档用例（A-06）：建档（CRED-10）与档案点查（CRED-11）的流程编排。
 *
 * <p>本包只做「校准入参 → 实名判定 → 组装实体 → 调 DAO / 只读端口 → 返回 pojo/bo 结果」，不含 Web 类型、
 * 不拼脱敏串（脱敏唯一出处 {@code domain/service/MaskingPolicy}）、不持有事务边界
 * （design D3：两表原子写收在 {@code repository/PersonDao#onboard}）。</p>
 *
 * <p><b>实名来源</b>：3001（实名未完成）与 3010（年龄 &lt;16）都只依据 {@code application/port/AccPort}
 * 的实名回传（design D11 / R-12a：{@code er.md} 与契约都没有出生日期字段，年龄只能随实名回传）；
 * 本包不自建端口、不改契约。</p>
 */
package com.msz.cred.application.person;