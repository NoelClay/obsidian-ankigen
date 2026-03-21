#!/usr/bin/env bash
set -euo pipefail

GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m'

info()  { echo -e "${GREEN}[✓]${NC} $1"; }
warn()  { echo -e "${YELLOW}[!]${NC} $1"; }
error() { echo -e "${RED}[✗]${NC} $1"; }

echo "=== obsidian-ankigen installer ==="
echo ""

# ─── 1. Detect Anki Desktop ───
echo "[1/4] Checking Anki Desktop..."
ADDONS_PATH=""

if snap list anki-desktop &>/dev/null; then
  ADDONS_PATH="$HOME/snap/anki-desktop/common/addons21"
  info "Found Anki (snap) — addons: $ADDONS_PATH"
elif flatpak list 2>/dev/null | grep -qi anki; then
  ADDONS_PATH="$HOME/.var/app/net.ankiweb.Anki/data/Anki2/addons21"
  info "Found Anki (flatpak) — addons: $ADDONS_PATH"
elif dpkg -l 2>/dev/null | grep -qi anki; then
  ADDONS_PATH="$HOME/.local/share/Anki2/addons21"
  info "Found Anki (apt) — addons: $ADDONS_PATH"
elif command -v anki &>/dev/null; then
  ADDONS_PATH="$HOME/.local/share/Anki2/addons21"
  info "Found Anki (manual/pip) — addons: $ADDONS_PATH"
else
  error "Anki Desktop not found."
  echo "  Install via: sudo snap install anki-desktop"
  echo "  Or visit: https://apps.ankiweb.net/"
  exit 1
fi

# ─── 2. Check Anki-Connect addon ───
echo ""
echo "[2/4] Checking Anki-Connect addon..."
ANKICONNECT_DIR="$ADDONS_PATH/2055492159"

if [ -d "$ANKICONNECT_DIR" ]; then
  info "Anki-Connect already installed"
else
  warn "Anki-Connect not found. Installing from GitHub..."
  mkdir -p "$ANKICONNECT_DIR"
  TMP_DIR=$(mktemp -d)
  curl -sL "https://github.com/FooSoft/anki-connect/archive/refs/heads/master.tar.gz" \
    -o "$TMP_DIR/anki-connect.tar.gz"
  tar xzf "$TMP_DIR/anki-connect.tar.gz" -C "$TMP_DIR"
  cp -r "$TMP_DIR/anki-connect-master/plugin/"* "$ANKICONNECT_DIR/"
  rm -rf "$TMP_DIR"
  info "Anki-Connect installed to $ANKICONNECT_DIR"
  warn "⚠ Restart Anki to activate the addon"
fi

# ─── 3. Check CLIProxyAPI ───
echo ""
echo "[3/4] Checking CLIProxyAPI..."

CLI_BIN=""
if command -v cli-proxy-api &>/dev/null; then
  CLI_BIN=$(command -v cli-proxy-api)
elif [ -f "$HOME/.local/bin/cli-proxy-api" ]; then
  CLI_BIN="$HOME/.local/bin/cli-proxy-api"
fi

if [ -n "$CLI_BIN" ]; then
  info "CLIProxyAPI found at $CLI_BIN"
else
  warn "CLIProxyAPI not found. Installing..."

  ARCH=$(uname -m)
  case "$ARCH" in
    x86_64)  ARCH_SUFFIX="amd64" ;;
    aarch64) ARCH_SUFFIX="arm64" ;;
    *)       error "Unsupported architecture: $ARCH"; exit 1 ;;
  esac

  LATEST_URL=$(curl -sL "https://api.github.com/repos/router-for-me/CLIProxyAPI/releases/latest" \
    | grep "browser_download_url.*linux_${ARCH_SUFFIX}.tar.gz" \
    | head -1 | cut -d'"' -f4)

  if [ -z "$LATEST_URL" ]; then
    error "Could not find release for linux_${ARCH_SUFFIX}"
    echo "  Download manually from: https://github.com/router-for-me/CLIProxyAPI/releases"
    exit 1
  fi

  mkdir -p "$HOME/.local/bin"
  curl -sL "$LATEST_URL" | tar xz -C "$HOME/.local/bin/" cli-proxy-api
  chmod +x "$HOME/.local/bin/cli-proxy-api"
  CLI_BIN="$HOME/.local/bin/cli-proxy-api"
  info "CLIProxyAPI installed to $CLI_BIN"
