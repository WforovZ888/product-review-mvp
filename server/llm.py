"""大模型调用客户端与审计日志模块：支持 Ollama 与 OpenAI 兼容 API，记录脱敏调用证据。"""

from __future__ import annotations

import json
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx

from server.config import resolve_api_key, resolve_log_path


def _now_iso() -> str:
    """获取当前 UTC ISO8601 时间戳。

    入参：
        无。
    出参：
        标准 ISO 时间字符串。
    失败时的行为：
        不抛异常。
    """
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def append_call_log(log_path: Path, entry: Dict[str, Any]) -> None:
    """将单次模型调用或安全拦截记录追加写入 JSONL 审计日志。

    入参：
        log_path: JSONL 日志文件绝对路径。
        entry: 脱敏后的日志字典（禁止包含 API Key 或真实用户隐私）。
    出参：
        无。
    失败时的行为：
        若日志目录不存在则自动创建；写入失败时捕获 OSError 避免阻断主请求。
    """
    try:
        log_path.parent.mkdir(parents=True, exist_ok=True)
        # 安全约束：写盘前强制剥离任何可能意外混入的密钥字段
        sanitized = {k: v for k, v in entry.items() if "key" not in k.lower() and "secret" not in k.lower()}
        with log_path.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(sanitized, ensure_ascii=False) + "\n")
    except OSError:
        pass


def read_recent_logs(log_path: Path, limit: int = 30) -> List[Dict[str, Any]]:
    """读取最近 N 条模型调用审计日志（按最新优先排序）。

    入参：
        log_path: JSONL 日志文件路径。
        limit: 最多返回的记录条数。
    出参：
        日志字典列表，最新记录在前。
    失败时的行为：
        日志文件不存在或存在损坏行时跳过坏行并返回有效记录列表，不抛异常。
    """
    if not log_path.exists():
        return []
    records: List[Dict[str, Any]] = []
    try:
        lines = log_path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return []
    for line in reversed(lines):
        if not line.strip():
            continue
        try:
            records.append(json.loads(line))
        except json.JSONDecodeError:
            continue
        if len(records) >= max(1, limit):
            break
    return records


