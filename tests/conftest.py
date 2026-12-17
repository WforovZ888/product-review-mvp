"""pytest 配置：确保项目根目录在 sys.path 中，支持直接执行 pytest -q。"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
