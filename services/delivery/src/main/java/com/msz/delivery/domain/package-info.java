/**
 * 领域层：领域模型、领域策略、领域异常（07 号 §1.1 / §4.2）。
 *
 * <p>依赖方向单向朝内：本层不得 import {@code controller} / {@code application} /
 * {@code repository} / {@code infrastructure} / {@code pojo} / {@code config}（G-06）。
 * 需要配置或外部能力时，由外层读取后作为参数传入。</p>
 */
package com.msz.delivery.domain;