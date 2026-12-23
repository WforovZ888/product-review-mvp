# 第七周开源许可合规扫描原始输出（Licensee.js v12.0.2）

本目录保存对 [apache/cordova-common](https://github.com/apache/cordova-common)（34 个生产依赖）执行 5 套许可策略扫描的原始输出文件，对应 Word 报告为上级目录中的 [`f25011136-王嘉铭-apache-cordova-common-软件许可测试报告.docx`](../f25011136-王嘉铭-apache-cordova-common-软件许可测试报告.docx)，总览说明见根目录 [`测试工具使用报告.md`](../../测试工具使用报告.md)。

| 文件 | 策略说明 | 扫描包数 | 通过 / 告警 |
|---|---|---:|---|
| `licensee-osi.ndjson` | OSI 认证许可白名单（`--osi`） | 34 | 34 / 0 |
| `licensee-permissive.ndjson` | 宽松协议白名单（Apache-2.0 / MIT / ISC） | 34 | 34 / 0 |
| `licensee-blueoak-silver.ndjson` | Blue Oak Council Silver 及以上 | 34 | 34 / 0 |
| `licensee-apache-only.ndjson` / `licensee-apache-only-errors.txt` | 严格单协议（仅 Apache-2.0） | 34 | 1 / 33 |
| `licensee-blueoak-gold.ndjson` / `licensee-blueoak-gold-errors.txt` | Blue Oak Council Gold 极严档 | 34 | 0 / 34 |
