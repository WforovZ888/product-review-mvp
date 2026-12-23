"""LangChain 框架实践：使用 PromptTemplate + ChatOpenAI 构建商品上架合规预审链。"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Dict

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from server.agent import check_security_redline, validate_product_payload  # noqa: E402
from server.config import load_config, resolve_api_key  # noqa: E402


def run_langchain_review(product: Dict[str, Any]) -> Dict[str, Any]:
    """基于 LangChain LCEL 链执行商品上架资料预审，并强制保留人工确认闸门。

    入参：
        product: 待预审商品资料字典。
    出参：
        统一结构的结果字典（含 framework、risk_issues、suggestion、human_gate_required）。
    失败时的行为：
        未安装 langchain_openai 或未配置密钥时返回明确提示，不抛未捕获异常。
    """
    cfg = load_config()
    combined = f"{product.get('name', '')} {product.get('description', '')}"

    # 安全审查：进入模型链前先做红线词阻断，防止模型生成绕过审核话术
    hit = check_security_redline(combined, cfg)
    if hit:
        return {
            "framework": "LangChain",
            "blocked": True,
            "human_gate_required": True,
            "suggestion": f"命中合规红线关键词“{hit}”，已阻断模型调用并转人工核查。",
        }

    field_errors = validate_product_payload(product, cfg)

    try:
        from langchain_core.prompts import ChatPromptTemplate  # type: ignore
        from langchain_openai import ChatOpenAI  # type: ignore
    except ImportError:
        return {
            "framework": "LangChain",
            "ready": False,
            "field_errors": field_errors,
            "human_gate_required": True,
            "note": "未安装可选依赖，请执行 pip install langchain-core langchain-openai 后运行真实链调用。",
        }

    llm_cfg = cfg.get("llm", {})
    api_key = resolve_api_key(cfg) or "ollama"
    prompt = ChatPromptTemplate.from_messages(
        [
            ("system", "你是电商商品上架预审助手，只能给出风险提示与驳回草稿，禁止自动通过或自动驳回。"),
            ("human", "商品名称：{name}\n类目：{category}\n详情：{description}\n规则预检问题：{issues}"),
        ]
    )
    model = ChatOpenAI(
        model=str(llm_cfg.get("model", "qwen2.5:7b")),
        base_url=str(llm_cfg.get("base_url", "http://127.0.0.1:11434/v1")),
        api_key=api_key,
        temperature=float(llm_cfg.get("temperature", 0.2)),
    )
    chain = prompt | model
    response = chain.invoke(
        {
            "name": product.get("name", ""),
            "category": product.get("category", ""),
            "description": product.get("description", ""),
            "issues": list(field_errors.values()) or ["无硬性字段错误"],
        }
    )
    # 人工确认闸门：仅返回参考意见，严禁直接修改商品审批状态
    return {
        "framework": "LangChain",
        "ready": True,
        "field_errors": field_errors,
        "human_gate_required": True,
        "suggestion": getattr(response, "content", str(response)),
    }


if __name__ == "__main__":
    sample = {
        "sku": "LC-FOOD-01",
        "name": "云南手冲挂耳咖啡礼盒",
        "category": "食品饮料",
        "supplier": "山野食集",
        "price": 89,
        "stock": 50,
        "description": "精选云南产区咖啡豆，中浅烘焙，氮气独立包装十袋装，适合日常办公冲泡。",
    }
    print(json.dumps(run_langchain_review(sample), ensure_ascii=False, indent=2))
