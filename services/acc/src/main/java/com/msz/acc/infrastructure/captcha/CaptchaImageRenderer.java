package com.msz.acc.infrastructure.captcha;

import javax.imageio.ImageIO;
import java.awt.BasicStroke;
import java.awt.Color;
import java.awt.Font;
import java.awt.FontMetrics;
import java.awt.GradientPaint;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.geom.Path2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Base64;
import java.util.concurrent.ThreadLocalRandom;

/**
 * 人机验证图片渲染器：服务端按挑战答案实时生成真实 PNG（{@code data:image/png;base64,...}）。
 *
 * <p>使用 JDK 自带 {@link BufferedImage} + {@link ImageIO} 离屏绘制，不引入第三方验证码 SDK，
 * 也不依赖外部静态资源；Spring Boot 默认 {@code java.awt.headless=true} 时同样可用。</p>
 *
 * <p><b>两态图片与答案的一致性</b>：</p>
 * <ul>
 *   <li>{@code IMAGE}：把 4 位答案字符绘制进图片（加干扰线/噪点/轻微旋转），前端展示后由用户识别回填；</li>
 *   <li>{@code SLIDER}：背景图的缺口横坐标即后端保存的期望偏移量（容差见
 *       {@link CaptchaService}），{@code sliderImage} 为从该缺口处裁出的拼图块（带透明背景），
 *       保证「拼图归位的位置」与校验答案一致。</li>
 * </ul>
 *
 * <p>所有随机元素只影响观感（颜色、干扰线），不影响缺口坐标与答案校验。</p>
 */
public final class CaptchaImageRenderer {

    /** 图片以 data URI 下发，前端 {@code <image :src>} 可直接渲染（小程序/浏览器均支持）。 */
    public static final String DATA_URI_PREFIX = "data:image/png;base64,";

    static final int IMAGE_WIDTH = 120;
    static final int IMAGE_HEIGHT = 44;
    static final int IMAGE_CODE_LENGTH = 4;

    static final int SLIDER_WIDTH = 320;
    static final int SLIDER_HEIGHT = 160;
    static final int SLIDER_PIECE_SIZE = 50;
    /** 滑块缺口的纵向位置（固定值，便于图片与答案位置稳定断言；校验只约束横向偏移）。 */
    static final int SLIDER_GAP_Y = 55;
    /** 滑块缺口填充色（不透明），测试据此断言缺口横坐标与后端答案一致。 */
    static final Color SLIDER_GAP_FILL = new Color(25, 28, 36);

    private static final Font CODE_FONT = new Font(Font.SANS_SERIF, Font.BOLD, 30);

    private CaptchaImageRenderer() {
    }

    /**
     * 渲染 4 位字符图形验证码 PNG（data URI）。
     *
     * @param code 服务端保存的 4 位答案（大写字母/数字）
     * @throws IllegalArgumentException 答案为空或长度不为 4
     */
    public static String renderImage(String code) {
        if (code == null || code.length() != IMAGE_CODE_LENGTH) {
            throw new IllegalArgumentException("图形验证码必须为 4 位字符");
        }
        ThreadLocalRandom random = ThreadLocalRandom.current();
        BufferedImage image = new BufferedImage(IMAGE_WIDTH, IMAGE_HEIGHT, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = image.createGraphics();
        try {
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING,
                    RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
            g.setColor(new Color(243 + random.nextInt(8), 246 + random.nextInt(7), 250));
            g.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);

            // 干扰线：与字符颜色相近但透明度较低，避免遮死字符
            g.setStroke(new BasicStroke(1.2f));
            for (int i = 0; i < 5; i++) {
                g.setColor(new Color(90 + random.nextInt(100), 90 + random.nextInt(100),
                        110 + random.nextInt(100), 110));
                g.drawLine(random.nextInt(IMAGE_WIDTH), random.nextInt(IMAGE_HEIGHT),
                        random.nextInt(IMAGE_WIDTH), random.nextInt(IMAGE_HEIGHT));
            }
            // 噪点
            for (int i = 0; i < 70; i++) {
                g.setColor(new Color(random.nextInt(200), random.nextInt(200), random.nextInt(200), 150));
                g.fillOval(random.nextInt(IMAGE_WIDTH), random.nextInt(IMAGE_HEIGHT), 2, 2);
            }

            // 4 个字符：等宽槽位 + 轻微旋转与上下抖动
            FontMetrics metrics = g.getFontMetrics(CODE_FONT);
            int slot = (IMAGE_WIDTH - 12) / IMAGE_CODE_LENGTH;
            for (int i = 0; i < IMAGE_CODE_LENGTH; i++) {
                char ch = code.charAt(i);
                int charWidth = metrics.charWidth(ch);
                int x = 8 + i * slot + Math.max(0, (slot - charWidth) / 2) + random.nextInt(3) - 1;
                int y = 31 + random.nextInt(5) - 2;
                Graphics2D cg = (Graphics2D) g.create();
                try {
                    cg.setFont(CODE_FONT);
                    cg.rotate((random.nextDouble() - 0.5) * 0.5, x + charWidth / 2.0, y - 10);
                    cg.setColor(new Color(20 + random.nextInt(70), 20 + random.nextInt(70),
                            40 + random.nextInt(70)));
                    cg.drawString(String.valueOf(ch), x, y);
                } finally {
                    cg.dispose();
                }
            }
        } finally {
            g.dispose();
        }
        return toPngDataUri(image);
    }

