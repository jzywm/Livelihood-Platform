package com.msz.profile.pojo.vo;

/**
 * 商铺画像的一条特征（契约 {@code MerchantFeature}，任务 7.2）。
 *
 * <p>字段严格取 {@code services/profile/docs/openapi.yaml} 的 {@code MerchantFeature}：
 * {@code dimension}（特征维度）/ {@code value}（特征值，脱敏展示）/ {@code source}
 * （来源功能点，来源可查）。三字段均为契约 {@code required}。</p>
 *
 * <p>维度只使用 CRED 数据能支撑的四类：{@code 商铺信息} / {@code 购买者评价} / {@code 风险} /
 * {@code 信用}；CRED 契约没有卫生状况、溯源、后厨字段，故不输出这三类特征（不编造无源特征）。</p>
 *
 * @param dimension 特征维度（商铺信息 / 购买者评价 / 风险 / 信用）
 * @param value     特征值（脱敏展示；缺失项标 {@code unknown} / {@code 无记录}）
 * @param source    来源功能点（{@code A-02} 一店一档 / {@code A-07} 信用分）
 */
public record MerchantFeatureView(String dimension, String value, String source) {
}