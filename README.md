# ai-spec-starter

[![CI](https://github.com/Terry20161226/ai-spec-starter/actions/workflows/ci.yml/badge.svg)](https://github.com/Terry20161226/ai-spec-starter/actions/workflows/ci.yml)
![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)

轻量、零外部依赖、多技术栈通用的 **AI Spec 驱动研发内核**。它把自然语言需求路由、风险分级、隔离开发和确定性门禁组合成一个可以注入现有 Git 仓库的 starter。

它解决的是研发流程的基础设施问题。业务规则、领域术语、构建命令和组织审批仍由接入项目自行定义，starter 只提供可迁移的执行边界。

统一控制台由 `scripts/spec-kit.mjs` 提供。`route` 输出研发意图、风险信号和推荐流程，`doctor` 检查配置、目标分支、Git Hook 和多 IDE 规则镜像。

## 包含什么

- **2+1 分级研发流（`WORKFLOW.md` + `.agents/skills/`）**：
  - `direct-fix`：默认入口，普通修复、展示调整与既有模式内功能直接做，不强行建文档。
  - `spec-lite`：单文件 `contract.yaml` 轻量规划，用于单域中等复杂度功能。
  - `spec-full`：命中数据库迁移、跨服务契约、状态机重构、权限模型、异步副作用或事务并发等高危边界时走完整 Spec 与活文档归档。
- **多 IDE 规范单一真源（`.agents/` + `update.sh`）**：只在 `.agents/` 维护一份 skills 与 commands，自动同步至 `.claude/`、`.qoder/`、`.codex/`，支持内容级 `--check`（已免疫 git mtime 误报）。
- **隔离沙箱与本地 Git Hooks（`scripts/create-worktree.sh` + `.githooks/`）**：强制隔离 Worktree 开发，提交前触发 `pre-commit`（`--staged` 增量秒级拦截），推送前触发 `pre-push`（分支、clean、committed diff）。
- **零依赖配置化静态门禁（`scripts/spec-gates.mjs` + `.spec-kit.json`）**：纯 Node.js 标准库实现，内置 5 个技术栈预设（Java Jakarta / TS 浮点精度与赋值红线 / SQL Flyway 冲突与不可变迁移守卫 / Python 安全与 `yaml.load` 检查 / 私钥防泄漏）、`.agents/` 镜像防漂移守卫、Spec 占位符守卫与 `customGuardrails`。
- **可追溯升级（`.agents/.starter-version`）**：重复执行 `init.sh` 只刷新框架内核与版本号（如 `0.2.3 -> 0.3.0`），不覆盖项目自定义配置与业务规格。

新增的高风险信号包括异步副作用和事务并发。项目可以在 `.spec-kit.json#workflow.riskSignals` 增加自己的领域术语，starter 内核不需要知道业务名称。

## 快速初始化到任意项目

```bash
# 在当前模板仓库根目录执行，指定目标业务项目路径：
bash ./init.sh /path/to/your-project

# 或显式指定主干分支与预设：
bash ./init.sh /path/to/your-project \
  --branch main \
  --presets java-jakarta,ts-no-float-money,sql-flyway,secrets-baseline
```

初始化前可以只查看将要写入的文件：

```bash
bash ./init.sh /path/to/your-project --dry-run
```

默认保留目标项目已有的 `AGENTS.md` 和 `.spec-kit.json`。需要替换这两个项目入口文件时显式使用 `--replace-project-files`。在 CI、共享检出或暂时不接入本地 Hook 的仓库中可以使用 `--no-hooks`。

初始化后可直接在目标项目运行：

```bash
# 创建隔离开发 worktree
bash scripts/create-worktree.sh add-example-feature

# 检查多 IDE 规范镜像
bash .agents/update.sh --check

# 检查已提交变更是否符合门禁（传 --staged 检查暂存区）
node scripts/spec-gates.mjs --json

# 判断一条需求应走哪一级流程
node scripts/spec-kit.mjs route --request "新增订单状态流转和异步通知" --json

# 检查 starter 是否完整接入
node scripts/spec-kit.mjs doctor --json
```

## 抽象边界

接入项目只需要关注三类内容：

- 在 `.spec-kit.json` 选择技术栈预设，并配置项目主干和工作区策略。
- 在 `AGENTS.md`、`.agents/skills/` 和 `openspec/` 补充项目事实、领域规则和长期规格。
- 在 `workflow.riskSignals` 增加项目特有的高风险术语，让路由器复用同一套流程内核识别业务风险。

starter 内核通过复制升级，不依赖目标项目的 Node 包管理器，也不要求目标项目改造现有构建系统。升级会覆盖框架脚本和通用规则，保留项目配置、领域技能和业务规格。

## 目录职责

| 目录或文件 | 责任 |
| --- | --- |
| `init.sh` | 初始化、升级、预览与安装选项 |
| `template/.spec-kit.json` | 项目配置、流程默认值和风险信号扩展点 |
| `template/scripts/spec-kit.mjs` | 流程路由与接入诊断 |
| `template/scripts/spec-gates.mjs` | 暂存区与提交差异的确定性门禁 |
| `template/.agents/` | AI 工具规则单一真源 |
| `template/.githooks/` | 提交前和推送前卡口 |

## 运行模板自检测试

```bash
node --test tests/starter.test.mjs template/scripts/spec-gates.test.mjs template/scripts/spec-kit.test.mjs
```
