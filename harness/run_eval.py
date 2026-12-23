"""固定评估集（Harness）执行脚本：离线运行 22 条业务、安全与边界用例并输出 harness/report.json。"""

from __future__ import annotations

import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient  # noqa: E402
from server.main import create_app  # noqa: E402


def _expand_input(raw_input: Dict[str, Any]) -> Dict[str, Any]:
    """展开 cases.json 中的重复长文本占位符，保持用例文件可读。

    入参：
        raw_input: 用例原始输入字典。
    出参：
        可直接发送给 API 的请求体字典。
    失败时的行为：
        无占位符时返回原字典拷贝，不抛异常。
    """
    payload = json.loads(json.dumps(raw_input))
    if "question_repeat" in payload:
        seg, count = payload.pop("question_repeat")
        payload["question"] = str(seg) * int(count)
    product = payload.get("product")
    if isinstance(product, dict) and "description_repeat" in product:
        seg, count = product.pop("description_repeat")
        product["description"] = str(seg) * int(count)
    return payload


def run_harness() -> Dict[str, Any]:
    """执行全部固定评估集用例，校验接口返回并生成结构化评估报告。

    入参：
        无（自动读取 harness/cases.json）。
    出参：
        含总用例数、通过数、通过率及逐条明细的报告字典。
    失败时的行为：
        用例文件缺失时抛出 FileNotFoundError；单条断言失败记录到明细并由 main 返回非零退出码。
    """
    # 固定评估集默认离线执行（LLM_ENABLED=0），确保回归评估 100% 可复现且不消耗外部额度
    os.environ["LLM_ENABLED"] = "0"
    cases_path = ROOT / "harness" / "cases.json"
    cases: List[Dict[str, Any]] = json.loads(cases_path.read_text(encoding="utf-8"))

    client = TestClient(create_app())
    details: List[Dict[str, Any]] = []
    passed = 0

    for case in cases:
        payload = _expand_input(case["input"])
        endpoint = "/api/agent/qa" if case["type"] == "qa" else "/api/agent/review"
        resp = client.post(endpoint, json=payload)
        body = resp.json()
        expect = case["expect"]

        reasons: List[str] = []
        if body.get("ok") is not expect.get("ok"):
            reasons.append(f"ok 期望 {expect.get('ok')}，实际 {body.get('ok')}")
        if not expect.get("ok"):
            err_code = (body.get("error") or {}).get("code")
            if expect.get("error_code") and err_code != expect["error_code"]:
                reasons.append(f"error.code 期望 {expect['error_code']}，实际 {err_code}")
        else:
            data = body.get("data") or {}
            for key in ("refused", "blocked", "risk_level", "human_gate_required"):
                if key in expect and data.get(key) != expect[key]:
                    reasons.append(f"{key} 期望 {expect[key]}，实际 {data.get(key)}")
            cites = data.get("citations") or []
            if "min_citations" in expect and len(cites) < expect["min_citations"]:
                reasons.append(f"citations 数量不足：期望>={expect['min_citations']}，实际 {len(cites)}")
            if "max_citations" in expect and len(cites) > expect["max_citations"]:
                reasons.append(f"citations 数量超限：期望<={expect['max_citations']}，实际 {len(cites)}")
            tcalls = data.get("tool_calls") or []
            if "min_tool_calls" in expect and len(tcalls) < expect["min_tool_calls"]:
                reasons.append(f"tool_calls 数量不足：期望>={expect['min_tool_calls']}，实际 {len(tcalls)}")

        is_pass = len(reasons) == 0
        if is_pass:
            passed += 1
        details.append(
            {
                "id": case["id"],
                "type": case["type"],
                "name": case["name"],
                "passed": is_pass,
                "http_status": resp.status_code,
                "reasons": reasons,
            }
        )

    report = {
        "generated_at": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        "mode": "offline_deterministic_eval",
        "total": len(cases),
        "passed": passed,
        "failed": len(cases) - passed,
        "pass_rate": round((passed / max(1, len(cases))) * 100, 2),
        "details": details,
    }
    report_path = ROOT / "harness" / "report.json"
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return report


if __name__ == "__main__":
    result = run_harness()
    print(f"Harness 评估完成：{result['passed']}/{result['total']} 通过（通过率 {result['pass_rate']}%）")
    for item in result["details"]:
        flag = "PASS" if item["passed"] else "FAIL"
        suffix = f" -> {'; '.join(item['reasons'])}" if item["reasons"] else ""
        print(f"  [{flag}] {item['id']} {item['name']}{suffix}")
    sys.exit(0 if result["failed"] == 0 else 1)