def call_chat_completion(
    config: Dict[str, Any],
    task_type: str,
    system_prompt: str,
    user_prompt: str,
    override_base_url: Optional[str] = None,
    override_model: Optional[str] = None,
    override_api_key: Optional[str] = None,
) -> Dict[str, Any]:
    """调用 OpenAI 兼容 / Ollama 聊天补全接口，并自动写入脱敏审计日志。

    入参：
        config: 从 config.yaml 加载的完整配置字典。
        task_type: 调用任务类型标识（如 "qa" 或 "review"）。
        system_prompt: 系统角色与红线提示词。
        user_prompt: 业务输入与检索出的规范片段。
        override_base_url: 可选的请求级自定义模型地址（用于页面临时联调本地 Ollama 等）。
        override_model: 可选的请求级自定义模型名。
        override_api_key: 可选的请求级临时密钥（仅用于本次请求，绝不落盘或写入日志）。
    出参：
        包含 ok、used_real_llm、request_id、model、provider、latency_ms、content、reason 的字典。
    失败时的行为：
        网络超时、未配置密钥或上游返回非 200 时不抛未捕获异常，返回 ok=False 与明确 reason，
        同时记录真实失败日志，交由上层按配置决定是否降级。
    """
    llm_cfg = config.get("llm", {})
    log_path = resolve_log_path(config)
    request_id = f"req-{uuid.uuid4().hex[:10]}"
    provider = str(llm_cfg.get("provider", "openai_compatible"))
    base_url = (override_base_url or str(llm_cfg.get("base_url", ""))).strip().rstrip("/")
    model = (override_model or str(llm_cfg.get("model", ""))).strip() or "unknown-model"
    timeout = float(llm_cfg.get("timeout_seconds", 30))
    temperature = float(llm_cfg.get("temperature", 0.2))
    max_tokens = int(llm_cfg.get("max_tokens", 600))
    api_key = (override_api_key or "").strip() or resolve_api_key(config)
    is_local_ollama = "localhost:11434" in base_url or "127.0.0.1:11434" in base_url or provider.lower() == "ollama"
    require_key = bool(llm_cfg.get("require_api_key", True)) and not is_local_ollama

    # 权限与配置校验：关闭模型开关时直接返回，避免静默发起外部请求
    if not bool(llm_cfg.get("enabled", True)) and not override_base_url:
        result = {
            "ok": False,
            "used_real_llm": False,
            "request_id": request_id,
            "provider": provider,
            "model": model,
            "latency_ms": 0,
            "content": "",
            "reason": "LLM_DISABLED",
        }
        append_call_log(
            log_path,
            {
                "timestamp": _now_iso(),
                "request_id": request_id,
                "task_type": task_type,
                "status": "disabled",
                "provider": provider,
                "model": model,
                "latency_ms": 0,
                "prompt_chars": len(system_prompt) + len(user_prompt),
                "summary": "配置项 llm.enabled=false，未发起外部模型调用",
            },
        )
        return result

    # 密钥检查：非本地 Ollama 且未提供密钥时明确提示，不伪装成真实调用
    if require_key and not api_key:
        result = {
            "ok": False,
            "used_real_llm": False,
            "request_id": request_id,
            "provider": provider,
            "model": model,
            "latency_ms": 0,
            "content": "",
            "reason": "API_KEY_MISSING",
        }
        append_call_log(
            log_path,
            {
                "timestamp": _now_iso(),
                "request_id": request_id,
                "task_type": task_type,
                "status": "degraded_no_key",
                "provider": provider,
                "model": model,
                "latency_ms": 0,
                "prompt_chars": len(system_prompt) + len(user_prompt),
                "summary": "未配置环境变量 LLM_API_KEY（且非本地 Ollama），已降级为规则/原文模式",
            },
        )
        return result

    # 兼容直接传 /chat/completions 或只传 /v1 基础地址两种写法
    endpoint = base_url if base_url.endswith("/chat/completions") else f"{base_url}/chat/completions"
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    payload = {
        "model": model,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }

    started = time.perf_counter()
    try:
        with httpx.Client(timeout=timeout) as client:
            resp = client.post(endpoint, headers=headers, json=payload)
        latency_ms = int((time.perf_counter() - started) * 1000)

        if resp.status_code != 200:
            reason = f"HTTP_{resp.status_code}"
            append_call_log(
                log_path,
                {
                    "timestamp": _now_iso(),
                    "request_id": request_id,
                    "task_type": task_type,
                    "status": "llm_error",
                    "provider": provider,
                    "model": model,
                    "latency_ms": latency_ms,
                    "prompt_chars": len(system_prompt) + len(user_prompt),
                    "summary": f"上游模型返回异常状态码 {resp.status_code}",
                },
            )
            return {
                "ok": False,
                "used_real_llm": False,
                "request_id": request_id,
                "provider": provider,
                "model": model,
                "latency_ms": latency_ms,
                "content": "",
                "reason": reason,
            }

        body = resp.json()
        content = str(body.get("choices", [{}])[0].get("message", {}).get("content", "")).strip()
        if not content:
            raise ValueError("模型返回内容为空")

        append_call_log(
            log_path,
            {
                "timestamp": _now_iso(),
                "request_id": request_id,
                "task_type": task_type,
                "status": "real_llm",
                "provider": "ollama" if is_local_ollama else provider,
                "model": model,
                "latency_ms": latency_ms,
                "prompt_chars": len(system_prompt) + len(user_prompt),
                "response_chars": len(content),
                "summary": content[:90].replace("\n", " "),
            },
        )
        return {
            "ok": True,
            "used_real_llm": True,
            "request_id": request_id,
            "provider": "ollama" if is_local_ollama else provider,
            "model": model,
            "latency_ms": latency_ms,
            "content": content,
            "reason": "OK",
        }
    except Exception as exc:  # noqa: BLE001
        latency_ms = int((time.perf_counter() - started) * 1000)
        append_call_log(
            log_path,
            {
                "timestamp": _now_iso(),
                "request_id": request_id,
                "task_type": task_type,
                "status": "llm_error",
                "provider": provider,
                "model": model,
                "latency_ms": latency_ms,
                "prompt_chars": len(system_prompt) + len(user_prompt),
                "summary": f"模型调用失败：{type(exc).__name__}",
            },
        )
        return {
            "ok": False,
            "used_real_llm": False,
            "request_id": request_id,
            "provider": provider,
            "model": model,
            "latency_ms": latency_ms,
            "content": "",
            "reason": f"EXCEPTION_{type(exc).__name__}",
        }