    /**
     * 渲染滑块验证码：返回背景图（缺口横坐标 = {@code offsetX}）与缺口拼图块。
     *
     * @param offsetX 后端保存的期望偏移量（缺口左边缘横坐标）
     * @throws IllegalArgumentException 缺口超出画布范围
     */
    public static SliderImages renderSlider(int offsetX) {
        if (offsetX < 0 || offsetX + SLIDER_PIECE_SIZE > SLIDER_WIDTH) {
            throw new IllegalArgumentException("滑块缺口横坐标越界: " + offsetX);
        }
        BufferedImage base = drawSliderBase();

        BufferedImage background = new BufferedImage(SLIDER_WIDTH, SLIDER_HEIGHT,
                BufferedImage.TYPE_INT_RGB);
        Graphics2D bg = background.createGraphics();
        try {
            bg.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            bg.drawImage(base, 0, 0, null);
            Path2D gap = pieceShape(offsetX, SLIDER_GAP_Y);
            bg.setColor(SLIDER_GAP_FILL);
            bg.fill(gap);
            bg.setColor(new Color(255, 255, 255, 220));
            bg.setStroke(new BasicStroke(2f));
            bg.draw(gap);
        } finally {
            bg.dispose();
        }

        BufferedImage piece = new BufferedImage(SLIDER_PIECE_SIZE, SLIDER_PIECE_SIZE,
                BufferedImage.TYPE_INT_ARGB);
        Graphics2D pg = piece.createGraphics();
        try {
            pg.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            pg.setClip(pieceShape(0, 0));
            pg.drawImage(base, 0, 0, SLIDER_PIECE_SIZE, SLIDER_PIECE_SIZE,
                    offsetX, SLIDER_GAP_Y, offsetX + SLIDER_PIECE_SIZE,
                    SLIDER_GAP_Y + SLIDER_PIECE_SIZE, null);
            pg.setColor(new Color(255, 255, 255, 40));
            pg.fill(pieceShape(0, 0));
            pg.setClip(null);
            pg.setColor(new Color(255, 255, 255, 230));
            pg.setStroke(new BasicStroke(2f));
            pg.draw(pieceShape(0, 0));
        } finally {
            pg.dispose();
        }

        return new SliderImages(toPngDataUri(background), toPngDataUri(piece));
    }

    /** 滑块图片结果（均为 PNG data URI）。 */
    public record SliderImages(String backgroundImage, String sliderImage) {
    }

    /** 绘制滑块底图（不含缺口）：随机渐变 + 半透明几何块 + 干扰线，每次请求观感不同。 */
    private static BufferedImage drawSliderBase() {
        ThreadLocalRandom random = ThreadLocalRandom.current();
        BufferedImage base = new BufferedImage(SLIDER_WIDTH, SLIDER_HEIGHT, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = base.createGraphics();
        try {
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            Color from = new Color(30 + random.nextInt(120), 70 + random.nextInt(120),
                    110 + random.nextInt(110));
            Color to = new Color(110 + random.nextInt(120), 30 + random.nextInt(120),
                    70 + random.nextInt(110));
            g.setPaint(new GradientPaint(0, 0, from, SLIDER_WIDTH, SLIDER_HEIGHT, to));
            g.fillRect(0, 0, SLIDER_WIDTH, SLIDER_HEIGHT);

            for (int i = 0; i < 12; i++) {
                g.setColor(new Color(random.nextInt(256), random.nextInt(256),
                        random.nextInt(256), 70 + random.nextInt(60)));
                int w = 30 + random.nextInt(110);
                int h = 20 + random.nextInt(80);
                int x = random.nextInt(SLIDER_WIDTH);
                int y = random.nextInt(SLIDER_HEIGHT);
                if (random.nextBoolean()) {
                    g.fillOval(x, y, w, h);
                } else {
                    g.fillRect(x, y, w, h);
                }
            }
            g.setStroke(new BasicStroke(1.5f));
            for (int i = 0; i < 8; i++) {
                g.setColor(new Color(230, 230, 230, 70));
                g.drawLine(random.nextInt(SLIDER_WIDTH), random.nextInt(SLIDER_HEIGHT),
                        random.nextInt(SLIDER_WIDTH), random.nextInt(SLIDER_HEIGHT));
            }
        } finally {
            g.dispose();
        }
        return base;
    }

    /**
     * 拼图块形状：正方形 + 顶部一个向内凹的 V 形缺口（全部位于 50×50 包围盒内，
     * 因此拼图块图像左上角与缺口左上角严格对齐，缺口横坐标就是 {@code offsetX}）。
     */
    private static Path2D pieceShape(double x, double y) {
        double s = SLIDER_PIECE_SIZE;
        Path2D.Double path = new Path2D.Double();
        path.moveTo(x, y);
        path.lineTo(x + 0.34 * s, y);
        path.quadTo(x + 0.5 * s, y + 0.28 * s, x + 0.66 * s, y);
        path.lineTo(x + s, y);
        path.lineTo(x + s, y + s);
        path.lineTo(x, y + s);
        path.closePath();
        return path;
    }

    /** 编码为 PNG data URI。 */
    private static String toPngDataUri(BufferedImage image) {
        try (ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            if (!ImageIO.write(image, "png", out)) {
                throw new IllegalStateException("验证码图片 PNG 编码器不可用");
            }
            return DATA_URI_PREFIX + Base64.getEncoder().encodeToString(out.toByteArray());
        } catch (IOException e) {
            throw new IllegalStateException("验证码图片编码失败", e);
        }
    }
}
