export class AcceptanceError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = 'AcceptanceError'; }
}
export function requireAcceptance(value: unknown, code: string, message: string): asserts value {
  if (!value) throw new AcceptanceError(code, message);
}

/** Literal argv only: shell evaluation, expansions and pipelines are not verification policy. */
export function parseLiteralCommand(command: string): string[] {
  const result: string[] = []; let word = ''; let started = false; let quote = '';
  for (let index = 0; index < command.length; index += 1) {
    const char = command[index]!;
    requireAcceptance(!['\0', '\r', '\n'].includes(char), 'VERIFICATION_PLAN_INVALID', 'Verification command must be a single literal argv');
    if (quote) {
      if (char === quote) quote = '';
      else {
        requireAcceptance(quote === "'" || !['$', '`', '\\'].includes(char), 'VERIFICATION_PLAN_INVALID', 'Shell expansion is unsupported');
        word += char;
      }
    } else if (char === "'" || char === '"') { quote = char; started = true; }
    else if (/\s/u.test(char)) { if (started) { result.push(word); word = ''; started = false; } }
    else {
      requireAcceptance(!['$', '`', '\\', '|', '&', ';', '<', '>', '(', ')', '*', '?', '[', ']'].includes(char), 'VERIFICATION_PLAN_INVALID', 'Shell syntax requires an explicitly supported runner');
      word += char; started = true;
    }
  }
  requireAcceptance(!quote, 'VERIFICATION_PLAN_INVALID', 'Unclosed command quote');
  if (started) result.push(word);
  requireAcceptance(result.length > 0 && result.every(Boolean), 'VERIFICATION_PLAN_INVALID', 'Empty argv entries are unsupported');
  const executable = result[0]!;
  requireAcceptance(!/^[a-z_][a-z0-9_]*=/iu.test(executable), 'VERIFICATION_PLAN_INVALID', 'Leading environment assignments require a shell');
  requireAcceptance(executable !== 'source' && executable !== '.', 'VERIFICATION_PLAN_INVALID', 'Sourcing a script requires a shell');
  return result;
}
