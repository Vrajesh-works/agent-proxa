// C13b (docs/CONTRACT.md): which local model tools the user connected, the default and the backup. Pure. The same
// file is copied byte for byte into proxa-extension/core/models.js (a test compares them).
export const PROVIDERS = {
  claude: { name: 'Claude', by: 'Anthropic', cli: 'Claude Code', models: ['sonnet', 'opus', 'haiku'], login: 'claude auth login', install: 'https://claude.com/claude-code' },
  codex: { name: 'ChatGPT', by: 'OpenAI', cli: 'Codex CLI', models: ['default'], login: 'codex login', install: 'https://github.com/openai/codex' },
  gemini: { name: 'Gemini', by: 'Google', cli: 'Gemini CLI', models: ['default'], login: 'gemini', install: 'https://github.com/google-gemini/gemini-cli', soon: true },
};
export const MODEL_NAMES = { sonnet: 'Sonnet', opus: 'Opus', haiku: 'Haiku', default: 'Default model' };
const KEYS = Object.keys(PROVIDERS);
// A tool marked soon is listed but cannot be connected: its lock-down is not yet verified (C13a).
export const AVAILABLE = KEYS.filter(k => !PROVIDERS[k].soon);
export const label = p => PROVIDERS[p]?.name || String(p || '');

export function cleanPrefs(p) {
  if (!p || typeof p !== 'object') p = { connected: ['claude'] };
  const connected = [...new Set((Array.isArray(p.connected) ? p.connected : []).filter(k => AVAILABLE.includes(k)))];
  const def = connected.includes(p.default) ? p.default : connected[0] || '';
  const backup = connected.includes(p.backup) && p.backup !== def ? p.backup : '';
  const model = Object.fromEntries(KEYS.map(k => [k, PROVIDERS[k].models.includes(p.model?.[k]) ? p.model[k] : PROVIDERS[k].models[0]]));
  return { connected, default: def, backup, model };
}
export const DEFAULT_PREFS = cleanPrefs(undefined);

export const order = prefs => [prefs.default, prefs.backup].filter(Boolean);
export const modelOf = (prefs, provider) => prefs.model?.[provider] || PROVIDERS[provider]?.models[0];

// The default answers; only if that call fails does the same request go once to the backup. A reply that fails the
// truthfulness check is not a failure here: the caller repairs it with the same model.
export async function askWith(prefs, call) {
  const list = order(prefs), errors = [];
  if (!list.length) throw new Error('No model connected. Open Profile, Models and connect one.');
  for (const provider of list) {
    const model = modelOf(prefs, provider);
    try {
      const text = await call(provider, model);
      return { text, provider, model, fellBack: errors.length > 0, errors };
    } catch (e) { errors.push({ provider, message: String(e?.message || e) }); }
  }
  throw new Error(errors.map(e => `${label(e.provider)}: ${e.message}`).join(' '));
}
