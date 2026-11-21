"""测试公共装配：把 src 加入导入路径，并提供身份头/时钟等夹具。"""

import sys
from pathlib import Path

_SRC = Path(__file__).resolve().parents[1] / "src"
if str(_SRC) not in sys.path:
    sys.path.insert(0, str(_SRC))
