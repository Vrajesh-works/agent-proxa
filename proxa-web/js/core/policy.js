// C3 permission policy (docs/CONTRACT.md). The loop can only reach tools through the function guard() returns.
// A tool runs only if it is on the allow list AND not on the never-list; every attempt is logged either way.
export const NEVER = /(^|_)(apply|submit|send|email|message|post|login|delete)(_|$)/i;

export class PolicyError extends Error { constructor(m) { super(m); this.name = 'PolicyError'; } }

export function guard(impls, allow, log = []) {
  return async function invoke(name, ...args) {
    const allowed = allow.includes(name) && !NEVER.test(name) && typeof impls[name] === 'function';
    log.push({ tool: name, allowed, at: Date.now() });
    if (!allowed) throw new PolicyError(NEVER.test(name) ? `"${name}" is on the never-list` : `"${name}" is not an allowed tool`);
    return impls[name](...args);
  };
}
