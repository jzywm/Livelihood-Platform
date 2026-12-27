import javax.imageio.ImageIO;
import java.awt.*;
import java.awt.geom.AffineTransform;
import java.awt.image.BufferedImage;
import java.io.File;
import java.util.*;
import java.util.List;

public class GlyphMatch {
  static final String ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  static final int N = 32;
  public static void main(String[] args) throws Exception {
    BufferedImage src = ImageIO.read(new File(args[0]));
    int W = src.getWidth(), H = src.getHeight();
    Map<Integer,List<int[]>> byColor = new LinkedHashMap<>();
    for (int y=0;y<H;y++) for (int x=0;x<W;x++) {
      int rgb = src.getRGB(x,y) & 0xFFFFFF;
      byColor.computeIfAbsent(rgb, k->new ArrayList<>()).add(new int[]{x,y});
    }
    List<Map.Entry<Integer,List<int[]>>> entries = new ArrayList<>(byColor.entrySet());
    entries.sort((a,b)->b.getValue().size()-a.getValue().size());
    int bg = entries.get(0).getKey();
    List<Map.Entry<Integer,List<int[]>>> glyphs = new ArrayList<>();
    for (int i=1;i<entries.size() && glyphs.size()<4;i++) if (entries.get(i).getValue().size()>=40) glyphs.add(entries.get(i));
    // sort by center x
    glyphs.sort(Comparator.comparingDouble(g -> { List<int[]> p=g.getValue(); double s=0; for(int[] q:p) s+=q[0]; return s/p.size(); }));
    System.out.println("image="+W+"x"+H+" bg="+String.format("%06X",bg));
    for (int gi=0; gi<glyphs.size(); gi++) {
      int color = glyphs.get(gi).getKey(); List<int[]> pts = glyphs.get(gi).getValue();
      int x0=9999,y0=9999,x1=-1,y1=-1; for(int[] q:pts){x0=Math.min(x0,q[0]);x1=Math.max(x1,q[0]);y0=Math.min(y0,q[1]);y1=Math.max(y1,q[1]);}
      boolean[][] target = normalize(pts, x0,y0,x1,y1);
      List<Map.Entry<String,Double>> scores = new ArrayList<>();
      for (char ch : ALPHABET.toCharArray()) {
        double best=0;
        for (double ang=-0.55; ang<=0.551; ang+=0.05) {
          boolean[][] cand = render(ch, ang);
          double s = iou(dilate(target), cand) * 0.5 + iou(target, dilate(cand)) * 0.5;
          if (s>best) best=s;
        }
        scores.add(new AbstractMap.SimpleEntry<>(""+ch,best));
      }
      scores.sort((a,b)->Double.compare(b.getValue(),a.getValue()));
      System.out.printf("glyph%d color=%06X pixels=%d bbox=(%d,%d)-(%d,%d) size=%dx%d top:", gi+1,color,pts.size(),x0,y0,x1,y1,x1-x0+1,y1-y0+1);
      for (int i=0;i<Math.min(5,scores.size());i++) System.out.printf(" %s=%.3f", scores.get(i).getKey(), scores.get(i).getValue());
      System.out.println();
    }
  }
  static boolean[][] normalize(List<int[]> pts, int x0,int y0,int x1,int y1) {
    int w=x1-x0+1, h=y1-y0+1; boolean[][] out=new boolean[N][N];
    for(int[] q: pts) { int nx=(int)Math.round((q[0]-x0)*(N-1.0)/Math.max(1,w-1)); int ny=(int)Math.round((q[1]-y0)*(N-1.0)/Math.max(1,h-1)); out[ny][nx]=true; }
    return out;
  }
  static boolean[][] render(char ch, double ang) throws Exception {
    Font font=new Font(Font.SANS_SERIF, Font.BOLD, 30);
    BufferedImage big=new BufferedImage(160,160,BufferedImage.TYPE_INT_ARGB);
    Graphics2D g=big.createGraphics();
    g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
    g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
    g.setColor(Color.WHITE); g.setFont(font);
    // rotate around a point near glyph center
    AffineTransform at=new AffineTransform();
    at.rotate(ang, 80, 75);
    g.setTransform(at);
    g.drawString(""+ch, 30, 95);
    g.dispose();
    int x0=9999,y0=9999,x1=-1,y1=-1; List<int[]> pts=new ArrayList<>();
    for(int y=0;y<160;y++) for(int x=0;x<160;x++) { int alpha=(big.getRGB(x,y)>>>24)&0xFF; if(alpha>128){ pts.add(new int[]{x,y}); x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);} }
    if (pts.isEmpty()) return new boolean[N][N];
    return normalize(pts,x0,y0,x1,y1);
  }
  static boolean[][] dilate(boolean[][] a) { boolean[][] b=new boolean[N][N]; for(int y=0;y<N;y++) for(int x=0;x<N;x++){ if(!a[y][x])continue; for(int dy=-1;dy<=1;dy++)for(int dx=-1;dx<=1;dx++){int yy=y+dy,xx=x+dx; if(yy>=0&&yy<N&&xx>=0&&xx<N)b[yy][xx]=true;} } return b; }
  static double iou(boolean[][] a, boolean[][] b) { double inter=0,uni=0; for(int y=0;y<N;y++) for(int x=0;x<N;x++){ if(a[y][x]&&b[y][x])inter++; if(a[y][x]||b[y][x])uni++; } return uni==0?0:inter/uni; }
}
