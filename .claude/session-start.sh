#!/bin/bash
# Runs at the start of every Claude Code session. Only does work in cloud sessions
# (started from claude.ai/code or the phone app), where node_modules starts empty.
# The render check there uses the preinstalled Chrome (see playwright.config.ts).
set -euo pipefail
if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi
cd "${CLAUDE_PROJECT_DIR:-.}"
npm ci --no-audit --no-fund
