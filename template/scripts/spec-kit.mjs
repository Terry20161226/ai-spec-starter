#!/usr/bin/env node
/**
 * ai-spec-starter 的项目级控制台。
 *
 * route 负责把自然语言需求映射到 intent、风险信号和研发流程。
 * doctor 负责确认 starter 是否完整接入目标仓库。
 * 只使用 Node.js 标准库，便于被 AI 工具、Git Hook 和 CI 直接调用。
 */

import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadSpecKitConfig, validateSpecKitConfig } from './spec-gates.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const GIT = '/usr/bin/git';

const BUILTIN_SIGNALS = [
  {
    id: 'database_migration',
    label: '数据库结构或迁移',
    patterns: ['数据库迁移', '数据库变更', '建表', '表结构变更', '迁移脚本', 'Flyway', 'migration', 'DDL', 'ALTER TABLE', 'schema migration'],
  },
  {
    id: 'cross_service_contract',
    label: '跨服务或跨模块契约',
    patterns: ['跨服务', '跨模块', 'API 契约', '接口契约', 'Feign', 'RPC', 'Dubbo', '跨仓', 'Runtime', '消息协议'],
  },
  {
    id: 'state_machine_refactor',
    label: '状态机或生命周期流转',
    patterns: ['状态机', '状态流转', '生命周期', '审批流', '流转规则', 'transition'],
  },
  {
    id: 'permission_model_change',
    label: '权限模型或数据可见范围',
    patterns: ['权限', '菜单', '按钮', '角色', '数据可见', '授权', 'permission', '越权'],
  },
  {
    id: 'async_side_effect',
    label: '异步副作用或消息一致性',
    patterns: ['异步', '消息', '事件', '通知', '重试', '幂等', '补偿', 'outbox', 'consumer'],
  },
  {
    id: 'transaction_concurrency',
    label: '事务边界或并发一致性',
    patterns: ['事务', '并发', '竞态', '锁', '预占', '一致性', '原子性', 'transaction', 'concurrency'],
  },
];

const ACTIONS = {
  'direct-fix': [
    '读取相关实现、调用链和既有测试',
    '在隔离 worktree 中实施最小修改',
    '运行受影响模块的精准验证',
  ],
  'spec-lite': [
    '建立 openspec/changes/<name>/contract.yaml',
    '实现契约范围内的功能并运行精准验证',
    '完成主规格同步或变更归档',
  ],
  'spec-full': [
    '先建立完整规划、领域契约和验收场景',
    '按任务范围实施并逐项保留验证证据',
    '同步主规格、归档变更并执行交付门禁',
  ],
};

function parseArgs(argv) {
  const args = { command: 'doctor', root: ROOT, json: false, request: '', help: false };
  let index = 0;
  if (argv[0] && !argv[0].startsWith('--')) args.command = argv[index++];
  while (index < argv.length) {
    const arg = argv[index++];
    if (arg === '--json') args.json = true;
    else if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--root' || arg === '--config' || arg === '--request') {
      const value = argv[index++];
      if (!value || value.startsWith('--')) throw new Error(arg + ' 缺少参数值');
      if (arg === '--request') args.request = value;
      else args.root = arg === '--root' ? resolve(value) : resolve(dirname(value));
    } else if (arg.startsWith('--')) {
      throw new Error('未知参数：' + arg);
    } else if (args.command === 'route' && !args.request) {
      args.request = arg;
    } else {
      throw new Error('无法识别参数：' + arg);
    }
  }
  return args;
}

function readConfig(root) {
  const configPath = join(root, '.spec-kit.json');
  if (existsSync(configPath) && readFileSync(configPath, 'utf8').includes('__PRESETS_JSON__')) {
    // starter 源仓库的模板配置尚未经过 init.sh 替换，路由命令仍应可用于演示。
    return loadSpecKitConfig(join(root, '.starter-default-config'));
  }
  const config = loadSpecKitConfig(root);
  const errors = validateSpecKitConfig(config);
  if (errors.length > 0) throw new Error('配置校验失败：' + errors.join('；'));
  return config;
}

function signalDefinitions(config) {
  const custom = new Map(BUILTIN_SIGNALS.map((signal) => [signal.id, signal]));
  for (const signal of config.workflow.riskSignals ?? []) {
    custom.set(signal.id, {
      id: signal.id,
      label: signal.label || signal.id,
      patterns: signal.patterns,
    });
  }
  return [...custom.values()];
}

