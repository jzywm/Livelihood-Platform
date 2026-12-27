"""W155 专用测试输入：生成带 aicore_redactions 声明的 20x20 PNG，以及无声明对照图。
不是外链占位图，不包含任何识别结果；仅用于触发去标识声明校验。
"""
from PIL import Image, PngImagePlugin
from pathlib import Path
import hashlib

out = Path(__file__).resolve().parent

def make(name, redactions=None):
    img = Image.new("RGB", (20, 20), (255, 255, 255))
    info = PngImagePlugin.PngInfo()
    if redactions is not None:
        info.add_text("aicore_redactions", redactions)
    path = out / name
    img.save(path, format="PNG", pnginfo=info)
    data = path.read_bytes()
    with Image.open(path) as check:
        h = hashlib.sha256(data).hexdigest()
        print(f"{name} size={len(data)} sha256={h} size_px={check.size} mode={check.mode} text={getattr(check, 'text', {})}")

make("aicore-declared-20x20.png", "face:1,1,1,1")
make("aicore-undeclared-20x20.png", None)
