import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { discoverProject, readProjectText, resolveProjectPath } from '../../dist/discovery/index.js';
import { readConfirmedVerificationCommands } from '../../dist/discovery/project.js';

const execute = promisify(execFile);

test('equivalent bilingual headers identify confirmed commands and still reject duplicate or mismatched columns', () => {
  const text = '## 已确认命令（人工维护）\n\n| 状态（Status） | 用途 (Purpose) | Command（命令） |\n|---|---|---|\n| confirmed | test | `node --test` |\n| candidate | quick | `node unconfirmed` |';
  assert.deepEqual(readConfirmedVerificationCommands(text, 'HARNESS.md'), [{ purpose: 'test', command: 'node --test' }]);
  assert.throws(() => readConfirmedVerificationCommands(text.replace('Command（命令）', '命令（Status）'), 'HARNESS.md'), error =>
    error.code === 'PROJECT_CONTRACT_MISSING' && error.line === 3 && /命令/u.test(error.message));
  assert.throws(() => readConfirmedVerificationCommands(text.replace('用途 (Purpose)', '状态 (Status)'), 'HARNESS.md'), error =>
    error.code === 'PROJECT_CONTRACT_MISSING' && error.line === 3 && /duplicate/i.test(error.message));
});

test('doctor locates shell-only commands without changing the eligibility of other purposes', async (t) => {
  const { root } = await repository(t);
  await writeFile(join(root, 'HARNESS.md'), harness + '| confirmed | Release checks | `node test && node lint` | test |\n| confirmed | n/a | `N/A` | build |\n'
    + '| confirmed | Scoped tests | `PYTHONPATH=. pytest tests` | quick |\n| confirmed | Setup | `source scripts/env.sh` | bugfix |\n');
  const diagnostics = await discoverProject(root, { doctor: true });
  assert.ok(diagnostics.issues.some(issue => issue.code === 'VERIFICATION_PLAN_INVALID'
    && /"test".*命令 column 3.*HARNESS.md:11/u.test(issue.message)));
  assert.ok(diagnostics.issues.some(issue => /"quick".*environment assignments.*HARNESS.md:13/u.test(issue.message)));
  assert.ok(diagnostics.issues.some(issue => /"bugfix".*Sourcing a script.*HARNESS.md:14/u.test(issue.message)));
  const project = await discoverProject(root);
  assert.deepEqual(project.issues, []);
  assert.deepEqual(project.verificationCommands.map(entry => entry.purpose), ['full', 'test', 'quick', 'bugfix']);
});

test('legacy confirmed lists report the table contract and owning migration skill', () => {
  assert.throws(() => readConfirmedVerificationCommands('## 已确认命令（人工维护）\n\n- **test**: `node --test`\n', 'HARNESS.md'), error => {
    assert.equal(error.code, 'PROJECT_CONTRACT_MISSING');
    assert.match(error.message, /用途.*命令.*状态/u);
    assert.match(error.message, /confirmed/u);
    assert.match(error.message, /dev-harness-commands/u);
    return true;
  });
});
const harness = `# HARNESS
## 自动识别构建命令候选
| 用途 | 命令 | 状态 |
|---|---|---|
| full | \`do-not-run\` | confirmed |
## 已确认命令（人工维护）
| 状态 | 语义 | 命令 | 用途 |
|---|---|---|---|
| confirmed | Full checks | \`node --test\` | full |
| candidate | Not approved | \`unknown\` | build |
`;

async function git(root, ...args) {
  return (await execute('git', ['-C', root, ...args], { encoding: 'utf8' })).stdout.trim();
}

async function repository(t, { commit = true, contracts = true, docs = true } = {}) {
  const temp = await realpath(await mkdtemp(join(tmpdir(), 'dhr-discovery-')));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const root = join(temp, 'project');
  await mkdir(root);
  await git(root, 'init', '--quiet');
  if (contracts) {
    await writeFile(join(root, 'AGENTS.md'), '# Project governance\n');
    await writeFile(join(root, 'HARNESS.md'), harness);
  }
  if (docs) {
    await mkdir(join(root, 'docs', 'plan'), { recursive: true });
    await writeFile(join(root, 'docs', 'plan', 'Dashboard.md'), '# Dashboard\n');
  }
  await writeFile(join(root, 'README.md'), '# Fixture\n');
  if (commit) {
    await git(root, 'add', '.');
    await git(root, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '--no-gpg-sign', '-m', 'fixture');
  }
  return { temp, root };
}

test('discovers canonical main-repo paths and confirmed commands without creating state', async (t) => {
  const { root } = await repository(t);
  const project = await discoverProject(join(root, 'docs'));
  assert.equal(project.repoRoot, root);
  assert.equal(project.privateGitDir, join(root, '.git'));
  assert.equal(project.stateRoot, join(root, '.git', 'dev-harness-runtime', 'runs'));
  assert.equal(project.docsRoot, join(root, 'docs'));
  assert.equal(project.dashboardPath, join(root, 'docs', 'plan', 'Dashboard.md'));
  assert.equal(project.head, await git(root, 'rev-parse', 'HEAD'));
  assert.deepEqual(project.verificationCommands, [{ purpose: 'full', command: 'node --test' }]);
  assert.deepEqual(project.issues, []);
  await assert.rejects(access(project.stateRoot));
  assert.equal(await readFile(join(root, 'HARNESS.md'), 'utf8'), harness);
});

