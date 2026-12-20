# 课程提交清单

## 个人与项目信息

- 姓名：王嘉铭
- 学号：f25011136
- 课程：开源创新思维（课程序号 12428）
- 项目选题：商品上架与资料审核
- GitHub 主页：https://github.com/WforovZ888
- 项目仓库：https://github.com/WforovZ888/product-review-mvp
- 在线演示：https://wforovz888.github.io/product-review-mvp/
- 技术博客（CSDN）：https://blog.csdn.net/WforovZ/article/details/172792295 （主页：https://blog.csdn.net/WforovZ ）
- 技术博客（项目页）：https://wforovz888.github.io/product-review-mvp/blog.html
- 互测搭档：余鹏飞（f25011143）

## 项目与工程完成情况（v2.0）

- [x] 商品新建、编辑、草稿删除与已通过“新建变更草稿”
- [x] 商品主图类型校验、Canvas 压缩上传与移除
- [x] 必填项、价格/库存防留空、纯符号乱码拦截、长度上限（20–1000 字）与 SKU 查重
- [x] 字段级红字错误提示与自动聚焦首个错误字段
- [x] 待审核锁定、已通过永久锁定、驳回原因 ≥6 字必填与审计时间线
- [x] AI 审核助手：商品合规预审（驳回理由草稿）+ 规范有出处问答 + 资料外拒答 + 安全红线拦截
- [x] FastAPI 后端（`config.yaml` 外置配置、统一 JSON 结构、`logs/llm_calls.jsonl` 审计日志）
- [x] 移动端适配（保留核心状态列、toast 不遮挡底部导航）与 IME 友好搜索
- [x] 自动化验证：Node.js 10 项单测 + pytest 9 项 API 测试 + 22 条 Harness 评估集 + 端到端验证脚本
- [x] FDE 九阶段交付文档（00–06、项目一页纸、访谈数据、Mermaid 流程图）与企业报价包六件套（含全公式咬合 Excel）
- [x] MIT 开源许可证与完整六件套 README

## 需本人手动收尾的事项

- [ ] 将本仓库最新 v2.0 代码推送至 GitHub（`git push origin main`）并补填仓库 About 的 Website 与 Topics
- [x] 将 `docs/CSDN技术博客发布稿.md` 发布到 CSDN（已发布：`https://blog.csdn.net/WforovZ/article/details/172792295`），请将 `https://blog.csdn.net/WforovZ` 回填至课程表格 `G37`
- [ ] 完成**开源认知考核**并在课程表格 `I37` 用 WPS 嵌入证明截图
- [ ] 本人按 `docs/测试报告/实测与截图打卡指南.md` 实测并截图填入《自测报告》与《互测报告》，完成本人与余鹏飞手写签字后提交 `测试报告_f25011136_王嘉铭`
- [ ] 在余鹏飞的互测报告（`互测报告_f2501143_余鹏飞_王嘉铭.docx`）末尾核对并手写签字确认
- [ ] 将第 7 周开源许可证扫描报告 `f25011136-王嘉铭-apache-commons-cli-软件许可测试报告.docx` 上传至 GitHub 并向老师确认是否可复核 `F37` 分项得分
