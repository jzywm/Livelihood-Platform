/**
 * 商户档案应用层（G7 组：CRED-01~09）：入驻建档、找好店、监管核验、一店一档聚合、档案维护、
 * 价目公示、禁入承诺与禁购标记六类用例编排。
 *
 * <p><b>依赖方向（07 号 §2.5 / G-05）</b>：本包可依赖 {@code domain}、{@code pojo/{bo,dto}}、
 * {@code application/port}、{@code repository}；<b>不得</b>依赖 {@code controller} /
 * {@code infrastructure}。出向依赖（实名、OCR、OSS）一律经 {@code application/port} 接口注入。</p>
 *
 * <p><b>装配</b>：本包服务以 {@code @Service} 声明（{@code config/} 不在本组写域内），依赖的 DAO /
 * {@code IdGenerator} / 端口实现均由既有 {@code config/*Configuration} 暴露的 Bean 提供。</p>
 *
 * <p><b>事务边界</b>：跨表写用例（入驻三表、档案维护、价目版本推进）的原子性由
 * {@code repository/*Dao} 的「单方法单 session 单 commit」承载（design D3），本包不引事务管理器。</p>
 */
package com.msz.cred.application.merchant;