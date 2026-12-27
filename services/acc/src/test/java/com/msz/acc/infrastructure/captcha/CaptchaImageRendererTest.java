package com.msz.acc.infrastructure.captcha;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Arrays;
import java.util.Base64;
import java.util.HashSet;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * CaptchaImageRenderer：真实 PNG 出图、尺寸、缺口横坐标与期望偏移一致、拼图块透明背景。
 */
class CaptchaImageRendererTest {

    private static final byte[] PNG_MAGIC = {
            (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A
    };

    @Test
    @DisplayName("IMAGE：4 位字符渲染为 120×44 的真实 PNG data URI，颜色丰富（非空白图）")
    void ut_imageIsRealPng() throws Exception {
        BufferedImage image = decode(CaptchaImageRenderer.renderImage("A2B3"));

        assertThat(image.getWidth()).isEqualTo(CaptchaImageRenderer.IMAGE_WIDTH);
        assertThat(image.getHeight()).isEqualTo(CaptchaImageRenderer.IMAGE_HEIGHT);
        Set<Integer> colors = new HashSet<>();
        for (int y = 0; y < image.getHeight(); y++) {
            for (int x = 0; x < image.getWidth(); x++) {
                colors.add(image.getRGB(x, y) & 0xFFFFFF);
            }
        }
        // 背景 + 干扰线 + 噪点 + 字符 → 必然是多色图；纯色/空白占位图会失败
        assertThat(colors.size()).isGreaterThan(40);
    }

    @Test
    @DisplayName("IMAGE：不同答案生成的图片不同；非法答案（null/非 4 位）拒绝")
    void ut_imageValidation() {
        String first = CaptchaImageRenderer.renderImage("AAAA");
        String second = CaptchaImageRenderer.renderImage("BBBB");
        assertThat(first).startsWith(CaptchaImageRenderer.DATA_URI_PREFIX);
        assertThat(second).startsWith(CaptchaImageRenderer.DATA_URI_PREFIX);
        assertThat(second).isNotEqualTo(first);

        assertThatThrownBy(() -> CaptchaImageRenderer.renderImage(null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> CaptchaImageRenderer.renderImage("ABC"))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("SLIDER：背景图 320×160、拼图块 50×50，均为真实 PNG data URI")
    void ut_sliderImagesAreRealPng() throws Exception {
        CaptchaImageRenderer.SliderImages images = CaptchaImageRenderer.renderSlider(137);

        BufferedImage background = decode(images.backgroundImage());
        BufferedImage piece = decode(images.sliderImage());
        assertThat(background.getWidth()).isEqualTo(CaptchaImageRenderer.SLIDER_WIDTH);
        assertThat(background.getHeight()).isEqualTo(CaptchaImageRenderer.SLIDER_HEIGHT);
        assertThat(piece.getWidth()).isEqualTo(CaptchaImageRenderer.SLIDER_PIECE_SIZE);
        assertThat(piece.getHeight()).isEqualTo(CaptchaImageRenderer.SLIDER_PIECE_SIZE);
    }

    @Test
    @DisplayName("SLIDER：背景图缺口的横向位置严格等于偏移量（100/137/199 均已定位）")
    void ut_sliderGapMatchesOffset() throws Exception {
        for (int offset : new int[]{100, 137, 199}) {
            CaptchaImageRenderer.SliderImages images = CaptchaImageRenderer.renderSlider(offset);
            BufferedImage background = decode(images.backgroundImage());

            int y = CaptchaImageRenderer.SLIDER_GAP_Y + CaptchaImageRenderer.SLIDER_PIECE_SIZE / 2;
            int fill = CaptchaImageRenderer.SLIDER_GAP_FILL.getRGB() & 0xFFFFFF;
            int runStart = -1;
            int runEnd = -1;
            int bestStart = -1;
            int bestEnd = -1;
            for (int x = 0; x < background.getWidth(); x++) {
                boolean isFill = (background.getRGB(x, y) & 0xFFFFFF) == fill;
                if (isFill && runStart < 0) {
                    runStart = x;
                }
                if (isFill) {
                    runEnd = x;
                }
                if ((!isFill || x == background.getWidth() - 1) && runStart >= 0) {
                    if (runEnd - runStart > bestEnd - bestStart) {
                        bestStart = runStart;
                        bestEnd = runEnd;
                    }
                    runStart = -1;
                    runEnd = -1;
                }
            }
            assertThat(bestStart)
                    .as("缺口左边缘（offset=%d）", offset)
                    .isBetween(offset, offset + 2);
            assertThat(bestEnd)
                    .as("缺口右边缘（offset=%d）", offset)
                    .isBetween(offset + CaptchaImageRenderer.SLIDER_PIECE_SIZE - 3,
                            offset + CaptchaImageRenderer.SLIDER_PIECE_SIZE - 1);
        }
    }

    @Test
    @DisplayName("SLIDER：拼图块透明背景 + 顶部 V 形凹口；内部为不透明底图像素")
    void ut_sliderPieceShape() throws Exception {
        BufferedImage piece = decode(CaptchaImageRenderer.renderSlider(150).sliderImage());

        // 凹口顶部中心（25, 1）应在形状之外 → 全透明
        assertThat(new Color(piece.getRGB(25, 1), true).getAlpha()).isZero();
        // 拼图块中心与左上区域在形状内 → 不透明
        assertThat(new Color(piece.getRGB(25, 25), true).getAlpha()).isPositive();
        assertThat(new Color(piece.getRGB(10, 10), true).getAlpha()).isPositive();

        int visible = 0;
        for (int y = 0; y < piece.getHeight(); y++) {
            for (int x = 0; x < piece.getWidth(); x++) {
                if (new Color(piece.getRGB(x, y), true).getAlpha() > 0) {
                    visible++;
                }
            }
        }
        // 50×50 去掉顶部凹口后仍应保留绝大部分像素（非空/非整块透明）
        assertThat(visible).isBetween(2000, 2500);
    }

    @Test
    @DisplayName("SLIDER：非法偏移（越界）拒绝；边界值 0 与 270 可渲染")
    void ut_sliderOffsetValidation() {
        assertThatThrownBy(() -> CaptchaImageRenderer.renderSlider(-1))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> CaptchaImageRenderer.renderSlider(271))
                .isInstanceOf(IllegalArgumentException.class);

        assertThat(CaptchaImageRenderer.renderSlider(0).backgroundImage())
                .startsWith(CaptchaImageRenderer.DATA_URI_PREFIX);
        assertThat(CaptchaImageRenderer.renderSlider(270).sliderImage())
                .startsWith(CaptchaImageRenderer.DATA_URI_PREFIX);
    }

    private static BufferedImage decode(String dataUri) throws IOException {
        assertThat(dataUri).startsWith(CaptchaImageRenderer.DATA_URI_PREFIX);
        byte[] png = Base64.getDecoder()
                .decode(dataUri.substring(CaptchaImageRenderer.DATA_URI_PREFIX.length()));
        assertThat(Arrays.copyOf(png, PNG_MAGIC.length)).isEqualTo(PNG_MAGIC);
        BufferedImage image = ImageIO.read(new ByteArrayInputStream(png));
        assertThat(image).as("PNG 应可被 ImageIO 解码").isNotNull();
        return image;
    }
}
