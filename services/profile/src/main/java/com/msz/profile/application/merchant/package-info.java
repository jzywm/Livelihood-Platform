/**
 * 商铺画像用例：{@code GET /profile/merchants/{merchantId}}（M2 简化版，design D7）。
 *
 * <p>只做「经 {@code application/port/CredProfilePort} 读 CRED → 聚合特征 → 按信用分阈值派生
 * {@code riskLevel}」；不新增采集、不落商铺画像表、不把信用分写入本服务任何表（C8）。</p>
 */
package com.msz.profile.application.merchant;