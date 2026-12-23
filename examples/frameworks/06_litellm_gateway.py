"""LiteLLM 框架实践：基于 config.yaml 统一路由本地 Ollama 与云端 DeepSeek/Qwen/OpenAI 模型。"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Dict

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from server.config import load_config, resolve_api_key  # noqa: E402


def build_litellm_route(config: Dict[str, Any]) -> Dict[str, Any]:
    """根据 config.yaml 与环境变量构造 LiteLLM 统一路由参数（零硬编码密钥）。

    入参：
        config: 项目统一配置字典。
    出参：
        包含 litellm_model、api_base、has_api_key 的路由描述字典。
    失败时的行为：
        配置缺省时回退到本地 Ollama 默认参数，不抛异常。
    """
    llm_cfg = config.get("llm", {})
    provider = str(llm_cfg.get("provider", "ollama")).lower()
    raw_model = str(llm_cfg.get("model", "qwen2.5:7b"))
    base_url = str(llm_cfg.get("base_url", "http://127.0.0.1:11434/v1"))

    if provider == "ollama":
        litellm_model = f"ollama/{raw_model}"
    elif "deepseek" in base_url.lower():
        litellm_model = f"deepseek/{raw_model}"
    else:
        litellm_model = f"openai/{raw_model}"

    return {
        "framework": "LiteLLM",
        "litellm_model": litellm_model,
        "api_base": base_url,
        "has_api_key": bool(resolve_api_key(config)),
        "timeout_seconds": int(llm_cfg.get("timeout_seconds", 30)),
    }


def call_with_litellm(question: str) -> Dict[str, Any]:
    """通过 LiteLLM 发起统一格式对话请求；未安装或未配置密钥时返回透明路由诊断。

    入参：
        question: 测试咨询问题。
    出参：
        调用结果或透明降级诊断信息字典。
    失败时的行为：
        未安装 litellm 或上游不可达时捕获异常并返回结构化错误说明，绝不泄露密钥。
    """
    cfg = load_config()
    route = build_litellm_route(cfg)
    api_key = resolve_api_key(cfg)

    try:
        import litellm  # type: ignore
    except ImportError:
        return {
            **route,
            "mode": "route_preview_without_pkg",
            "note": "未安装可选依赖，可执行 pip install litellm 启用多模型统一路由与自动回退。",
        }

    if not route["litellm_model"].startswith("ollama/") and not api_key:
        return {
            **route,
            "mode": "degraded_missing_key",
            "note": "检测到云端模型路由但未设置环境变量密钥，已按规范跳过外部请求。",
        }

    try:
        resp = litellm.completion(
            model=route["litellm_model"],
            api_base=route["api_base"],
            api_key=api_key or "ollama",
            timeout=route["timeout_seconds"],
            messages=[
                {"role": "system", "content": "你是商品上架规范助手，仅提供规范建议，禁止自动通过审核。"},
                {"role": "user", "content": question},
            ],
        )
        content = resp["choices"][0]["message"]["content"]
        return {**route, "mode": "real_litellm", "answer": content}
    except Exception as exc:  # noqa: BLE001
        return {**route, "mode": "degraded_runtime_error", "error": type(exc).__name__}


if __name__ == "__main__":
    print(json.dumps(call_with_litellm("待审核商品还能直接修改吗？"), ensure_ascii=False, indent=2))