fi

# Check config
if [ ! -f "$HOME/.cli-proxy-api/config.yaml" ]; then
  warn "No config.yaml found. Creating default..."
  mkdir -p "$HOME/.cli-proxy-api"
  cat > "$HOME/.cli-proxy-api/config.yaml" << 'YAML'
host: "127.0.0.1"
port: 8317
api-keys:
  - "local-key"
YAML
  info "Default config created at ~/.cli-proxy-api/config.yaml"
fi

# Offer systemd service
echo ""
read -p "  Register CLIProxyAPI as systemd user service (auto-start on login)? [y/N] " -n 1 -r
echo ""
if [[ $REPLY =~ ^[Yy]$ ]]; then
  mkdir -p "$HOME/.config/systemd/user"
  cat > "$HOME/.config/systemd/user/cli-proxy-api.service" << EOF
[Unit]
Description=CLIProxyAPI LLM Proxy
After=network.target

[Service]
ExecStart=$CLI_BIN
WorkingDirectory=$HOME/.cli-proxy-api
Restart=on-failure

[Install]
WantedBy=default.target
EOF
  systemctl --user daemon-reload
  systemctl --user enable cli-proxy-api
  systemctl --user start cli-proxy-api
  info "CLIProxyAPI systemd service registered and started"
fi

# ─── 4. Install Obsidian plugin ───
echo ""
echo "[4/4] Installing Obsidian plugin..."

# Find Obsidian vaults
VAULTS=()
while IFS= read -r -d '' vault; do
  VAULTS+=("$(dirname "$vault")")
done < <(find "$HOME" -maxdepth 4 -name ".obsidian" -type d -print0 2>/dev/null)

if [ ${#VAULTS[@]} -eq 0 ]; then
  error "No Obsidian vaults found"
  exit 1
fi

echo "  Found vaults:"
for i in "${!VAULTS[@]}"; do
  echo "    [$i] ${VAULTS[$i]}"
done

read -p "  Select vault number: " VAULT_IDX
VAULT="${VAULTS[$VAULT_IDX]}"

PLUGIN_DIR="$VAULT/.obsidian/plugins/obsidian-ankigen"
mkdir -p "$PLUGIN_DIR"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -f "$SCRIPT_DIR/plugin/main.js" ]; then
  cp "$SCRIPT_DIR/plugin/main.js" "$PLUGIN_DIR/"
  cp "$SCRIPT_DIR/plugin/manifest.json" "$PLUGIN_DIR/"
  cp "$SCRIPT_DIR/plugin/styles.css" "$PLUGIN_DIR/"
  info "Plugin installed to $PLUGIN_DIR"
else
  warn "plugin/main.js not found. Building..."
  (cd "$SCRIPT_DIR/plugin" && npm install && npm run build)
  cp "$SCRIPT_DIR/plugin/main.js" "$PLUGIN_DIR/"
  cp "$SCRIPT_DIR/plugin/manifest.json" "$PLUGIN_DIR/"
  cp "$SCRIPT_DIR/plugin/styles.css" "$PLUGIN_DIR/"
  info "Plugin built and installed to $PLUGIN_DIR"
fi

echo ""
echo "=== Installation complete ==="
echo ""
echo "Next steps:"
echo "  1. Start/restart Anki"
echo "  2. Restart Obsidian"
echo "  3. Enable AnkiGen in Settings -> Community Plugins"
echo "  4. Configure AnkiGen settings (API endpoint, model, etc.)"