function matchesSignal(request, signal) {
  const matchedPatterns = signal.patterns.filter((pattern) => new RegExp(pattern, 'i').test(request));
  return matchedPatterns.length > 0 ? { ...signal, matchedPatterns } : null;
}

function detectIntent(request) {
  if (/(分析|调查|影响|风险|梳理|analy[sz]e|impact|risk)/i.test(request)) return 'analysis';
  if (/(检查|审查|评审|review|verify|audit|回归)/i.test(request)) return 'review';
  if (/(提交|合并|推送|发布|交付|归档|deliver|merge|push|release)/i.test(request)) return 'delivery';
  if (/(实现|开发|修复|增加|新增|支持|改造|重构|优化|实现|implement|fix|build|refactor)/i.test(request)) return 'implementation';
  return 'development';
}

function explicitWorkflow(request) {
  if (/(spec[- ]?full|完整规划|完整流程)/i.test(request)) return 'spec-full';
  if (/(spec[- ]?lite|轻量规划|轻量流程)/i.test(request)) return 'spec-lite';
  if (/(direct[- ]?fix|直接开发|直接修复)/i.test(request)) return 'direct-fix';
  return null;
}

export function routeRequest(request, config) {
  const text = String(request ?? '').trim();
  if (!text) throw new Error('route 需要非空需求文本，请传 --request');

  const signals = signalDefinitions(config)
    .map((signal) => matchesSignal(text, signal))
    .filter(Boolean);
  const fullSignalIds = new Set(config.workflow.fullSpecSignals ?? []);
  const highRisk = signals.filter((signal) => fullSignalIds.has(signal.id));
  const explicit = explicitWorkflow(text);
  const intent = detectIntent(text);
  const likelyNewCapability = /(新增|增加|支持|建设|设计|改造|重构|优化|功能|能力|new feature|build)/i.test(text);

  let workflow = config.workflow.default;
  let confidence = 'low';
  let selection = 'project-default';
  if (highRisk.length > 0) {
    workflow = 'spec-full';
    confidence = 'high';
    selection = 'high-risk-signal';
  } else if (explicit) {
    workflow = explicit;
    confidence = 'high';
    selection = 'explicit-request';
  } else if (intent === 'analysis' || intent === 'review' || intent === 'delivery') {
    workflow = 'direct-fix';
    confidence = 'high';
    selection = 'read-only-or-delivery-intent';
  } else if (/(修复|bug|拼写|文案|样式|局部)/i.test(text) && workflow === 'direct-fix') {
    workflow = 'direct-fix';
    confidence = 'high';
    selection = 'local-fix-heuristic';
  } else if (likelyNewCapability && workflow === 'direct-fix') {
    workflow = 'spec-lite';
    confidence = 'medium';
    selection = 'new-capability-heuristic';
  }

  const blockedOverride = Boolean(explicit === 'direct-fix' && highRisk.length > 0);
  return {
    request: text,
    intent,
    workflow,
    confidence,
    selection,
    requestedWorkflow: explicit,
    highRisk: highRisk.length > 0,
    overrideBlocked: blockedOverride,
    signals: signals.map(({ id, label, matchedPatterns }) => ({ id, label, matchedPatterns })),
    actions: ACTIONS[workflow],
    rationale: highRisk.length > 0
      ? '命中项目配置中的完整流程风险信号，先完成规划与验收闭环。'
      : workflow === 'spec-lite'
        ? '需求表现为需要记录契约的新能力，但未命中完整流程风险信号。'
        : '需求未命中完整流程风险信号，按项目默认流程处理。',
  };
}

