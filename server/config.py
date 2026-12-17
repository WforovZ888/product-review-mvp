"""配置加载模块：统一从 config.yaml 与环境变量读取运行参数，禁止硬编码密钥。"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any, Dict

import yaml

# 项目根目录：用于解析 config.yaml、静态资源与日志文件路径
PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG_PATH = PROJECT_ROOT / "config.yaml"


def _parse_bool_env(raw_value: str, default: bool) -> bool:
    """解析布尔类型环境变量。

    入参：
        raw_value: 环境变量原始字符串。
        default: 当原始字符串为空或无法识别时的回退布尔值。
    出参：
        解析后的布尔值。
    失败时的行为：
        不抛异常，无法识别时安全回退为 default。
    """
    normalized = raw_value.strip().lower()
    if normalized in {"1", "true", "yes", "on"}:
        return True
    if normalized in {"0", "false", "no", "off"}:
        return False
    return default


def load_config(config_path: Path | None = None) -> Dict[str, Any]:
    """加载 YAML 配置并应用环境变量覆盖。

    入参：
        config_path: 可选的配置文件路径；为空时默认读取项目根目录下的 config.yaml。
    出参：
        合并环境变量后的完整配置字典。
    失败时的行为：
        当配置文件不存在或 YAML 语法非法时抛出 FileNotFoundError 或 ValueError，
        避免服务在缺失安全红线配置的情况下“带病启动”。
    """
    target_path = config_path or DEFAULT_CONFIG_PATH
    if not target_path.exists():
        raise FileNotFoundError(f"配置文件不存在：{target_path}")

    with target_path.open("r", encoding="utf-8") as fh:
        data = yaml.safe_load(fh)

    if not isinstance(data, dict):
        raise ValueError(f"配置文件内容必须是键值映射结构：{target_path}")

    llm_cfg = data.setdefault("llm", {})
    # 环境变量优先级高于 config.yaml，方便部署到云端或切换本地 Ollama 时不改动仓库文件
    if "LLM_ENABLED" in os.environ:
        llm_cfg["enabled"] = _parse_bool_env(os.environ["LLM_ENABLED"], bool(llm_cfg.get("enabled", True)))
    if os.environ.get("LLM_PROVIDER"):
        llm_cfg["provider"] = os.environ["LLM_PROVIDER"].strip()
    if os.environ.get("LLM_BASE_URL"):
        llm_cfg["base_url"] = os.environ["LLM_BASE_URL"].strip()
    if os.environ.get("LLM_MODEL"):
        llm_cfg["model"] = os.environ["LLM_MODEL"].strip()
    if os.environ.get("LLM_TIMEOUT"):
        try:
            llm_cfg["timeout_seconds"] = max(3, int(os.environ["LLM_TIMEOUT"]))
        except ValueError:
            # 超时时间解析失败时保留 YAML 默认值，避免非法环境变量导致服务崩溃
            pass

    # 若使用本地 Ollama 且未显式覆盖 require_api_key，自动免除密钥检查
    if str(llm_cfg.get("provider", "")).lower() == "ollama":
        llm_cfg["require_api_key"] = False

    return data


def resolve_api_key(config: Dict[str, Any]) -> str:
    """根据配置指定的环境变量名安全读取模型 API 密钥。

    入参：
        config: 由 load_config 返回的配置字典。
    出参：
        去除首尾空白的密钥字符串；未设置时返回空字符串。
    失败时的行为：
        不抛异常，未配置密钥时返回空串，由调用层决定降级或提示。
    """
    llm_cfg = config.get("llm", {})
    env_name = str(llm_cfg.get("api_key_env", "LLM_API_KEY")).strip() or "LLM_API_KEY"
    # 安全约束：仅从环境变量读取密钥，绝不从 config.yaml 读取明文 key
    return os.environ.get(env_name, "").strip()


def resolve_log_path(config: Dict[str, Any]) -> Path:
    """解析模型调用审计日志的绝对路径。

    入参：
        config: 由 load_config 返回的配置字典。
    出参：
        JSONL 日志文件的 Path 对象。
    失败时的行为：
        若配置缺少 logging.llm_calls_path，回退到 logs/llm_calls.jsonl。
    """
    rel = str(config.get("logging", {}).get("llm_calls_path", "logs/llm_calls.jsonl"))
    path = Path(rel)
    if not path.is_absolute():
        path = PROJECT_ROOT / path
    return path
