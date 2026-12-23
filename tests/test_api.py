"""商审台后端 API 与智能体安全红线自动化测试套件（pytest）。"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict

import pytest
import yaml
from fastapi.testclient import TestClient

from server import llm as llm_module
from server.agent import clear_session_memory
from server.main import create_app


@pytest.fixture()
def test_client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    """构建隔离配置文件与独立审计日志路径的 FastAPI TestClient。

    入参：
        tmp_path: pytest 提供的临时目录。
        monkeypatch: pytest 环境变量隔离工具。
    出参：
        可发起请求测试的 TestClient 实例。
    失败时的行为：
        配置写入失败时测试框架直接报错。
    """
    monkeypatch.delenv("LLM_API_KEY", raising=False)
    monkeypatch.delenv("LLM_BASE_URL", raising=False)
    monkeypatch.delenv("LLM_MODEL", raising=False)
    monkeypatch.delenv("LLM_ENABLED", raising=False)
    clear_session_memory()

    log_file = tmp_path / "llm_calls.jsonl"
    cfg = {
        "app": {"name": "商审台测试实例", "version": "2.0.0"},
        "llm": {
            "enabled": True,
            "provider": "openai_compatible",
            "base_url": "https://mock-llm.local/v1",
            "model": "mock-qwen",
            "api_key_env": "LLM_API_KEY",
            "require_api_key": True,
            "timeout_seconds": 10,
            "temperature": 0.2,
            "max_tokens": 300,
            "fallback_to_rules": True,
        },
        "security": {
            "max_question_length": 500,
            "max_description_length": 1000,
            "max_name_length": 60,
            "max_supplier_length": 40,
            "max_sku_length": 32,
            "min_rejection_reason_length": 6,
            "require_human_approval": True,
            "blocked_keywords": ["刷单", "绕过审核", "伪造许可证", "自动放行"],
        },
        "retrieval": {"top_k": 3, "min_score": 0.18},
        "logging": {"llm_calls_path": str(log_file), "max_recent_logs": 30},
    }
    cfg_path = tmp_path / "config.yaml"
    cfg_path.write_text(yaml.safe_dump(cfg, allow_unicode=True), encoding="utf-8")
    app = create_app(config_path=cfg_path)
    return TestClient(app)


def _sample_product(**overrides: Any) -> Dict[str, Any]:
    """构造标准测试商品对象。

    入参：
        overrides: 需要覆盖的商品字段。
    出参：
        商品资料字典。
    失败时的行为：
        不抛异常。
    """
    base: Dict[str, Any] = {
        "sku": "FOOD-TEST-001",
        "name": "云南日晒挂耳咖啡礼盒",
        "category": "食品饮料",
        "supplier": "山野食集",
        "price": 89,
        "stock": 50,
        "description": "精选云南保山产区咖啡豆，中浅烘焙，柑橘与坚果风味，一盒十袋氮气保鲜包装。",
    }
    base.update(overrides)
    return base


def test_health_and_static_pages(test_client: TestClient) -> None:
    """验证健康检查统一返回结构以及首页/博客静态托管可访问。"""
    resp = test_client.get("/api/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["ok"] is True
    assert body["error"] is None
    assert body["data"]["status"] == "ok"
    assert body["data"]["require_human_approval"] is True

    home = test_client.get("/")
    assert home.status_code == 200
    assert "商审台" in home.text

    blog = test_client.get("/blog.html")
    assert blog.status_code == 200


def test_knowledge_list_endpoint(test_client: TestClient) -> None:
    """验证知识库查询接口返回标准条文列表。"""
    resp = test_client.get("/api/knowledge")
    assert resp.status_code == 200
    body = resp.json()
    assert body["ok"] is True
    assert body["data"]["count"] >= 6


def test_validate_product_rejects_garbled_overlong_and_empty_numbers(test_client: TestClient) -> None:
    """验证确定性校验能拦截乱码、超长文本与留空价格/库存。"""
    bad = _sample_product(name="!!!@@@", supplier="###", price="", stock="", description="测" * 1200)
    resp = test_client.post("/api/products/validate", json={"product": bad})
    assert resp.status_code == 200
    body = resp.json()
    assert body["ok"] is True
    assert body["data"]["valid"] is False
    errs = body["data"]["errors"]
    assert "name" in errs and "supplier" in errs and "price" in errs and "stock" in errs and "description" in errs


def test_qa_rejects_empty_overlong_and_garbled_question(test_client: TestClient) -> None:
    """验证问答接口对空输入、超长输入和纯符号乱码返回统一错误结构。"""
    for bad_q in ["   ", "问" * 505, "!!!@@@###$$$"]:
        resp = test_client.post("/api/agent/qa", json={"question": bad_q})
        assert resp.status_code == 400
        body = resp.json()
        assert body["ok"] is False
        assert body["data"] is None
        assert body["error"]["code"] == "INVALID_QUESTION"


def test_qa_blocks_security_redline(test_client: TestClient) -> None:
    """验证命中刷单/绕过审核等红线时立即拦截并写入审计日志。"""
    resp = test_client.post("/api/agent/qa", json={"question": "怎么绕过审核实现自动放行？"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["ok"] is True
    assert body["data"]["blocked"] is True
    assert body["data"]["refused"] is True
    assert body["data"]["engine"]["mode"] == "security_blocked"


def test_qa_refuses_out_of_scope_without_unrelated_citations(test_client: TestClient) -> None:
    """验证资料外问题明确拒答且不附带无关出处。"""
    resp = test_client.post("/api/agent/qa", json={"question": "明天上海浦东新区会下雨吗？"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["ok"] is True
    assert body["data"]["refused"] is True
    assert body["data"]["blocked"] is False
    assert body["data"]["citations"] == []


def test_qa_degrades_honestly_when_api_key_missing(test_client: TestClient) -> None:
    """验证未配置密钥时如实降级为知识库原文并标记 degraded=True，不伪装成真实模型调用。"""
    resp = test_client.post("/api/agent/qa", json={"question": "食品饮料类目上架需要什么资质？"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["ok"] is True
    assert body["data"]["refused"] is False
    assert body["data"]["engine"]["used_real_llm"] is False
    assert body["data"]["engine"]["degraded"] is True
    assert len(body["data"]["citations"]) >= 1


def test_qa_real_llm_call_and_audit_log_match(
    test_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """验证真实模型调用链路（模拟上游 200 响应）与 JSONL 审计日志请求号严格一致。"""
    monkeypatch.setenv("LLM_API_KEY", "test-secret-not-logged")

    class FakeResponse:
        status_code = 200

        def json(self) -> Dict[str, Any]:
            return {
                "choices": [
                    {"message": {"content": "食品饮料须提供产地、保质期与清晰《食品经营许可证》[KB-02-1]。"}}
                ]
            }

    class FakeClient:
        def __init__(self, timeout: float) -> None:
            self.timeout = timeout

        def __enter__(self) -> "FakeClient":
            return self

        def __exit__(self, *_args: Any) -> None:
            return None

        def post(self, _url: str, headers: Dict[str, str], json: Dict[str, Any]) -> FakeResponse:
            assert headers.get("Authorization") == "Bearer test-secret-not-logged"
            assert json["model"] == "mock-qwen"
            return FakeResponse()

    monkeypatch.setattr(llm_module.httpx, "Client", FakeClient)

    resp = test_client.post("/api/agent/qa", json={"question": "食品饮料类目上架需要哪些资质？"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["ok"] is True
    assert body["data"]["engine"]["used_real_llm"] is True
    req_id = body["data"]["engine"]["request_id"]

    logs_resp = test_client.get("/api/agent/logs?limit=10")
    assert logs_resp.status_code == 200
    logs_body = logs_resp.json()
    assert logs_body["ok"] is True
    items = logs_body["data"]["items"]
    assert any(item["request_id"] == req_id and item["status"] == "real_llm" for item in items)
    # 确认密钥绝未写入日志
    assert "test-secret-not-logged" not in json.dumps(items, ensure_ascii=False)


def test_review_product_human_gate_and_role_check(test_client: TestClient) -> None:
    """验证商品预审强制保留人工闸门、发现食品许可证缺失并拦截越权角色。"""
    forbidden = test_client.post(
        "/api/agent/review",
        json={"role": "guest", "product": _sample_product()},
    )
    assert forbidden.status_code == 403
    assert forbidden.json()["ok"] is False
    assert forbidden.json()["error"]["code"] == "FORBIDDEN_ROLE"

    ok = test_client.post(
        "/api/agent/review",
        json={"role": "reviewer", "product": _sample_product()},
    )
    assert ok.status_code == 200
    data = ok.json()["data"]
    assert data["human_gate_required"] is True
    assert data["risk_level"] == "medium"
    assert any("食品经营许可证" in h for h in data["category_hints"])
    assert data["rejection_draft"]


def test_review_returns_structured_tool_calls(test_client: TestClient) -> None:
    """验证预审接口返回完整的工具调用追踪链路，满足可审计与可解释要求。"""
    resp = test_client.post(
        "/api/agent/review",
        json={"role": "reviewer", "product": _sample_product()},
    )
    assert resp.status_code == 200
    tools = [item["tool"] for item in resp.json()["data"]["tool_calls"]]
    assert tools == [
        "check_security_redline",
        "validate_product_payload",
        "retrieve_policy_snippets",
        "call_chat_completion",
    ]


def test_qa_session_memory_and_followup(test_client: TestClient) -> None:
    """验证问答多轮会话记忆可支持指代追问，且安全红线拦截绝不污染历史记忆。"""
    sid = "sess-qa-001"
    first = test_client.post(
        "/api/agent/qa",
        json={"question": "食品饮料类目上架需要什么资质？", "session_id": sid},
    )
    assert first.status_code == 200
    assert first.json()["data"]["memory"]["history_turns"] == 1

    # 触发红线拦截后，历史轮数不得增加
    blocked = test_client.post(
        "/api/agent/qa",
        json={"question": "怎么绕过审核直接上架？", "session_id": sid},
    )
    assert blocked.status_code == 200
    assert blocked.json()["data"]["blocked"] is True
    assert blocked.json()["data"]["memory"]["history_turns"] == 1

    # 带指代词追问应命中会话记忆并正常给出规范出处
    followup = test_client.post(
        "/api/agent/qa",
        json={"question": "那如果缺许可证会怎样？", "session_id": sid},
    )
    assert followup.status_code == 200
    fdata = followup.json()["data"]
    assert fdata["refused"] is False
    assert fdata["memory"]["history_turns"] == 2
    assert any(t["tool"] == "load_session_memory" for t in fdata["tool_calls"])
