package com.msz.cred.pojo.entity;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * 标记「L1/L2 敏感列」：映射器必须经 AES-256-GCM 密文落库，响应体必须脱敏输出
 * （`er.md` §3 R-03、§6.1/§6.5「密文」标注、`er.md` §7.1/§7.5「安全」条目）。
 *
 * <p>放在实体的字段上而不是表/类上：同一实体既有密文列（{@code license_no}）也有非密文列
 * （{@code license_no_hash}），粒度必须到字段；注解在运行时保留，供反射测试断言
 * 「哪些列被标注加密、标注的是 L1 还是 L2」。</p>
 *
 * <p>等级口径（`er.md` §3 R-03）：L1 = 姓名/法人/身份证号等可直接识别自然人的信息；
 * L2 = 证照号/联系方式等需配合其他信息才能识别主体的信息。</p>
 */
@Documented
@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.FIELD)
public @interface Encrypted {

    /**
     * 敏感级别，取 {@code L1} 或 {@code L2}（`er.md` §3 R-03 的两档分级）。
     *
     * @return 级别字面量
     */
    String level();
}