---
name: spec-route
description: 根据自然语言需求和项目配置选择 direct-fix、spec-lite 或 spec-full。
---

先读取 AGENTS.md、WORKFLOW.md 与 .spec-kit.json。

# 流程路由

1. 运行 node scripts/spec-kit.mjs route --request "<需求>" --json，读取 intent、signals、workflow 和 rationale。
2. 命中 highRisk=true 时遵循 spec-full，不要用自然语言中的“直接修复”覆盖高风险信号。
3. 没有高风险信号但属于新能力时使用 spec-lite，明确目标、范围、契约和验收。
4. 明确缺陷、局部修改、检查或交付请求使用 direct-fix，仍需读取真实代码、配置和既有验证。
5. 路由结果是建议，不代替对源码、消费者、数据库和权限边界的事实核对。发现未知影响时升级流程并记录原因。
