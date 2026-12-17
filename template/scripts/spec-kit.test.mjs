import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, test } from 'node:test';
import { diagnose, routeRequest } from './spec-kit.mjs';
import { loadSpecKitConfig } from './spec-gates.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const temps = [];

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd, args) {
  return execFileSync('/usr/bin/git', args, { cwd, encoding: 'utf8' });
}

test('route 对高风险需求强制选择 spec-full，并记录命中信号', () => {
  const config = loadSpecKitConfig(join(ROOT, '..'));
  const result = routeRequest('直接修复订单状态机，并增加异步通知和事务并发控制', config);
  assert.equal(result.intent, 'implementation');
  assert.equal(result.workflow, 'spec-full');
  assert.equal(result.highRisk, true);
  assert.equal(result.overrideBlocked, true);
  assert.deepEqual(result.signals.map((signal) => signal.id), [
    'state_machine_refactor',
    'async_side_effect',
    'transaction_concurrency',
  ]);
});

test('route 对普通新能力推荐 spec-lite，对局部缺陷保持 direct-fix', () => {
  const config = loadSpecKitConfig(join(ROOT, '..'));
  const feature = routeRequest('新增供应商备注字段和列表展示', config);
  assert.equal(feature.workflow, 'spec-lite');
  assert.equal(feature.highRisk, false);

  const fix = routeRequest('修复订单详情页的文案拼写错误', config);
  assert.equal(fix.workflow, 'direct-fix');
  assert.equal(fix.intent, 'implementation');
  assert.equal(fix.confidence, 'high');
});

test('route 支持项目自定义风险信号', () => {
  const config = loadSpecKitConfig(join(ROOT, '..'));
  config.workflow.riskSignals = [{
    id: 'customer_data_export',
    label: '客户数据导出',
    patterns: ['导出客户数据', 'customer export'],
  }];
  config.workflow.fullSpecSignals.push('customer_data_export');
  const result = routeRequest('新增导出客户数据功能', config);
  assert.equal(result.workflow, 'spec-full');
  assert.equal(result.signals[0].id, 'customer_data_export');
});

test('doctor 报告 starter 接入缺口，并在补齐最小文件后恢复', () => {
  const base = mkdtempSync(join(tmpdir(), 'spec-kit-doctor-'));
  temps.push(base);
  mkdirSync(join(base, '.git'), { recursive: true });
  git(base, ['init', '-b', 'main']);
  writeFileSync(join(base, '.spec-kit.json'), JSON.stringify({
    version: 2,
    project: { name: 'demo', targetBranch: 'main', worktreeRequired: true },
    workflow: { default: 'direct-fix', fullSpecSignals: [], riskSignals: [] },
    presets: ['secrets-baseline'],
  }));
  let result = diagnose(base);
  assert.equal(result.status, 'FAIL');
  assert.ok(result.checks.some((item) => item.id === 'file:AGENTS.md' && item.status === 'FAIL'));

  for (const rel of [
    'AGENTS.md', 'WORKFLOW.md', 'scripts/spec-gates.mjs', 'scripts/spec-kit.mjs',
    '.agents/update.sh', '.agents/.starter-version', '.githooks/pre-commit', '.githooks/pre-push',
  ]) {
    mkdirSync(join(base, rel, '..'), { recursive: true });
    writeFileSync(join(base, rel), 'ok\n');
  }
  result = diagnose(base);
  assert.equal(result.status, 'WARN');
  assert.equal(existsSync(join(base, 'scripts/spec-kit.mjs')), true);
});
