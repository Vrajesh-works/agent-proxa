#!/bin/sh
# Installs the Proxa Connector for the current macOS/Linux user.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
NAME=com.proxa.connector
NODE=$(command -v node) || { echo "Node.js is required (https://nodejs.org)"; exit 1; }
EXT_ID=$("$NODE" -e "console.log(require('$HERE/extension-id.json').id)")
printf '#!/bin/sh\nexec "%s" "%s/host.js" "$@"\n' "$NODE" "$HERE" > "$HERE/host.sh"
chmod +x "$HERE/host.sh"
put() {
  mkdir -p "$1"
  printf '{"name":"%s","description":"Proxa Connector","path":"%s/host.sh","type":"stdio","allowed_origins":["chrome-extension://%s/"]}\n' "$NAME" "$HERE" "$EXT_ID" > "$1/$NAME.json"
}
if [ "$(uname)" = "Darwin" ]; then
  A="$HOME/Library/Application Support"
  put "$A/Google/Chrome/NativeMessagingHosts"
  put "$A/Microsoft Edge/NativeMessagingHosts"
  put "$A/BraveSoftware/Brave-Browser/NativeMessagingHosts"
  put "$A/Chromium/NativeMessagingHosts"
else
  put "$HOME/.config/google-chrome/NativeMessagingHosts"
  put "$HOME/.config/chromium/NativeMessagingHosts"
  put "$HOME/.config/microsoft-edge/NativeMessagingHosts"
  put "$HOME/.config/BraveSoftware/Brave-Browser/NativeMessagingHosts"
fi
echo "Proxa Connector installed for extension $EXT_ID. Restart Chrome if it was open."
command -v claude >/dev/null || command -v codex >/dev/null || command -v gemini >/dev/null || echo "No model tool found. Install Claude Code, Codex CLI or Gemini CLI and sign in, then connect it in Proxa, Profile, Models."