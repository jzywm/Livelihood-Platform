package com.msz.acc.application.port;

/**
 * 人机验证挑战下发结果：挑战号、类型与按类型渲染的图片（PNG data URI）。
 *
 * <p>图片由服务端按挑战答案实时生成，只用于展示，**不包含答案**：</p>
 * <ul>
 *   <li>{@code IMAGE}：{@code image} 为 4 位字符图形验证码图片，其余两项为 {@code null}；</li>
 *   <li>{@code SLIDER}：{@code backgroundImage} 为带缺口背景图，{@code sliderImage} 为与缺口
 *       形状一致的拼图块（缺口横坐标即校验使用的偏移量），{@code image} 为 {@code null}。</li>
 * </ul>
 *
 * <p>字段按类型互斥（openapi {@code CaptchaChallenge} 的可选字段约定），校验仍由
 * {@link CaptchaPort#verify} 按服务端保存的答案执行，图片本身不参与校验。</p>
 */
public record CaptchaChallenge(String captchaId, String type, String image,
                               String backgroundImage, String sliderImage) {
}