function runGit(root, args) {
  const result = spawnSync(GIT, args, { cwd: root, encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : '';
}

function gitSucceeds(root, args) {
  return spawnSync(GIT, args, { cwd: root, encoding: 'utf8' }).status === 0;
}

function check(id, status, message) {
  return { id, status, message };
}

export function diagnose(root) {
  const checks = [];
  let config = null;
  try {
    config = readConfig(root);
    checks.push(check('config', 'PASS', '.spec-kit.json 配置有效'));
  } catch (error) {
    checks.push(check('config', 'FAIL', error.message));
  }

  const required = [
    'AGENTS.md',
    'WORKFLOW.md',
    'scripts/spec-gates.mjs',
    'scripts/spec-kit.mjs',
    '.agents/update.sh',
    '.agents/.starter-version',
    '.githooks/pre-commit',
    '.githooks/pre-push',
  ];
  for (const rel of required) {
    checks.push(check('file:' + rel, existsSync(join(root, rel)) ? 'PASS' : 'FAIL',
      existsSync(join(root, rel)) ? rel + ' 已安装' : '缺少 ' + rel));
  }

  const gitRoot = runGit(root, ['rev-parse', '--show-toplevel']);
  checks.push(check('git-repository', gitRoot ? 'PASS' : 'FAIL', gitRoot ? '目标目录是 Git 仓库' : '目标目录不是 Git 仓库'));

  const branch = runGit(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  const targetBranch = config?.project?.targetBranch ?? 'main';
  checks.push(check('git-branch', branch ? 'PASS' : 'WARN', branch ? '当前分支：' + branch : '当前没有可解析的分支'));
  const targetExists = gitSucceeds(root, ['show-ref', '--verify', '--quiet', 'refs/heads/' + targetBranch])
    || gitSucceeds(root, ['show-ref', '--verify', '--quiet', 'refs/remotes/origin/' + targetBranch]);
  checks.push(check('target-branch', targetExists ? 'PASS' : 'WARN', targetExists
    ? '目标主干可解析：' + targetBranch
    : '未找到目标主干：' + targetBranch + '，首次初始化或浅仓库可暂时忽略'));

  const commonDir = runGit(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  if (commonDir) {
    for (const hook of ['pre-commit', 'pre-push']) {
      const hookPath = join(commonDir, 'hooks', hook);
      checks.push(check('hook:' + hook, existsSync(hookPath) ? 'PASS' : 'WARN',
        existsSync(hookPath) ? hook + ' 已接入' : hook + ' 尚未安装，请运行 scripts/install-git-hooks.sh'));
    }
  }

  if (existsSync(join(root, '.agents', 'update.sh'))) {
    const mirrors = spawnSync('bash', [join(root, '.agents', 'update.sh'), '--check'], { cwd: root, encoding: 'utf8' });
    checks.push(check('agent-mirrors', mirrors.status === 0 ? 'PASS' : 'WARN',
      mirrors.status === 0 ? 'AI 工具规则镜像一致' : 'AI 工具规则镜像存在缺失或漂移'));
  }

  const starterVersion = existsSync(join(root, '.agents', '.starter-version'))
    ? readFileSync(join(root, '.agents', '.starter-version'), 'utf8').trim()
    : 'unknown';
  const failures = checks.filter((item) => item.status === 'FAIL');
  const warnings = checks.filter((item) => item.status === 'WARN');
  return {
    status: failures.length > 0 ? 'FAIL' : warnings.length > 0 ? 'WARN' : 'PASS',
    root,
    starterVersion,
    targetBranch,
    checks,
  };
}

function usage() {
  return [
    '用法：node scripts/spec-kit.mjs <route|doctor> [参数]',
    '',
    'route  --request <需求文本> [--json]   输出 intent、风险信号和推荐流程',
    'doctor [--root <目录>] [--json]       检查 starter 接入、配置、Hook 和规则镜像',
    'version [--root <目录>]               输出当前 starter 版本',
  ].join('\n') + '\n';
}

function main(argv) {
  const args = parseArgs(argv);
  if (args.help) return { text: usage(), exitCode: 0 };
  if (args.command === 'route') {
    const result = routeRequest(args.request, readConfig(args.root));
    return { result, exitCode: 0 };
  }
  if (args.command === 'version') {
    const versionPath = join(args.root, '.agents', '.starter-version');
    return { result: { version: existsSync(versionPath) ? readFileSync(versionPath, 'utf8').trim() : 'unknown' }, exitCode: 0 };
  }
  if (args.command === 'doctor') {
    const result = diagnose(args.root);
    return { result, exitCode: result.status === 'FAIL' ? 1 : 0 };
  }
  throw new Error('未知命令：' + args.command);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const response = main(process.argv.slice(2));
    if (args.json && response.result) process.stdout.write(JSON.stringify(response.result, null, 2) + '\n');
    else process.stdout.write(response.result ? JSON.stringify(response.result, null, 2) + '\n' : response.text);
    process.exit(response.exitCode);
  } catch (error) {
    process.stderr.write('ERROR: ' + error.message + '\n');
    process.exit(1);
  }
}
