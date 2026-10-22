#!/usr/bin/env bash
# Publish this repository (the MCP server and the skills) to GitHub.
#
#   scripts/publish-to-github.sh [--public] [--name REPO] [--message "commit message"]
#
# First run: creates the git repository, makes the first commit, creates the GitHub
# repository (private unless --public) and pushes. Later runs: commit any changes and push.
# Needs git and the GitHub CLI (gh), signed in: `gh auth login`.
set -euo pipefail

NAME="after-effects-mcp-extended"
VISIBILITY="--private"
MESSAGE=""
DESCRIPTION="MCP server that lets Claude and other AI agents drive Adobe After Effects, plus skills that turn a brief into a finished, sound-designed video."
TOPICS="mcp,model-context-protocol,after-effects,adobe,extendscript,claude,claude-code,ai-agents,motion-graphics,skills"

while [ $# -gt 0 ]; do
  case "$1" in
    --public) VISIBILITY="--public" ;;
    --private) VISIBILITY="--private" ;;
    --name) NAME="$2"; shift ;;
    --message) MESSAGE="$2"; shift ;;
    -h|--help) sed -n '2,9p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1 (see --help)"; exit 1 ;;
  esac
  shift
done

cd "$(dirname "$0")/.."
say() { printf '\n\033[1m%s\033[0m\n' "$1"; }

say "Checking tools"
command -v git >/dev/null || { echo "git is not installed."; exit 1; }
command -v gh >/dev/null || { echo "The GitHub CLI is not installed: https://cli.github.com (macOS: brew install gh)"; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "Not signed in to GitHub. Run: gh auth login"; exit 1; }
OWNER="$(gh api user --jq .login)"
echo "GitHub account: $OWNER, repository: $OWNER/$NAME"

say "Building (so broken code never gets pushed)"
if [ ! -d node_modules ]; then npm install --no-audit --no-fund; else npm run build; fi

say "Preparing the commit"
if [ ! -d .git ]; then
  git init -q -b main
  echo "Created a new git repository."
fi
if [ -z "$(git config user.name || true)" ] || [ -z "$(git config user.email || true)" ]; then
  echo "Set your git name and email first:"
  echo "  git config --global user.name \"Your Name\""
  echo "  git config --global user.email \"you@example.com\""
  exit 1
fi
git add -A

# Never publish renders, saved projects, downloaded music (Mixkit forbids redistribution), dependencies or huge files.
BAD="$(git diff --cached --name-only | grep -E '(^|/)(node_modules|build)/|^examples/[^/]+/(out|sound)/|\.(aep|mp3|wav|mov|m4a)$' || true)"
BIG="$(git diff --cached --name-only -z | xargs -0 -I{} sh -c 'f="{}"; [ -f "$f" ] && [ $(wc -c <"$f") -gt 10485760 ] && echo "$f"' || true)"
if [ -n "$BAD$BIG" ]; then
  echo "Refusing to commit these files (renders, music, dependencies or over 10 MB):"
  printf '  %s\n' $BAD $BIG
  echo "Check .gitignore, then run again."
  git reset -q
  exit 1
fi

if git diff --cached --quiet; then
  echo "Nothing new to commit."
else
  if [ -z "$MESSAGE" ]; then
    if git rev-parse -q --verify HEAD >/dev/null; then MESSAGE="Update After Effects MCP and skills"; else MESSAGE="After Effects MCP server and skills"; fi
  fi
  git commit -q -m "$MESSAGE"
  echo "Committed: $MESSAGE ($(git show --stat --format= HEAD | tail -1 | sed 's/^ *//'))"
fi

say "Pushing to GitHub"
if git remote get-url origin >/dev/null 2>&1; then
  git push -u origin HEAD
elif gh repo view "$OWNER/$NAME" >/dev/null 2>&1; then
  git remote add origin "https://github.com/$OWNER/$NAME.git"
  git push -u origin HEAD
else
  gh repo create "$NAME" $VISIBILITY --source=. --remote=origin --push --description "$DESCRIPTION"
  gh repo edit "$OWNER/$NAME" --add-topic "$TOPICS" >/dev/null
fi

if ! grep -q "github.com/$OWNER/$NAME" README.md; then
  echo
  echo "Note: README.md and package.json point to github.com/pouulll/after-effects-mcp-extended."
  echo "Update them to github.com/$OWNER/$NAME and run this script again."
fi

say "Done: https://github.com/$OWNER/$NAME"