test('linked worktrees use their private Git directory and independent state root', async (t) => {
  const { temp, root } = await repository(t);
  const linked = join(temp, 'linked');
  await git(root, 'worktree', 'add', '--quiet', '--detach', linked);
  const main = await discoverProject(root);
  const project = await discoverProject(linked);
  assert.equal(project.repoRoot, linked);
  assert.equal(project.privateGitDir, await realpath(await git(linked, 'rev-parse', '--absolute-git-dir')));
  assert.notEqual(project.privateGitDir, main.privateGitDir);
  assert.notEqual(project.stateRoot, main.stateRoot);
  assert.equal(project.stateRoot, join(project.privateGitDir, 'dev-harness-runtime', 'runs'));
  await assert.rejects(access(project.stateRoot));
});

test('ambiguous doc/docs roots fail and explicit existing root wins', async (t) => {
  const { root } = await repository(t);
  await mkdir(join(root, 'doc', 'plan'), { recursive: true });
  await writeFile(join(root, 'doc', 'plan', 'Dashboard.md'), '# Dashboard\n');
  await assert.rejects(discoverProject(root), { code: 'DOCS_ROOT_AMBIGUOUS' });
  assert.equal((await discoverProject(root, { docsRoot: 'doc' })).docsRoot, join(root, 'doc'));
  assert.equal((await discoverProject(root, { docsRoot: join(root, 'docs') })).docsRoot, join(root, 'docs'));
});

test('governance ownership and a unique Dashboard resolve dual roots', async (t) => {
  const { root } = await repository(t);
  await mkdir(join(root, 'doc'));
  assert.equal((await discoverProject(root)).docsRoot, join(root, 'docs'));
  await writeFile(join(root, 'docs', 'GIT_WORKFLOW.md'), '# Workflow\n');
  await writeFile(join(root, 'AGENTS.md'), '# Project\n[Git workflow](docs/GIT_WORKFLOW.md)\n');
  await mkdir(join(root, 'doc', 'plan'));
  await writeFile(join(root, 'doc', 'plan', 'Dashboard.md'), '# Other dashboard\n');
  const project = await discoverProject(root);
  assert.equal(project.docsRoot, join(root, 'docs'));
  assert.equal(project.gitWorkflowPath, join(root, 'docs', 'GIT_WORKFLOW.md'));
  await writeFile(join(root, 'doc', 'guide.md'), '# Guide\n');
  await writeFile(join(root, 'AGENTS.md'), '[Workflow](docs/GIT_WORKFLOW.md)\n[Guide](doc/guide.md)\n');
  await assert.rejects(discoverProject(root), { code: 'DOCS_ROOT_AMBIGUOUS' });
});

test('a unique active root coexists with narrow workflow and audit links across roots, including Unicode fragments', async (t) => {
  const { root } = await repository(t);
  await mkdir(join(root, 'doc', 'audit'), { recursive: true });
  await writeFile(join(root, 'doc', 'GIT_WORKFLOW.md'), '# Workflow');
  await writeFile(join(root, 'doc', 'audit', 'Report.md'), '# Historical report');
  await writeFile(join(root, 'docs', '说明 文档.md'), '# 文档');
  const governance = '[指南](docs/说明%20文档.md#中文书签)\n[工作流](doc/GIT_WORKFLOW.md#提交)\n[既有审计](doc/audit/Report.md)\n'
    + '[外部参考](https://example.invalid/docs/GIT_WORKFLOW.md#中文)\n';
  await writeFile(join(root, 'AGENTS.md'), governance);
  const project = await discoverProject(root, { doctor: true });
  assert.equal(project.docsRoot, join(root, 'docs'));
  assert.equal(project.gitWorkflowPath, join(root, 'doc', 'GIT_WORKFLOW.md'));
  await writeFile(join(root, 'AGENTS.md'), governance + '[非法](docs/../../outside#导航)\n');
  await assert.rejects(discoverProject(root), { code: 'PATH_ESCAPE' });
  await writeFile(join(root, 'AGENTS.md'), governance + '[目录](doc/README.md#独立文档)\n');
  await writeFile(join(root, 'doc', 'README.md'), '# Independent documentation');
  await assert.rejects(discoverProject(root), { code: 'DOCS_ROOT_AMBIGUOUS' });
});

test('unborn HEAD blocks execution while doctor reports it without writing', async (t) => {
  const { root } = await repository(t, { commit: false });
  await assert.rejects(discoverProject(root), { code: 'UNBORN_HEAD' });
  const project = await discoverProject(root, { doctor: true });
  assert.equal(project.head, null);
  assert.deepEqual(project.issues.map((issue) => issue.code), ['UNBORN_HEAD']);
  await assert.rejects(access(project.stateRoot));
});

