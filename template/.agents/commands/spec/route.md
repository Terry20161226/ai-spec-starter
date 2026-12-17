---
description: 根据自然语言需求输出研发意图、风险信号与推荐流程
---

运行：

`bash
node scripts/spec-kit.mjs route --request "$ARGUMENTS" --json
`

读取结果后按 workflow 进入 direct-fix、spec-lite 或 spec-full，并向用户说明命中的高风险信号。
