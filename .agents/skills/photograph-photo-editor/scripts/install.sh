#!/usr/bin/env bash
set -euo pipefail

SKILL_NAME="photograph-photo-editor"

usage() {
  cat <<'EOF'
Install or uninstall the photograph-photo-editor agent skill.

Usage:
  install.sh [options]

Options:
  --target <name|path>   Where to install (default: antigravity):
                           antigravity  ~/.gemini/config/skills/photograph-photo-editor
                           workspace    $PWD/.agents/skills/photograph-photo-editor
                           claude       ~/.claude/skills/photograph-photo-editor
                           codex        ~/.codex/skills/photograph-photo-editor
                           agents       ~/.agents/skills/photograph-photo-editor
                           all          antigravity + agents + claude + codex
                           /path or .   <path>/photograph-photo-editor
  --symlink              Install as a symlink to this checkout (default)
  --copy                 Install a self-contained copy (excludes transient caches)
  --photograph-dir <dir> Record the Photograph repo path in <installed>/.photograph-dir
                         (auto-detected when this skill lives inside a Photograph repo)
  --dry-run              Print every action without changing the filesystem
  --force                Allow replacing an existing real directory/file at the target
  --uninstall            Remove the installed symlink or directory
  -h, --help             Show this help

Examples:
  ./scripts/install.sh --dry-run --target antigravity
  ./scripts/install.sh --target claude --symlink
  ./scripts/install.sh --target /opt/skills --copy --photograph-dir ~/src/Photograph
  ./scripts/install.sh --target all --uninstall
EOF
}

die() {
  printf 'error: %s\n' "$*" >&2
  exit 1
}

note() {
  printf '%s\n' "$*"
}

# Print an action; in dry-run mode it is explicitly marked and never executed.
act() {
  if [ "$DRY_RUN" -eq 1 ]; then
    printf '[dry-run] %s\n' "$*"
  else
    printf '%s\n' "$*"
  fi
}

