import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { readPlan } from '../dist/planning/reader.js';
import { captureSnapshot } from '../dist/snapshot/capture.js';
import { prepareDeclaredPlanningTask } from '../dist/orchestrator/planner.js';
import { setupRuntimeFixture } from '../../../tests/fixtures/fake-executor/fixture.mjs';

const configuration = (changes = {}) => ({ schemaVersion: 1,
  scope: { files: ['src/feature.ts', 'tests/feature.test.mjs'], directories: [],
    archivePath: 'docs/plan/archive/M1/A.md', ...changes.scope },
  verification: { sources: [], commands: [{ id: 'check', purpose: 'full', criteria: [1, 2], writableArtifacts: [] }],
    manual: [], ...changes.verification } });

async function prepare(fixture, config) {
  const path = join(fixture.root, 'docs/plan/tasks/A.md');
  const original = await readFile(path, 'utf8');
  await writeFile(path, `${original}\n## Runtime 配置\n\n\`\`\`dhr-runtime\n${JSON.stringify(config)}\n\`\`\`\n`);
  const plan = await readPlan(fixture.project);
  const task = plan.tasks.find((item) => item.id === 'A');
  assert.ok(task);
  const before = await captureSnapshot({ project: fixture.project, runId: 'planner-test',
    protocolSource: fixture.services.protocolSource, adapterConfigHash: fixture.services.adapterConfigHash,
    currentTaskPath: task.taskPath, planningReferences: plan.references });
  return { path, before, input: { project: fixture.project, plan, task, before } };
}

test('declared Planning Task freezes exact impact paths and confirmed verification', async (t) => {
  const fixture = await setupRuntimeFixture(t);
  const { input } = await prepare(fixture, configuration());
  const prepared = await prepareDeclaredPlanningTask(input);
  assert.deepEqual(prepared.scope.files, ['src/feature.ts', 'tests/feature.test.mjs']);
  assert.equal(prepared.scope.planning.archiveIndexPath, 'docs/plan/archive/M1/README.md');
  assert.deepEqual(prepared.acceptance.map((item) => item.id), ['criterion-1', 'criterion-2']);
  assert.deepEqual(prepared.verificationPlan.commands[0].acceptanceIds, ['criterion-1', 'criterion-2']);
  assert.deepEqual(prepared.verificationPlan.sources.map((item) => item.path), ['HARNESS.md', 'docs/plan/tasks/A.md']);
});

test('declaration cannot enlarge the Task impact scope', async (t) => {
  const fixture = await setupRuntimeFixture(t);
  const widened = await prepare(fixture, configuration({ scope: { files: ['src/feature.ts', 'tests/feature.test.mjs', 'src/private.ts'] } }));
  await assert.rejects(() => prepareDeclaredPlanningTask(widened.input), { code: 'UNSUPPORTED_PLAN_FORMAT' });
});

test('declaration cannot invoke a command absent from confirmed HARNESS', async (t) => {
  const fixture = await setupRuntimeFixture(t);
  const { input } = await prepare(fixture, configuration({ verification: { sources: [],
    commands: [{ id: 'check', purpose: 'test', criteria: [1, 2], writableArtifacts: [] }], manual: [] } }));
  await assert.rejects(() => prepareDeclaredPlanningTask(input), { code: 'UNSUPPORTED_PLAN_FORMAT' });
});

test('Task byte drift after snapshot blocks runtime preparation', async (t) => {
  const fixture = await setupRuntimeFixture(t);
  const { path, input } = await prepare(fixture, configuration());
  await writeFile(path, `${await readFile(path, 'utf8')}\nchanged after snapshot\n`);
  await assert.rejects(() => prepareDeclaredPlanningTask(input), { code: 'DRIFT_DETECTED' });
});

test('manual Planning packets require an explicit runtime handoff before automatic dispatch', async t => {
  const fixture = await setupRuntimeFixture(t);
  const { path, input } = await prepare(fixture, configuration());
  const original = (await readFile(path, 'utf8')).split('\n## Runtime 配置')[0];
  await writeFile(path, original);
  const plan = await readPlan(fixture.project);
  const before = await captureSnapshot({ project: fixture.project, runId: 'planner-missing-declaration',
    protocolSource: fixture.services.protocolSource, adapterConfigHash: fixture.services.adapterConfigHash,
    currentTaskPath: path, planningReferences: plan.references });
  await assert.rejects(prepareDeclaredPlanningTask({ ...input, plan, before }), error => {
    assert.equal(error.code, 'UNSUPPORTED_PLAN_FORMAT');
    assert.match(error.message, /Runtime 配置/u);
    assert.match(error.message, /dhr-runtime/u);
    assert.match(error.message, /dev-harness-planning/u);
    return true;
  });
});

for (const [name, candidate, link, permitted] of [
  ['next global number', 'A.closure-2.md', 'A.md', true],
  ['skipped number', 'A.closure-3.md', 'A.md', false],
  ['reused first name', 'A.md', 'A.md', false],
  ['missing predecessor', 'A.closure-2.md', 'OLD.md', false],
]) {
  test(`prepare a reopened task with ${name}`, async (t) => {
    const fixture = await setupRuntimeFixture(t);
    const { root } = fixture;
    const index = join(root, 'docs/plan/archive/M0/README.md');
    await writeFile(index, await readFile(index, 'utf8') + '| A | 2026-09-15 | 首次完成 | [A](A.md) |\n');
    const archive = await readFile(new URL('../../../tests/fixtures/planning/archive-packet.md', import.meta.url), 'utf8');
    await writeFile(join(root, 'docs/plan/archive/M0/A.md'), archive.replace('../../../verification/A.md', '../../../../HARNESS.md'));
    const dest = join(root, 'docs/plan/archive/M1/README.md');
    await writeFile(dest, (await readFile(dest, 'utf8')).replace('详情 |', '详情 | 关闭次数 | 前次 |').replace('---|\n', '---|---|---|\n').replace('(HIST.md) |', '(HIST.md) | 1 | 无 |'));
    const active = join(root, 'docs/plan/tasks/A.md');
    await writeFile(active, await readFile(active, 'utf8') + `\n## 重新打开\n\n前次 [A](../archive/M0/${link})。\n`);
    const archivePath = `docs/plan/archive/M1/${candidate}`;
    const { input } = await prepare(fixture, configuration({ scope: { archivePath } }));
    if (permitted) assert.equal((await prepareDeclaredPlanningTask(input)).scope.planning.archivePath, archivePath);
    else await assert.rejects(prepareDeclaredPlanningTask(input), /Expected unused archive destination|Reopened packet must link/u);
  });
}
