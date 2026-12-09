import { CORPUS_DIR, CORPUS_FILES, FIX_TYPES } from './entry-format.mjs';

const ERROR_PATTERNS = [
  'error:', 'Error:', 'ERROR:', 'failed', 'FAILED', 'command not found', 'No such file',
  'Permission denied', 'fatal:', 'Exception', 'Traceback', 'npm ERR!', 'ModuleNotFoundError',
  'SyntaxError', 'TypeError', 'exit code', 'non-zero',
];
const PASSING_SUMMARY = /(^|[^0-9])(0 failed|0 failures|0 errors|all tests passed)/i;

export function faultNudge({ command, output, succeeded, insideSubagent }, corpora, { includeCommand = true } = {}) {
  if (insideSubagent || corpora.decision() !== 'present') return null;
  if (succeeded === true || command.includes(`${CORPUS_DIR}/`)) return null;
  if (!ERROR_PATTERNS.some((pattern) => output.includes(pattern))) return null;
  if (succeeded === undefined && PASSING_SUMMARY.test(output)) return null;
  const shown = includeCommand ? command.split('\n')[0].slice(0, 200) : '';
  return '<error-detected>\n' +
    `A command error was detected${shown ? ` while running: ${shown}` : ''}. Consider logging this to ${corpora.inProject().path}/${CORPUS_FILES.ERR} if:\n` +
    '- The error was unexpected or non-obvious\n' +
    '- It required investigation to resolve\n' +
    '- It might recur in similar contexts\n' +
    '- The solution could benefit future sessions\n\n' +
    'Use the learning-capture skill format and its append step, which issues the id: never edit the file by hand\n' +
    `If a skill's text should have prevented it, record **Skill**: <plugin>:<name> | none, **Fix-type**: ${FIX_TYPES.join(' | ')}, and **Review**: <job-id> when it came from an adversarial review\n` +
    '</error-detected>';
}
