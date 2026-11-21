package com.msz.cred.application.merchant;

import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.support.CredBusinessException;

/**
 * 商户档案用例的入参归一（纯静态工具，无状态、无 IO）。
 *
 * <p><b>只做三件事</b>：必填文本的归一（缺失/空白 → 1001）、ACC 账户号 → 库内 {@code bigint}、
 * 关键词 → {@code LIKE} 模式串（{@code merchant_archive.name} 前缀/中缀匹配）。不含业务规则，
 * 术语与错误码一律取平台既有码（design D13：不新增码）。</p>
 */
final class MerchantSupport {

    /** MySQL {@code LIKE} 转义符（与 {@code MerchantArchiveMapper.selectPage} 的 {@code LIKE} 同口径）。 */
    private static final char LIKE_ESCAPE = '\\';

    private MerchantSupport() {
    }

    /**
     * 必填文本归一：去首尾空白，空白视同缺失。
     *
     * @param raw   入参原值（可空）
     * @param field 契约字段名（用于 1001 的说明，不含任何用户数据副本）
     * @return 去空白后的非空文本
     * @throws CredBusinessException 缺失或空白（1001 {@code PARAM_MISSING}）
     */
    static String requireText(String raw, String field) {
        if (raw == null || raw.isBlank()) {
            throw new CredBusinessException(ErrorCode.PARAM_MISSING, "缺少必填字段：" + field);
        }
        return raw.trim();
    }

    /** 可选文本归一：空白视同未提供（{@code null}）。 */
    static String optionalText(String raw) {
        return raw == null || raw.isBlank() ? null : raw.trim();
    }

    /**
     * ACC 账户号（{@code X-User-Id}，字符串）→ 库内 {@code merchant.account_id}（bigint）。
     *
     * <p>{@code X-User-Id} 是 ACC 账户号而非商户号（design D6），`er.md` §6.1 把 {@code account_id}
     * 定义为 bigint UNSIGNED，故此处只做十进制解析；非数字 → 1002（格式错误）。</p>
     */
    static long parseAccountId(String raw) {
        String text = requireText(raw, "X-User-Id");
        try {
            return Long.parseLong(text);
        } catch (NumberFormatException e) {
            throw new CredBusinessException(ErrorCode.PARAM_FORMAT, "账户号不是十进制数字：" + text);
        }
    }

    /**
     * 关键词 → {@code LIKE} 模式串（{@code %keyword%}）。
     *
     * <p>转义由应用层完成（{@code MerchantArchiveDao.selectPage} 的约定：本层不拼 SQL）：
     * 先转义 {@code \}、{@code %}、{@code _} 三个元字符，再包裹 {@code %}，避免调用方用
     * {@code %} 把查询放大成全表扫描或构造出非预期匹配。空白关键词 → {@code null}（不过滤）。</p>
     */
    static String likePattern(String keyword) {
        String text = optionalText(keyword);
        if (text == null) {
            return null;
        }
        StringBuilder escaped = new StringBuilder(text.length() + 8);
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c == LIKE_ESCAPE || c == '%' || c == '_') {
                escaped.append(LIKE_ESCAPE);
            }
            escaped.append(c);
        }
        return "%" + escaped + "%";
    }
}