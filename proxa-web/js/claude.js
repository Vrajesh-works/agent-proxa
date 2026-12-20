// The ask_claude tool. Two providers only: Claude through the Proxa extension (your Claude Code plan via the local
// connector, or an API key kept inside the extension), or the labeled Replay model. No key is ever stored in the page.
import { getSettings } from './db.js';
import * as bridge from './bridge.js';
import { replay } from './replay.js';

let extInfo; // result of ping, cached until connection() runs again
export async function connection() {
  extInfo = await bridge.detect();
  const s = await getSettings();
  return { replay: s.provider === 'replay', extension: !!extInfo, ready: s.provider === 'replay' || !!extInfo?.ready, provider: extInfo?.provider, account: extInfo?.account, plan: extInfo?.plan };
}

export async function ask({ system, user, max_tokens = 4000 }) {
  const s = await getSettings();
  if (s.provider === 'replay') return replay({ system, user }, { fabricate: s.fabricate });
  if (extInfo === undefined) extInfo = await bridge.detect();
  if (!extInfo) throw new Error('Install the Proxa extension and connector to use Claude, or switch to the Replay model in Settings.');
  if (!extInfo.ready) throw new Error('Claude is not connected. Open the Proxa extension side panel and sign in with your Claude plan.');
  return (await bridge.call('claude', { max_tokens, system, messages: [{ role: 'user', content: user }] }, 600000)).text;
}