# Resolve the directory containing this script, following symlinks without
# requiring GNU readlink -f (macOS-compatible).
resolve_skill_dir() {
  local source="${BASH_SOURCE[0]}"
  local dir
  while [ -h "$source" ]; do
    dir="$(cd -P "$(dirname "$source")" >/dev/null 2>&1 && pwd)"
    source="$(readlink "$source")"
    case "$source" in
      /*) ;;
      *) source="$dir/$source" ;;
    esac
  done
  cd -P "$(dirname "$source")/.." >/dev/null 2>&1 && pwd
}

expand_home() {
  case "$1" in
    "~") printf '%s\n' "$HOME" ;;
    "~/"*) printf '%s/%s\n' "$HOME" "${1#~/}" ;;
    *) printf '%s\n' "$1" ;;
  esac
}

detect_photograph_dir() {
  local dir="$SKILL_DIR"
  while :; do
    if [ -f "$dir/src/engine/gl/engine.ts" ]; then
      printf '%s\n' "$dir"
      return 0
    fi
    [ "$dir" = "/" ] && return 1
    dir="$(dirname "$dir")"
  done
}

resolve_target_path() {
  local target="$1"
  local path
  case "$target" in
    antigravity)
      printf '%s\n' "${HOME}/.gemini/config/skills/${SKILL_NAME}"
      ;;
    workspace)
      printf '%s\n' "${PWD}/.agents/skills/${SKILL_NAME}"
      ;;
    claude)
      printf '%s\n' "${HOME}/.claude/skills/${SKILL_NAME}"
      ;;
    codex)
      printf '%s\n' "${HOME}/.codex/skills/${SKILL_NAME}"
      ;;
    agents)
      printf '%s\n' "${HOME}/.agents/skills/${SKILL_NAME}"
      ;;
    /*|.*|~|~/*)
      path="$(expand_home "$target")"
      while [ "$path" != "/" ] && [ "${path%/}" != "$path" ]; do
        path="${path%/}"
      done
      if [ "$path" = "/" ]; then
        printf '/%s\n' "$SKILL_NAME"
      else
        printf '%s/%s\n' "$path" "$SKILL_NAME"
      fi
      ;;
    *)
      return 1
      ;;
  esac
}

ensure_dir() {
  local dir="$1"
  if [ ! -d "$dir" ]; then
    act "mkdir -p $dir"
    if [ "$DRY_RUN" -eq 0 ]; then
      mkdir -p "$dir"
    fi
  fi
}

write_photograph_marker() {
  local dest="$1"
  [ -n "$PHOTOGRAPH_DIR" ] || return 0
  local marker="${dest}/.photograph-dir"
  act "write $marker -> $PHOTOGRAPH_DIR"
  if [ "$DRY_RUN" -eq 0 ]; then
    printf '%s\n' "$PHOTOGRAPH_DIR" > "$marker"
  fi
}

install_one() {
  local label="$1"
  local dest="$2"
  local base
  local f
  base="$(basename "$dest")"
  [ "$base" = "$SKILL_NAME" ] || die "Refusing to install to $dest: basename must be $SKILL_NAME"

  local src_real dest_real=""
  src_real="$(cd -P "$SKILL_DIR" && pwd)"
  if [ -d "$dest" ]; then
    dest_real="$(cd -P "$dest" 2>/dev/null && pwd || true)"
  fi

  note "[$label] install target: $dest"
  note "[$label] source skill: $SKILL_DIR"

  if [ -n "$dest_real" ] && [ "$dest_real" = "$src_real" ]; then
    note "[$label] source and destination resolve to the same directory; skipping cleanly."
    return 0
  fi

  if [ "$MODE" = "symlink" ]; then
    if [ -L "$dest" ]; then
      local current=""
      current="$(cd -P "$dest" 2>/dev/null && pwd || true)"
      if [ "$current" = "$src_real" ]; then
        note "[$label] symlink already points to source; keeping it."
      else
        act "[$label] replace symlink $dest"
        if [ "$DRY_RUN" -eq 0 ]; then
          rm -f -- "$dest"
        fi
        ensure_dir "$(dirname "$dest")"
        act "[$label] symlink $dest -> $src_real"
        if [ "$DRY_RUN" -eq 0 ]; then
          ln -s "$src_real" "$dest"
        fi
      fi
    else
      if [ -e "$dest" ]; then
        [ "$FORCE" -eq 1 ] || die "Refusing to replace existing non-symlink target $dest; use --force or --uninstall first"
        act "[$label] remove existing $dest"
        if [ "$DRY_RUN" -eq 0 ]; then
          rm -rf -- "$dest"
        fi
      fi
      ensure_dir "$(dirname "$dest")"
      act "[$label] symlink $dest -> $src_real"
      if [ "$DRY_RUN" -eq 0 ]; then
        ln -s "$src_real" "$dest"
      fi
    fi
  else
    if [ -L "$dest" ]; then
      act "[$label] remove existing symlink $dest"
      if [ "$DRY_RUN" -eq 0 ]; then
        rm -f -- "$dest"
      fi
    elif [ -e "$dest" ]; then
      [ "$FORCE" -eq 1 ] || die "Refusing to replace existing non-symlink target $dest; use --force or --uninstall first"
      act "[$label] remove existing $dest"
      if [ "$DRY_RUN" -eq 0 ]; then
        rm -rf -- "$dest"
      fi
    fi
    ensure_dir "$(dirname "$dest")"
    act "[$label] copy $src_real -> $dest (excluding transient caches)"
    if [ "$DRY_RUN" -eq 0 ]; then
      mkdir -p "$dest"
      cp -R "$src_real/." "$dest/"
      find "$dest" -name '.DS_Store' -type f -delete 2>/dev/null || true
      find "$dest" -name '__pycache__' -type d -prune -exec rm -rf {} + 2>/dev/null || true
      find "$dest" -name '*.pyc' -type f -delete 2>/dev/null || true
      find "$dest" -name '*.pyo' -type f -delete 2>/dev/null || true
      rm -rf -- "$dest/.git" "$dest/node_modules" "$dest/.cache" "$dest/.photograph-dir"
      for f in "$dest/scripts/query_kb.py" "$dest/scripts/install.sh" "$dest/scripts/photograph_cli.mjs" "$dest/scripts/build_database_index.py"; do
        if [ -f "$f" ]; then
          chmod +x "$f"
        fi
      done
    fi
  fi

  if [ "$MODE" = "copy" ] || [ -n "$PHOTOGRAPH_DIR_ARG" ]; then
    write_photograph_marker "$dest"
  fi
}

uninstall_one() {
  local label="$1"
  local dest="$2"
  local base
  base="$(basename "$dest")"
  if [ "$base" != "$SKILL_NAME" ]; then
    die "Refusing to remove $dest: basename must be $SKILL_NAME"
  fi
  case "$dest" in
    ""|"/"|"."|"..") die "Refusing unsafe uninstall path: $dest" ;;
  esac

  if [ -L "$dest" ]; then
    act "[$label] remove symlink $dest"
    if [ "$DRY_RUN" -eq 0 ]; then
      rm -f -- "$dest"
    fi
  elif [ -d "$dest" ]; then
    act "[$label] remove directory $dest"
    if [ "$DRY_RUN" -eq 0 ]; then
      rm -rf -- "$dest"
    fi
  elif [ -e "$dest" ]; then
    die "Refusing to remove non-directory path: $dest"
  else
    note "[$label] not installed at $dest; nothing to remove"
  fi
}

SKILL_DIR="$(resolve_skill_dir)"
TARGET="antigravity"
MODE="symlink"
PHOTOGRAPH_DIR_ARG=""
DRY_RUN=0
UNINSTALL=0
FORCE=0

while [ $# -gt 0 ]; do
  case "$1" in
    --target)
      [ $# -ge 2 ] || die "--target requires a value"
      TARGET="$2"
      shift 2
      ;;
    --target=*)
      TARGET="${1#*=}"
      shift
      ;;
    --symlink)
      MODE="symlink"
      shift
      ;;
    --copy)
      MODE="copy"
      shift
      ;;
    --photograph-dir)
      [ $# -ge 2 ] || die "--photograph-dir requires a path"
      PHOTOGRAPH_DIR_ARG="$2"
      shift 2
      ;;
    --photograph-dir=*)
      PHOTOGRAPH_DIR_ARG="${1#*=}"
      shift
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    --force)
      FORCE=1
      shift
      ;;
    --uninstall)
      UNINSTALL=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    --)
      shift
      break
      ;;
    -*)
      die "Unknown option: $1 (try --help)"
      ;;
    *)
      die "Unexpected argument: $1 (try --help)"
      ;;
  esac
done
[ $# -eq 0 ] || die "Unexpected argument: $1"

[ -d "$SKILL_DIR" ] || die "Could not locate skill directory from script path"
[ -f "$SKILL_DIR/scripts/query_kb.py" ] || die "Skill directory looks incomplete: $SKILL_DIR"

PHOTOGRAPH_DIR=""
if [ -n "$PHOTOGRAPH_DIR_ARG" ]; then
  expanded="$(expand_home "$PHOTOGRAPH_DIR_ARG")"
  [ -d "$expanded" ] || die "Photograph directory not found: $PHOTOGRAPH_DIR_ARG"
  PHOTOGRAPH_DIR="$(cd -P "$expanded" && pwd)"
  if [ ! -f "$PHOTOGRAPH_DIR/src/engine/gl/engine.ts" ]; then
    printf 'warning: %s does not contain src/engine/gl/engine.ts; recording it anyway\n' "$PHOTOGRAPH_DIR" >&2
  fi
else
  PHOTOGRAPH_DIR="$(detect_photograph_dir || true)"
fi

TARGETS=()
case "$TARGET" in
  all)
    TARGETS=(antigravity agents claude codex)
    ;;
  *)
    TARGETS=("$TARGET")
    ;;
esac

if [ -n "$PHOTOGRAPH_DIR" ]; then
  note "Photograph repo: $PHOTOGRAPH_DIR"
else
  note "Photograph repo: not auto-detected; .photograph-dir will not be written"
fi

for target in "${TARGETS[@]}"; do
  dest="$(resolve_target_path "$target")" || die "Unknown target: $target (expected antigravity, workspace, claude, codex, agents, all, or a path starting with / or .)"
  if [ "$UNINSTALL" -eq 1 ]; then
    uninstall_one "$target" "$dest"
  else
    install_one "$target" "$dest"
  fi
done

if [ "$DRY_RUN" -eq 1 ]; then
  note "Dry run complete; no filesystem changes were made."
elif [ "$UNINSTALL" -eq 1 ]; then
  note "Uninstall complete."
else
  note "Install complete."
fi
