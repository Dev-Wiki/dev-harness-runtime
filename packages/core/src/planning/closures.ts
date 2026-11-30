import { links, section, textOf, type Cell, type MarkdownDocument } from './markdown.js';
import { PlanningError } from './types.js';

export const archiveHeaders = ['任务编号', '完成日期', '验收摘要', '详情'];
export const closureName = (id: string, number: number): string => number === 1 ? `${id}.md` : `${id}.closure-${number}.md`;
export function possibleClosure(name: string, id: string): boolean {
  const file = name.toLowerCase(); const prefix = id.toLowerCase();
  const repeated = `${prefix}.closure-`;
  return file === `${prefix}.md` || (file.startsWith(repeated) && /^\d+\.md$/u.test(file.slice(repeated.length)));
}
export function archiveInputs(paths: readonly { path: string; type: string }[], planRoot: string, id: string): string[] {
  const prefix = `${planRoot}/archive/`;
  return paths.filter((entry) => {
    if (entry.type === 'missing' || !entry.path.startsWith(prefix)) return false;
    const parts = entry.path.slice(prefix.length).split('/');
    return parts.length === 2 && (parts[1] === 'README.md' || possibleClosure(parts[1]!, id));
  }).map((entry) => entry.path);
}

function requireHistory(condition: unknown, message: string, path: string): asserts condition {
  if (!condition) throw new PlanningError('UNSUPPORTED_PLAN_FORMAT', message, path);
}
function oneLink(cell: Cell | undefined, path: string): string {
  const found = links(cell?.tokens ?? []);
  requireHistory(found.length === 1 && cell?.text === found[0]!.text, 'Archive cell must contain exactly one link', path);
  return found[0]!.href;
}

export function closureRow(row: Map<string, Cell>, id: string, indexPath: string) {
  const date = row.get('完成日期')?.text ?? '';
  requireHistory(/^\d{4}-\d{2}-\d{2}$/u.test(date) && Number.isFinite(Date.parse(date))
    && new Date(date).toISOString().startsWith(date), 'Invalid archive completion date', indexPath);
  requireHistory(row.get('验收摘要')?.text, 'Missing archive acceptance summary', indexPath);
  const count = row.get('关闭次数')?.text ?? '1';
  requireHistory(/^[1-9]\d*$/u.test(count) && Number.isSafeInteger(Number(count)), 'Invalid closure number', indexPath);
  const number = Number(count);
  const href = oneLink(row.get('详情'), indexPath);
  const prior = row.get('前次');
  if (number === 1) requireHistory(!prior || prior.text === '无', 'First closure must have no predecessor', indexPath);
  return { id, indexPath, number, date, href, predecessorHref: number > 1 ? oneLink(prior, indexPath) : undefined };
}

export interface ClosureRecord { indexPath: string; path: string; date: string; number: number; predecessor?: string | undefined }
export function orderedClosures(id: string, records: ClosureRecord[], snapshots: readonly string[]): ClosureRecord[] {
  const indexed = new Set(records.map((record) => record.path));
  for (const path of snapshots) requireHistory(indexed.has(path), `Unindexed or conflicting closure for ${id}; reconcile its milestone index`, path);
  const ordered = records.sort((a, b) => a.number - b.number);
  for (const [index, record] of ordered.entries()) {
    const prior = ordered[index - 1];
    requireHistory(record.number === index + 1 && (!prior || record.date >= prior.date),
      `Closure sequence for ${id} is duplicate, incomplete or out of order; expected closure ${index + 1}`, record.indexPath);
    requireHistory(record.predecessor === prior?.path, `Closure ${record.number} for ${id} must identify its immediately previous snapshot ${prior?.path ?? '无'}`, record.indexPath);
  }
  return ordered;
}

export function archivedEvidence(packet: MarkdownDocument, id: string): string[] {
  const heading = packet.tokens.findIndex((token) => token.type === 'heading_open' && token.tag === 'h1');
  const title = textOf(packet.tokens[heading + 1]?.children ?? []);
  requireHistory(/^(?:任务\s+)?([A-Za-z][A-Za-z0-9._-]{0,63})(?:：|\s+—\s+)/u.exec(title)?.[1] === id, 'Archive and Task identity disagree', packet.path);
  const checks = section(packet, '验收标准').filter((token) => token.type === 'inline' && /^\[[ xX]\]/u.test(token.content));
  requireHistory(checks.length > 0 && checks.every((token) => /^\[[xX]\]\s+\S/u.test(token.content)), 'Archive acceptance is incomplete', packet.path);
  const evidence = links(section(packet, '验证证据'));
  requireHistory(evidence.length > 0, 'Archive lacks a verification evidence reference', packet.path);
  return evidence.map((link) => link.href);
}
