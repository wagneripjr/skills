export function agySessionCwd(input) {
  if (typeof input?.cwd === 'string' && input.cwd !== '') return input.cwd;
  if (Array.isArray(input?.workspacePaths) && typeof input.workspacePaths[0] === 'string' && input.workspacePaths[0] !== '') {
    return input.workspacePaths[0];
  }
  return '';
}

export function agyInjectSteps(messages) {
  const clean = (Array.isArray(messages) ? messages : [])
    .filter((text) => typeof text === 'string' && text.trim() !== '');
  if (clean.length === 0) return {};
  return { injectSteps: [{ systemMessage: { systemMessage: clean.join('\n\n') } }] };
}
