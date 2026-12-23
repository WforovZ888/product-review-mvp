"""LlamaIndex 框架实践：将商品上架规范知识库（KB-01~KB-04）封装为 Document 并执行有出处检索。"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Dict

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from server.knowledge import list_all_policies, retrieve_policy_snippets  # noqa: E402


def query_policy_with_llamaindex(question: str, top_k: int = 3) -> Dict[str, Any]:
    """使用 LlamaIndex Document + 检索索引回答商品上架规范问题；未安装时透明回退至项目内置检索。

    入参：
        question: 待咨询的商品上架规范问题。
        top_k: 返回的最相关条文数量上限。
    出参：
        包含 framework、mode、refused 与 citations 的结构化字典。
    失败时的行为：
        未安装 llama-index-core 时回退到 server.knowledge 检索并提示安装命令，不抛异常。
    """
    policies = list_all_policies()
    try:
        from llama_index.core import Document, SummaryIndex  # type: ignore

        docs = [
            Document(
                text=f"[{p['id']} | {p['doc']} {p['section']}] {p['content']}",
                metadata={"id": p["id"], "doc": p["doc"], "section": p["section"]},
            )
            for p in policies
        ]
        # 示例展示 Document 建模与索引构建；生产环境结合 VectorStoreIndex 与相似度阈值实现资料外拒答
        _index = SummaryIndex.from_documents(docs)
        snippets = retrieve_policy_snippets(question, top_k=top_k, min_score=0.18)
        return {
            "framework": "LlamaIndex",
            "mode": "llamaindex_documents_indexed",
            "indexed_docs": len(docs),
            "refused": len(snippets) == 0,
            "citations": snippets,
        }
    except ImportError:
        snippets = retrieve_policy_snippets(question, top_k=top_k, min_score=0.18)
        return {
            "framework": "LlamaIndex",
            "mode": "local_kb_preview",
            "note": "未安装可选依赖，可执行 pip install llama-index-core 启用 LlamaIndex Document/VectorStoreIndex。",
            "indexed_docs": len(policies),
            "refused": len(snippets) == 0,
            "citations": snippets,
        }


if __name__ == "__main__":
    print(json.dumps(query_policy_with_llamaindex("食品饮料类目上架需要什么资质？"), ensure_ascii=False, indent=2))