test('missing governance blocks execution and is reported in doctor mode', async (t) => {
  const { root } = await repository(t, { contracts: false });
  await assert.rejects(discoverProject(root), { code: 'PROJECT_CONTRACT_MISSING' });
  const project = await discoverProject(root, { doctor: true });
  assert.equal(project.issues.filter((issue) => issue.code === 'PROJECT_CONTRACT_MISSING').length, 2);
  assert.deepEqual(project.verificationCommands, []);
  await assert.rejects(access(join(root, 'AGENTS.md')));
  await assert.rejects(access(join(root, 'HARNESS.md')));
});

test('candidate-only and duplicated confirmed command contracts are rejected', async (t) => {
  const { root } = await repository(t);
  await writeFile(join(root, 'HARNESS.md'), '# HARNESS\n## Candidates\n| 用途 | 命令 | 状态 |\n|---|---|---|\n| full | `node --test` | confirmed |\n');
  await assert.rejects(discoverProject(root), { code: 'PROJECT_CONTRACT_MISSING' });
  await writeFile(join(root, 'HARNESS.md'), `${harness}\n## 已确认命令\n| 用途 | 命令 | 状态 |\n|---|---|---|\n| quick | \`node --test\` | confirmed |\n`);
  await assert.rejects(discoverProject(root), { code: 'PROJECT_CONTRACT_MISSING' });
});

test('HARNESS rejects hidden HTML, nested tables, duplicate columns and build-only commands', async (t) => {
  const { root } = await repository(t);
  const documents = [
    `<!--\n${harness}\n-->`,
    `${harness}\n<!-- hidden command context -->\n`,
    harness.replace('Full checks', '<span>Full checks</span>'),
    '# HARNESS\n## 已确认命令\n\n> | 用途 | 命令 | 状态 |\n> |---|---|---|\n> | full | `node --test` | confirmed |\n',
    '# HARNESS\n## 已确认命令\n| 用途 | 命令 | 状态 | command |\n|---|---|---|---|\n| full | `node --test` | confirmed | `other` |\n',
    '# HARNESS\n## 已确认命令\n| 用途 | 命令 | 状态 |\n|---|---|---|\n| build | `node build.mjs` | confirmed |\n',
  ];
  for (const document of documents) {
    await writeFile(join(root, 'HARNESS.md'), document);
    await assert.rejects(discoverProject(root), { code: 'PROJECT_CONTRACT_MISSING' });
  }
});

test('discovery rejects a preexisting state-root symlink outside the private Git directory', async (t) => {
  const { root, temp } = await repository(t);
  const outside = join(temp, 'state');
  await mkdir(outside);
  try { await symlink(outside, join(root, '.git', 'dev-harness-runtime'), 'junction'); }
  catch (error) {
    if (error.code === 'EPERM') { t.skip('Creating symlinks requires OS permission'); return; }
    throw error;
  }
  await assert.rejects(discoverProject(root), { code: 'PATH_ESCAPE' });
  await assert.rejects(access(join(outside, 'runs')));
});

test('relative references allow safe parent traversal and encoded Unicode/space', async (t) => {
  const { root } = await repository(t);
  const path = join(root, 'docs', '说明 文档.md');
  await writeFile(path, '# Valid UTF-8\n');
  assert.equal(await resolveProjectPath(root, join(root, 'docs', 'plan'), '../%E8%AF%B4%E6%98%8E%20%E6%96%87%E6%A1%A3.md'), path);
  assert.equal(await resolveProjectPath(root, join(root, 'docs'), '../README.md'), join(root, 'README.md'));
});

test('relative references reject escapes, unsafe syntax, missing files and case aliases', async (t) => {
  const { root } = await repository(t);
  for (const reference of ['../../outside', '/tmp/outside', 'https://example.com/a', 'C:/outside', '..\\README.md', 'README.md?x=1', 'README.md#section', '%00', '%FF']) {
    await assert.rejects(resolveProjectPath(root, root, reference));
  }
  await assert.rejects(resolveProjectPath(root, root, 'missing.md'), { code: 'PATH_NOT_FOUND' });
  await assert.rejects(resolveProjectPath(root, root, 'readme.md'), { code: 'PATH_CASE_MISMATCH' });
});

test('symlinks may resolve inside the repository but cannot escape it', async (t) => {
  const { root, temp } = await repository(t);
  const outside = join(temp, 'outside.md');
  await writeFile(outside, '# Outside\n');
  try {
    await symlink(outside, join(root, 'outside.md'));
    await symlink(join(root, 'README.md'), join(root, 'inside.md'));
  } catch (error) {
    if (error.code === 'EPERM') { t.skip('Creating symlinks requires OS permission'); return; }
    throw error;
  }
  await assert.rejects(resolveProjectPath(root, root, 'outside.md'), { code: 'PATH_ESCAPE' });
  assert.equal(await resolveProjectPath(root, root, 'inside.md'), join(root, 'README.md'));
});

test('text reader rejects malformed UTF-8 without replacement decoding', async (t) => {
  const { root } = await repository(t);
  const path = join(root, 'invalid.md');
  await writeFile(path, Buffer.from([0xc3, 0x28]));
  await assert.rejects(readProjectText(path), { code: 'INVALID_UTF8' });
});
