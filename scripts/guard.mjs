#!/usr/bin/env node
// A Claude Code and Codex hook that stops the tool calls this machine's rules forbid.
// Codex skips untrusted hooks and lets an ask through. This is accident prevention, not a
// sandbox: it reads what a call says it will do, and a determined command gets past it.
//
//   node scripts/guard.mjs          # PreToolUse: payload on stdin, a decision on stdout
//   node scripts/guard.mjs --codex  # PreToolUse in Codex, whose Bash on Windows is PowerShell
//   node scripts/guard.mjs --post   # PostToolUse: warns when a file just written holds a NUL byte
//   node scripts/guard.mjs --check  # validate docs/agents/guard.md; exit 1 when it is malformed
//   node scripts/guard.mjs --delivery-run <session id>  # is one active for this session?
//
// A hit denies (the reason goes to the agent) or asks (the reason goes to the user); a Windows
// shell hazard only warns, as additional context. No finding prints nothing, and `allow` is never
// printed, so the user's own permission rules still apply. Any internal error asks with "guard
// failed: ..." and the script always exits 0: a broken guard must not lock every tool out.
//
// During a delivery run (the `deliver` skill), every ask becomes a denial for the session that owns
// the run and its subagents. `node .agents/skills/deliver/deliver.mjs prove-guard` is always denied,
// with the session id, the permission mode and this checkout in the reason, so a run can tell that
// the guard is on, for which clone, and whether the session could still prompt.
//
// Universal rules are below; each repository adds its own in `docs/agents/guard.md` (the `guard`
// settings topic), and names there the wrappers that run Git, so the universal git rules reach
// them too. `scripts/sync-agents.mjs` registers it in `.claude/settings.json` and `.codex/hooks.json`.
//
// This file is shared verbatim across repositories. Change it in jwh3times/skills, copy it to all.

import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

const scriptPath = fileURLToPath(import.meta.url);
const defaultRoot = path.resolve(path.dirname(scriptPath), "..");

export const SETTINGS_FILE = "docs/agents/guard.md";
const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const SHELL_TOOLS = new Map([
  ["Bash", "bash"],
  ["PowerShell", "powershell"],
]);
const MAIN_BRANCHES = new Set(["main", "master"]);
const GIT_TIMEOUT_MS = 3000;
// Every git call together, counted from the guard's start. The hook is killed at 10 seconds, and a
// killed guard lets the call through; past this, a question goes unanswered and the guard asks.
const GIT_BUDGET_MS = 8000;
const GIT_MAX_OUTPUT = 64 * 1024 * 1024;
// The record of a clone's delivery run, in the Git directory all its worktrees share. The `deliver`
// skill's helper writes it; the guard only reads it.
const RUN_RECORD = "deliver/run.json";

export class ParseError extends Error {}

// --- Paths ---------------------------------------------------------------------------------------

const pathApi = (platform) => (platform === "win32" ? path.win32 : path.posix);
const slashes = (value) => value.replaceAll("\\", "/");
const fold = (value, platform) => (platform === "win32" ? value.toLowerCase() : value);

// An absolute path for `word` as written in a command run from `base`, or null when it cannot be
// known: a variable or substitution, `cd -`, or a Git Bash root path (`/tmp`) with no drive.
export function resolvePath(base, word, { platform = process.platform, home = null, dynamic = false } = {}) {
  if (dynamic || word === "-" || word === "") return null;
  let value = slashes(word);
  if (value === "~" || value.startsWith("~/")) {
    if (!home) return null;
    value = slashes(home) + value.slice(1);
  }
  const api = pathApi(platform);
  if (platform === "win32") {
    const drive = /^\/([a-zA-Z])(\/|$)/.exec(value);
    if (drive) value = `${drive[1].toUpperCase()}:/${value.slice(3)}`;
    else if (value.startsWith("/")) return null;
  }
  if (api.isAbsolute(value)) return slashes(api.resolve(value));
  if (base === null) return null;
  return slashes(api.resolve(base, value));
}

// `abs` relative to `root` with forward slashes, or null when it lies outside it.
function relativeInside(root, abs, platform) {
  const rel = slashes(pathApi(platform).relative(root, abs));
  if (rel === ".." || rel.startsWith("../") || pathApi(platform).isAbsolute(rel)) return null;
  return rel;
}

// The nearest folder at or above `start` holding `.git` (a folder, or a worktree's file).
export function repoRoot(start, ctx) {
  if (!start) return null;
  const api = pathApi(ctx.platform);
  let dir = slashes(start);
  for (;;) {
    if (ctx.exists(`${dir.replace(/\/$/, "")}/.git`)) return dir;
    const parent = slashes(api.dirname(dir));
    if (parent === dir) return null;
    dir = parent;
  }
}

// --- Payload -------------------------------------------------------------------------------------

function nonemptyString(value) {
  return typeof value === "string" && value ? value : null;
}

export function parsePayload(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error(`stdin is not a JSON hook payload (${error.message})`, { cause: error });
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("stdin is not a JSON hook payload object");
  }
  return {
    tool: typeof data.tool_name === "string" ? data.tool_name : "",
    input: data.tool_input && typeof data.tool_input === "object" ? data.tool_input : {},
    cwd: nonemptyString(data.cwd),
    // A subagent's calls carry the main session's id, in Claude Code and in Codex.
    session: nonemptyString(data.session_id),
    mode: nonemptyString(data.permission_mode),
  };
}

// --- Tokenizer -----------------------------------------------------------------------------------

// Reads the bodies of `heredocs`, which start at `i` (just past the newline of the line that
// opened them), into each one's `body` and `lines`. Returns the index just past the last delimiter.
function readHeredocBodies(text, i, heredocs) {
  for (const heredoc of heredocs) {
    const lines = [];
    for (;;) {
      if (i >= text.length) throw new ParseError(`heredoc without its closing ${heredoc.delimiter}`);
      let end = text.indexOf("\n", i);
      if (end < 0) end = text.length;
      const line = text.slice(i, end).replace(/\r$/, "");
      i = end + 1;
      if ((heredoc.strip ? line.replace(/^\t+/, "") : line) === heredoc.delimiter) break;
      lines.push(line);
    }
    heredoc.body = lines.join("\n");
    heredoc.lines = lines.length;
  }
  return i;
}

// Sticky (`y`) patterns run at an index of the text itself, never on a copy of its tail, so a long
// command costs linear time however many of them it holds.
const HEREDOC_START = /<<(-?)[ \t]*(?:'([^']*)'|"([^"]*)"|\\?([^\s;&|<>()'"]+))/y;
const FD_NUMBER = /\d+|-/y;
const VARIABLE = /\$(?:[\w:]+|[@*#?$!^-])/y;
const BASH_VARIABLE = /\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)\})/y;
// Arithmetic that sets a variable: `$((n++))`, `$((n = 5))`.
const ARITHMETIC_SETS = /\+\+|--|(?:^|[^=<>!])=(?!=)/;

function execAt(pattern, text, index) {
  pattern.lastIndex = index;
  return pattern.exec(text);
}

// The index of the `close` matching an `open` already consumed before `start`, skipping quoted
// text, comments and heredoc bodies, so `$(cat <<'EOF' ... EOF)` with an apostrophe or a `)` in
// the body closes where bash closes it. Bash escapes with a backslash; PowerShell with a
// backtick, where a backslash is a path.
function scanClose(text, start, open, close, shell) {
  const ps = shell === "powershell";
  const escapeChar = ps ? "`" : "\\";
  const heredocs = [];
  let depth = 1;
  for (let j = start; j < text.length; j += 1) {
    const c = text[j];
    if (c === escapeChar) j += 1;
    else if (!ps && c === "$" && text[j + 1] === "'") {
      for (j += 2; j < text.length && text[j] !== "'"; j += 1) if (text[j] === "\\") j += 1;
    } else if (c === "'") {
      j = text.indexOf("'", j + 1);
      if (j < 0) break;
    } else if (c === '"') {
      for (j += 1; j < text.length && text[j] !== '"'; j += 1) if (text[j] === escapeChar) j += 1;
    } else if (c === "#" && /[\s(;&|]/.test(text[j - 1] ?? " ")) {
      const end = text.indexOf("\n", j);
      j = (end < 0 ? text.length : end) - 1;
    } else if (!ps && text.startsWith("<<<", j)) {
      j += 2; // Consume the whole here-string operator before looking for a heredoc.
    } else if (!ps && text.startsWith("<<", j)) {
      const heredoc = execAt(HEREDOC_START, text, j);
      if (heredoc) {
        heredocs.push({ delimiter: heredoc[2] ?? heredoc[3] ?? heredoc[4], strip: heredoc[1] === "-" });
        j += heredoc[0].length - 1;
      }
    } else if (c === "\n" && heredocs.length) {
      j = readHeredocBodies(text, j + 1, heredocs) - 1;
      heredocs.length = 0;
    } else if (c === open) depth += 1;
    else if (c === close && --depth === 0) return j;
  }
  throw new ParseError(`unclosed ${open}`);
}

// A fresh id for a subshell or nested script, which scopes the `cd` inside it.
function nextId(ids) {
  ids.n += 1;
  return ids.n;
}

// Splits a script into raw simple commands: words with quotes removed (a word built from `$x` or
// a substitution is `dynamic`), the text each came from, the subshell group it runs in, its
// heredocs and here-strings, and the substitutions inside it, still unparsed. For `Variables`, each
// word also keeps its `parts` (literal text, quoted or not, and named variables), and each command
// the operators read `before` it and the one right `after` it.
function lex(text, shell, group, ids) {
  const ps = shell === "powershell";
  const commands = [];
  const groups = [...group];
  const pending = [];
  let i = 0;
  let cmd = null;
  let word = null;
  let redirect = null;
  let operators = [];

  const begin = () => {
    if (cmd) return;
    cmd = { words: [], start: i, end: i, group: [...groups], heredocs: [], herestrings: [], nested: [], writes: [], before: operators, after: null, setsAny: false };
    operators = [];
  };
  const operator = (op) => {
    const last = commands.at(-1);
    if (last && operators.length === 0) last.after = op;
    // A line break right after `&&`, `||` or `|` continues the list.
    if (op !== "\n" || !["&&", "||", "|"].includes(operators.at(-1))) operators.push(op);
  };
  const append = (s, { dynamic = false, quoted = false, name = null, inexact = false } = {}) => {
    begin();
    word ??= { text: "", dynamic: false, parts: [] };
    word.text += s;
    if (dynamic) word.dynamic = true;
    const last = word.parts.at(-1);
    if (last && !dynamic && !last.dynamic && last.quoted === quoted && last.inexact === inexact) last.text += s;
    else word.parts.push({ text: s, dynamic, quoted, name, inexact });
  };
  const literal = (s) => append(s, { quoted: true });
  const endWord = () => {
    if (word === null) return;
    if (redirect === "herestring") cmd.herestrings.push(word.text);
    else if (redirect === "write") cmd.writes.push(word);
    else if (redirect?.heredoc) {
      const heredoc = { delimiter: word.text, strip: redirect.strip, body: "", lines: 0 };
      cmd.heredocs.push(heredoc);
      pending.push(heredoc);
    } else if (redirect === null) cmd.words.push(word);
    redirect = null;
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (cmd) {
      cmd.end = i;
      commands.push(cmd);
    }
    cmd = null;
    redirect = null;
  };
  const nested = (from, to, raw) => {
    begin();
    cmd.nested.push(text.slice(from, to));
    if (!ps && raw.startsWith("$((") && ARITHMETIC_SETS.test(raw)) cmd.setsAny = true;
    append(raw, { dynamic: true });
  };
  const readHeredocs = () => {
    i = readHeredocBodies(text, i, pending);
    pending.length = 0;
  };
  const readRedirect = () => {
    begin();
    word = null; // a file-descriptor number before the operator
    if (!ps && text.startsWith("<<<", i)) {
      redirect = "herestring";
      return i + 3;
    }
    if (!ps && text.startsWith("<<", i)) {
      const strip = text[i + 2] === "-";
      redirect = { heredoc: true, strip };
      return i + (strip ? 3 : 2);
    }
    let j = i;
    if (text[j] === "&" || text[j] === "*") j += 1;
    j += 1;
    if (text[j] === ">" || text[j] === "|") j += 1;
    if (text[j] === "&") {
      const fd = execAt(FD_NUMBER, text, j + 1);
      if (fd) return j + 1 + fd[0].length;
      j += 1;
    }
    // An output redirect's target is a file the command writes, checked against Protected paths.
    redirect = text.slice(i, j).includes(">") ? "write" : "target";
    return j;
  };

  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (c === (ps ? "`" : "\\")) {
      if (next === "\n" || (next === "\r" && text[i + 2] === "\n")) i += next === "\n" ? 2 : 3;
      else {
        if (next !== undefined) literal(next);
        i += 2;
      }
    } else if (c === "'") {
      literal("");
      let j = i + 1;
      let s = "";
      for (;;) {
        const close = text.indexOf("'", j);
        if (close < 0) throw new ParseError("unterminated single quote");
        s += text.slice(j, close);
        if (ps && text[close + 1] === "'") {
          s += "'";
          j = close + 2;
        } else {
          i = close + 1;
          break;
        }
      }
      literal(s);
    } else if (!ps && c === "$" && next === "'") {
      let j = i + 2;
      let s = "";
      while (j < text.length && text[j] !== "'") {
        s += text[j] === "\\" ? text.slice(j, j + 2) : text[j];
        j += text[j] === "\\" ? 2 : 1;
      }
      if (j >= text.length) throw new ParseError("unterminated $' quote");
      append(s, { quoted: true, inexact: s.includes("\\") }); // its escapes stay as written
      i = j + 1;
    } else if (c === '"') {
      literal("");
      let j = i + 1;
      for (;;) {
        if (j >= text.length) throw new ParseError("unterminated double quote");
        const ch = text[j];
        if (ch === '"' && !(ps && text[j + 1] === '"')) break;
        if (ch === '"') {
          literal('"');
          j += 2;
        } else if (ch === (ps ? "`" : "\\")) {
          const nx = text[j + 1] ?? "";
          if (ps || '$`"\\\n'.includes(nx)) literal(nx === "\n" ? "" : nx);
          else literal(`\\${nx}`);
          j += 2;
        } else if (ch === "$" && text[j + 1] === "(") {
          const close = scanClose(text, j + 2, "(", ")", shell);
          nested(j + 2, close, text.slice(j, close + 1));
          j = close + 1;
        } else if (!ps && ch === "`") {
          const close = text.indexOf("`", j + 1);
          if (close < 0) throw new ParseError("unterminated backtick");
          nested(j + 1, close, text.slice(j, close + 1));
          j = close + 1;
        } else {
          const variable = !ps && ch === "$" ? execAt(BASH_VARIABLE, text, j) : null;
          if (variable) append(variable[0], { dynamic: true, quoted: true, name: variable[1] ?? variable[2] });
          else append(ch, { quoted: true, dynamic: ch === "$" && /[\w{@*#?$!:]/.test(text[j + 1] ?? "") });
          j += variable ? variable[0].length : 1;
        }
      }
      i = j + 1;
    } else if (ps && c === "@" && (next === "'" || next === '"') && /^\r?\n/.test(text.slice(i + 2))) {
      const close = text.indexOf(`\n${next}@`, i + 2);
      if (close < 0) throw new ParseError("unterminated here-string");
      append(text.slice(text.indexOf("\n", i) + 1, close).replace(/\r$/, ""));
      i = close + 3;
    } else if ((c === "$" || (ps && c === "@")) && next === "(") {
      const close = scanClose(text, i + 2, "(", ")", shell);
      nested(i + 2, close, text.slice(i, close + 1));
      i = close + 1;
    } else if (!ps && c === "`") {
      const close = text.indexOf("`", i + 1);
      if (close < 0) throw new ParseError("unterminated backtick");
      nested(i + 1, close, text.slice(i, close + 1));
      i = close + 1;
    } else if (!ps && c === "$" && execAt(BASH_VARIABLE, text, i)) {
      const [whole, bare, braced] = execAt(BASH_VARIABLE, text, i);
      append(whole, { dynamic: true, name: bare ?? braced });
      i += whole.length;
    } else if (c === "$" && next === "{") {
      const close = scanClose(text, i + 2, "{", "}", shell);
      append(text.slice(i, close + 1), { dynamic: true });
      i = close + 1;
    } else if (c === "$" && /[\w@*#?$!:^-]/.test(next ?? "")) {
      const name = execAt(VARIABLE, text, i)[0];
      append(name, { dynamic: true });
      i += name.length;
    } else if (c === "#" && word === null) {
      const end = text.indexOf("\n", i);
      i = end < 0 ? text.length : end;
    } else if (ps && c === "<" && next === "#") {
      const end = text.indexOf("#>", i + 2);
      if (end < 0) throw new ParseError("unterminated <# comment");
      i = end + 2;
    } else if (c === " " || c === "\t" || c === "\r") {
      endWord();
      i += 1;
    } else if (c === "\n") {
      endCommand();
      operator("\n");
      i += 1;
      if (pending.length) readHeredocs();
    } else if (c === ";") {
      endCommand();
      operator(";");
      i += 1;
    } else if (c === "&" && next === "&") {
      endCommand();
      operator("&&");
      i += 2;
    } else if (!ps && c === "&" && next === ">") {
      endWord();
      i = readRedirect();
    } else if (c === "&") {
      // PowerShell's call operator (`& 'C:/.../bash.exe' -lc '...'`) starts a command.
      if (ps && cmd === null) i += 1;
      else {
        endCommand();
        operator("&");
        i += 1;
      }
    } else if (c === "|") {
      endCommand();
      operator(next === "|" ? "||" : "|");
      i += next === "|" || (!ps && next === "&") ? 2 : 1;
    } else if (!ps && (c === "<" || c === ">") && next === "(") {
      const close = scanClose(text, i + 2, "(", ")", shell);
      nested(i + 2, close, text.slice(i, close + 1));
      i = close + 1;
    } else if (c === ">" || (!ps && c === "<")) {
      // An unquoted `<` or `>` is always an operator (`cat<<EOF`, `echo x>f`); a word of digits
      // (or PowerShell's `*`) right before it is the stream it redirects, not an argument.
      if (word !== null && !/^\d+$/.test(word.text) && !(ps && word.text === "*")) endWord();
      i = readRedirect();
    } else if (!ps && c === "(" && word?.text.endsWith("=")) {
      const close = scanClose(text, i + 1, "(", ")", shell);
      append(text.slice(i, close + 1), { dynamic: true }); // an array
      i = close + 1;
    } else if (ps && c === "(" && cmd !== null) {
      // An expression as an argument: `git branch -D (git branch --list 't*')`.
      const close = scanClose(text, i + 1, "(", ")", shell);
      nested(i + 1, close, text.slice(i, close + 1));
      i = close + 1;
    } else if (c === "(" || c === ")") {
      // A `(` after a word opens a function's body or a pattern, and `((` is arithmetic.
      const opaque = c === "(" && (cmd !== null || next === "(");
      endCommand();
      if (opaque) operator("opaque");
      operator(c);
      if (!ps && c === "(") groups.push(nextId(ids));
      else if (!ps && groups.length > group.length) groups.pop();
      i += 1;
    } else if ((c === "{" || c === "}") && word === null && (ps || next === undefined || /[\s;]/.test(next))) {
      endCommand();
      operator(c);
      i += 1;
    } else {
      append(c);
      i += 1;
    }
  }
  endCommand();
  if (pending.length) throw new ParseError(`heredoc without its closing ${pending[0].delimiter}`);
  return commands;
}

// `git.exe`, `C:\Program Files\Git\bin\git.exe` and `/usr/bin/git` are all `git`.
export function programName(word) {
  return slashes(word)
    .split("/")
    .at(-1)
    .toLowerCase()
    .replace(/\.(exe|cmd|bat|com|ps1)$/, "");
}

const ASSIGNMENT = /^[A-Za-z_]\w*(\[[^\]]*\])?\+?=/;
const RESERVED = new Set(["if", "then", "else", "elif", "do", "while", "until", "!", "time"]);

// Drops what runs a command rather than being it: `VAR=x`, `env`, `sudo`, `command`, `exec`...
// `moved` is true when a prefix runs the command in another directory (`env -C`, `sudo -D`).
function stripPrefixes(words) {
  let i = 0;
  let moved = false;
  const flagsThen = (withValue) => {
    for (; i < words.length && words[i].text.startsWith("-"); i += withValue.test(words[i].text) ? 2 : 1) {
      if (/^(-D|--chdir(=.*)?)$/.test(words[i].text)) moved = true;
    }
  };
  while (i < words.length) {
    const text = words[i].text;
    const program = programName(text);
    if (ASSIGNMENT.test(text) || RESERVED.has(text)) i += 1;
    else if (program === "env") {
      i += 1;
      while (i < words.length && (words[i].text.startsWith("-") || ASSIGNMENT.test(words[i].text))) {
        if (/^(-C|--chdir(=.*)?)/.test(words[i].text)) moved = true;
        i += /^(-u|--unset|-C|--chdir|-S|--split-string)$/.test(words[i].text) ? 2 : 1;
      }
    } else if (program === "sudo" || program === "doas") {
      i += 1;
      flagsThen(/^-[ugpChrtUD]$/);
    } else if (["command", "builtin", "exec", "nohup", "nice"].includes(program)) {
      i += 1;
      flagsThen(/^-n$/);
    } else if (program === "timeout") {
      i += 1;
      flagsThen(/^(-s|-k|--signal|--kill-after)$/);
      i += 1;
    } else break;
  }
  return { words: words.slice(i), moved };
}

// --- Variables -----------------------------------------------------------------------------------

// All the text variables may add to one command; past it they are unknown, so values that double
// (`A=$A$A`) cannot grow without end.
const MAX_EXPANSION = 256 * 1024;
const LOOPS = new Set(["for", "select", "while", "until"]);
const BLOCKS = new Set([...LOOPS, "if"]);
const BLOCK_ENDS = new Set(["done", "fi"]);
// Builtins that set the variables they name, and those after which a name no longer takes a plain
// value (`declare -l`, `readonly`).
const SETTERS = new Set(["read", "mapfile", "readarray", "unset", "getopts", "let", "printf", "wait"]);
const DECLARERS = new Set(["declare", "typeset", "local", "readonly"]);
const RUNS_HERE = new Set(["eval", "source", "."]);
const CD_PROGRAMS = new Set(["cd", "chdir", "set-location", "sl"]);
const PUSH_PROGRAMS = new Set(["pushd", "push-location"]);
const POP_PROGRAMS = new Set(["popd", "pop-location"]);
const MOVERS = new Set([...CD_PROGRAMS, ...PUSH_PROGRAMS, ...POP_PROGRAMS]);
// Variables bash changes by itself.
const SHELL_SET = new Set(["PWD", "OLDPWD", "RANDOM", "SRANDOM", "SECONDS", "LINENO", "REPLY", "OPTARG", "OPTIND", "_"]);

// `NAME=value` as its name and the value's parts (null for `NAME+=`, `NAME[0]=`), or null when the
// word is not an assignment: bash takes one only from an unquoted name.
function assignmentOf(word) {
  const [first, ...others] = word.parts ?? [];
  if (!first || first.quoted || first.dynamic) return null;
  const match = ASSIGNMENT.exec(first.text);
  if (!match) return null;
  const name = /^\w+/.exec(match[0])[0];
  const plain = match[0] === `${name}=`;
  return { name, parts: plain ? [{ ...first, text: first.text.slice(match[0].length) }, ...others] : null };
}

const isKeyword = (word) => word.parts?.length === 1 && !word.parts[0].quoted && !word.parts[0].dynamic;

// What a bash script's variables are known to hold at each command, read in order. A value is known
// only from a plain assignment that certainly ran, of literal text, `HOME` and other known variables;
// everything else makes the variable unknown, so the guard never guesses. Changes go on an undo log,
// which a subshell's end rolls back, so any number of subshells costs linear time.
class Variables {
  constructor(home) {
    this.known = new Map(home ? [["HOME", slashes(home)]] : []);
    this.off = false; // in another shell's script, whose variables this one has partly filled in
    this.lost = false; // for good, once a function, a `case` or `IFS` puts values past following
    this.undo = [];
    this.fixed = new Set(); // names that never take a plain value again
    this.left = MAX_EXPANSION;
  }

  mark() {
    return this.undo.length;
  }

  rollback(mark) {
    while (this.undo.length > mark) this.undo.pop()();
  }

  set(name, value) {
    if (name === "IFS") this.lost = true; // it changes how values split
    const map = this.known;
    const old = map.get(name);
    const known = value !== null && !this.off && !this.lost && !this.fixed.has(name) && !SHELL_SET.has(name);
    if (!known && old === undefined) return;
    this.undo.push(() => (old === undefined ? map.delete(name) : map.set(name, old)));
    if (known) map.set(name, value);
    else map.delete(name);
  }

  forgetAll({ off = false } = {}) {
    const { known, off: wasOff } = this;
    this.undo.push(() => {
      this.known = known;
      this.off = wasOff;
    });
    this.known = new Map();
    this.off ||= off;
  }

  lookup(part) {
    const value = part.name === null || this.lost ? undefined : this.known.get(part.name);
    if (value === undefined || value.length > this.left) return undefined;
    this.left -= value.length;
    return value;
  }

  // The value an assignment gives, or null when it is unknown. An empty one counts as unknown.
  valueOf(parts) {
    if (parts === null) return null;
    let value = "";
    for (const [i, part] of parts.entries()) {
      let text = part.dynamic ? this.lookup(part) : part.text;
      if (text === undefined || part.inexact) return null;
      if (i === 0 && !part.quoted && !part.dynamic && /^~(\/|$)/.test(text)) {
        const home = this.known.get("HOME");
        if (home === undefined) return null;
        text = home + text.slice(1);
      }
      value += text;
    }
    return value === "" || value.startsWith("~") || value.includes(":~") ? null : value;
  }

  // A word as the command receives it, with known variables written out: several words when an
  // unquoted value holds spaces. One of unknown value stays as written, and `dynamic`.
  expand(word, { split = true } = {}) {
    if (!word.parts?.some((part) => part.name !== null)) return [word];
    const words = [];
    let current = null;
    const add = (text, dynamic) => {
      current ??= { text: "", dynamic: false };
      current.text += text;
      current.dynamic ||= dynamic;
    };
    for (const part of word.parts) {
      const value = part.dynamic ? this.lookup(part) : undefined;
      if (value === undefined) add(part.text, part.dynamic);
      else if (part.quoted || !split) add(value, false);
      else {
        for (const [i, piece] of value.split(/[ \t\n]+/).entries()) {
          if (i > 0 && current) {
            words.push(current);
            current = null;
          }
          if (piece) add(piece, false);
        }
      }
    }
    if (current) words.push(current);
    return words;
  }
}

// What one command does to variables, read from its words as written: the assignments it makes, the
// names it sets to something unknown, whether it could set `any`, and whether what follows is `lost`.
function variableEffects(raw) {
  const { words } = stripPrefixes(raw.words);
  const program = words.length ? programName(words[0].text) : "";
  const args = words.slice(1);
  const none = { program, assigns: [], sets: [], any: raw.setsAny, lost: program === "case" || program === "function" };
  if (words.length === 0) {
    // Not `env A=x`, whose assignment is for the command it runs.
    const own = raw.words.slice(leadingKeywords(raw).length).map(assignmentOf);
    return own.every(Boolean) ? { ...none, assigns: own } : none;
  }
  // A trap can set anything between any two commands; one on a signal or `EXIT` runs too late to matter.
  if (program === "trap" && args.some((arg) => /^(DEBUG|ERR|RETURN)$/.test(arg.text))) return { ...none, lost: true };
  if (program === "export") {
    return { ...none, together: true, assigns: args.map(assignmentOf).filter(Boolean), any: none.any || args.some((arg) => arg.dynamic && !assignmentOf(arg)) };
  }
  if (program === "for" || program === "select") return { ...none, sets: args.slice(0, 1).map((arg) => arg.text) };
  if (RUNS_HERE.has(program)) return { ...none, any: true };
  if (!SETTERS.has(program) && !DECLARERS.has(program)) return none;
  // Every name in the arguments: too many is harmless. `read -aLIST` names one inside an option.
  const named = program === "printf" ? args.filter((arg, i) => arg.text.startsWith("-v") || args[i - 1]?.text === "-v") : args;
  const sets = named.flatMap((arg) => [...(arg.text.match(/[A-Za-z_]\w*/g) ?? []), ...(arg.text.startsWith("-") ? [arg.text.slice(2)] : [])]);
  return { ...none, sets, fixes: DECLARERS.has(program), any: none.any || named.some((arg) => arg.dynamic && !assignmentOf(arg)) };
}

// The shell keywords a command starts with (`do`, `if`, `then`...).
function leadingKeywords(raw) {
  const found = [];
  for (const word of raw.words) {
    if (!isKeyword(word) || !(RESERVED.has(word.text) || BLOCKS.has(word.text) || BLOCK_ENDS.has(word.text))) break;
    found.push(word.text);
    if (word.text === "for" || word.text === "select") break;
  }
  return found;
}

// Follows a script's lists, blocks and subshells, so that `Variables` learns only of assignments
// that certainly ran, and `resolveDirs` of the `cd`s that may not have. `enter` takes each command
// before its words are read, and `leave` after. PowerShell gets the `cd`s only: its lists, and its
// `{ }` blocks, any of which may be skipped or repeated.
class Flow {
  constructor(commands, variables, shell) {
    this.commands = commands;
    this.variables = variables;
    this.bash = shell === "bash";
    this.frames = [this.list("script")];
    this.blocks = 0;
    this.loops = 0;
    this.cases = 0;
    this.adrift = []; // the groups whose directory is unknown from the next command on
    this.wandering = false; // once a function that moves is defined, it may be called anywhere
  }

  // One `&&`/`||` list: `skippable` once `||` may have skipped what follows, `fallible` once a
  // command in it may have failed, with the names set since the list began. `moved` is the group a
  // `cd` moved since the block began, and `unsure` is true when that hangs on a command before it.
  list(kind) {
    return { kind, mark: this.variables.mark(), skippable: false, fallible: false, assigned: [], provisional: [], moved: null, unsure: false };
  }

  get here() {
    return this.frames.at(-1);
  }

  forget(names) {
    for (const name of names) this.variables.set(name, null);
  }

  // The end of a list, or a `||`: what ran only if the commands before it succeeded is unsure now.
  settle(op) {
    const { here } = this;
    this.forget(op === "&" ? here.assigned : here.provisional);
    here.provisional = [];
    if (here.moved && (here.unsure || op === "&")) this.adrift.push(here.moved);
    here.unsure = false;
    if (op === "||") here.skippable = true;
    else Object.assign(here, { skippable: false, fallible: false, assigned: [] });
  }

  open(kind) {
    this.frames.push(this.list(kind));
    if (kind !== "(") this.blocks += 1;
  }

  close(kind, group) {
    if (this.frames.length === 1 || this.here.kind !== kind) {
      this.variables.lost = true; // lost track of the structure
      if (kind !== "(") this.adrift.push(group);
      return;
    }
    const { mark, moved } = this.frames.pop();
    if (kind !== "(") this.blocks -= 1;
    else if (this.bash) this.variables.rollback(mark);
    this.here.fallible = true;
    if (!moved || (kind === "(" && this.bash)) return; // a subshell's `cd` ends with it
    this.here.moved = moved;
    if (kind === "(") return;
    this.adrift.push(moved);
    if (kind === "{" && this.bash && this.variables.lost) this.wandering = true;
  }

  // A loop's body can run again after setting a variable or moving, so every name it sets, and the
  // directory when it moves, is unknown from the loop's start. Read once for the outermost loop, so
  // nested loops cost linear time.
  enterLoop(index) {
    const { group } = this.commands[index];
    let depth = 0;
    let moves = false;
    for (let k = index; k < this.commands.length; k += 1) {
      const raw = this.commands[k];
      const effects = variableEffects(raw);
      if (effects.any || effects.lost || (k > index && raw.before.includes("opaque"))) this.variables.forgetAll();
      this.forget([...effects.sets, ...effects.assigns.map((assign) => assign.name)]);
      if (MOVERS.has(effects.program) && raw.group.length === group.length) moves = true;
      for (const word of leadingKeywords(raw)) depth += LOOPS.has(word) ? 1 : word === "done" ? -1 : 0;
      if (depth <= 0) break;
    }
    if (moves) this.adrift.push(group);
  }

  // The same for a PowerShell block, which may be a loop's: the outermost one, read once.
  enterBlock(index) {
    let depth = 0;
    for (let k = index; k < this.commands.length; k += 1) {
      const raw = this.commands[k];
      for (const op of raw.before) depth += op === "{" ? 1 : op === "}" ? -1 : 0;
      if (k > index && depth <= 0) return;
      if (MOVERS.has(variableEffects(raw).program)) {
        this.adrift.push(raw.group);
        return;
      }
    }
  }

  enter(index) {
    const raw = this.commands[index];
    for (const op of raw.before) {
      if (op === "opaque") this.variables.lost = true;
      else if (op === "{") {
        if (!this.bash && this.blocks === 0) this.enterBlock(index);
        this.open(op);
      } else if (op === "(") this.open(op);
      else if (op === ")") this.close("(", raw.group);
      else if (op === "}") this.close("{", raw.group);
      else if (op === "|") this.here.fallible = true;
      else if (op !== "&&") this.settle(op);
    }
    if (this.wandering) this.adrift.push(raw.group);
    if (!this.bash) return;
    for (const word of leadingKeywords(raw)) {
      if (LOOPS.has(word)) {
        if (this.loops === 0) this.enterLoop(index);
        this.loops += 1;
        this.open("do");
      } else if (word === "if") this.open("if");
      else if (word === "done") {
        this.loops -= 1;
        this.close("do", raw.group);
      } else if (word === "fi") this.close("if", raw.group);
      else if ((word === "else" || word === "elif") && this.here.moved) this.adrift.push(this.here.moved);
    }
  }

  // True when bash runs the command in a subshell of its own, as part of a pipe.
  piped(raw) {
    return this.bash && (raw.before.at(-1) === "|" || raw.after === "|");
  }

  leave(index) {
    const raw = this.commands[index];
    const { program, ...effects } = variableEffects(raw);
    if (this.bash) this.assign(raw, program, effects);
    if (MOVERS.has(program) && !this.piped(raw)) this.move(raw.group);
    // A plain assignment cannot fail; one with a substitution takes the substitution's status. A
    // `cd` that runs is taken to work, so `cd x && S=/path; ...` sets `S`.
    const plain = (effects.assigns.length > 0 || CD_PROGRAMS.has(program)) && raw.nested.length === 0;
    if (!plain || leadingKeywords(raw).length > 0) this.here.fallible = true;
  }

  move(group) {
    const { here } = this;
    here.moved = group;
    if (here.skippable) this.adrift.push(group);
    else if (here.fallible || this.cases > 0) here.unsure = true;
  }

  assign(raw, program, { assigns, sets, any, lost, fixes = false, together = false }) {
    const { variables, here } = this;
    if (program === "case") this.cases += 1;
    if (program === "esac") this.cases -= 1;
    if (lost) variables.lost = true;
    if (any) variables.forgetAll();
    this.forget(sets);
    if (fixes) for (const name of sets) variables.fixed.add(name);
    // In a block or behind a `||` it may not run; in a pipe it runs in a subshell.
    const certain = this.blocks === 0 && !here.skippable && !this.piped(raw);
    // `export` reads all its values before it sets any; plain assignments go one by one.
    const values = together ? assigns.map(({ parts }) => variables.valueOf(parts)) : null;
    for (const [i, { name, parts }] of assigns.entries()) {
      variables.set(name, certain ? (values ? values[i] : variables.valueOf(parts)) : null);
      here.assigned.push(name);
      if (here.fallible) here.provisional.push(name);
    }
  }
}

const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh"]);

// The scripts a command hands to another shell, which are checked as commands too.
function wrappedScripts(program, args, raw) {
  if (SHELLS.has(program)) {
    let i = 0;
    let dashC = false;
    for (; i < args.length; i += 1) {
      const arg = args[i];
      if (arg === "--") {
        i += 1;
        break;
      }
      if (/^[-+][A-Za-z]+$/.test(arg)) {
        if (arg.startsWith("-") && arg.includes("c")) dashC = true;
        if (/o$/i.test(arg)) i += 1;
      } else if (arg === "--rcfile" || arg === "--init-file") i += 1;
      else if (!arg.startsWith("--")) break;
    }
    if (dashC) return i < args.length ? [{ text: args[i], shell: "bash" }] : [];
    // No script argument: the shell reads its standard input, so a heredoc body is commands.
    if (i >= args.length) {
      return [...raw.heredocs.map((h) => h.body), ...raw.herestrings].map((text) => ({ text, shell: "bash" }));
    }
    return [];
  }
  if (program === "eval") return [{ text: args.join(" "), shell: "bash" }];
  if (program === "invoke-expression" || program === "iex") return [{ text: args.join(" "), shell: "powershell" }];
  if (program === "cmd") {
    // Git Bash rewrites `/c` as a path, so `cmd //c` is how it is written there.
    const at = args.findIndex((arg) => /^\/{1,2}[ck]$/i.test(arg));
    return at < 0 ? [] : [{ text: args.slice(at + 1).join(" "), shell: "bash" }];
  }
  if (program === "pwsh" || program === "powershell") {
    for (let i = 0; i < args.length; i += 1) {
      const flag = args[i].toLowerCase().replace(/^\//, "-");
      if (/^-c(o(m(m(a(n(d)?)?)?)?)?)?$/.test(flag)) {
        return [{ text: args.slice(i + 1).join(" "), shell: "powershell" }];
      }
      if (flag === "-e" || flag === "-ec" || (flag.length >= 4 && "-encodedcommand".startsWith(flag))) {
        const decoded = Buffer.from(args[i + 1] ?? "", "base64").toString("utf16le");
        return [{ text: decoded, shell: "powershell" }];
      }
      if (/^-(f|file)$/.test(flag)) return [];
      if (/^-(ex|ep|executionpolicy|wd|workingdirectory|of|outputformat|if|inputformat|settingsfile|configurationname)$/.test(flag)) {
        i += 1;
      } else if (!flag.startsWith("-")) {
        // A bare argument is a command to Windows PowerShell and a script file to pwsh.
        return program === "powershell" ? [{ text: args.slice(i).join(" "), shell: "powershell" }] : [];
      }
    }
  }
  return [];
}

// xargs stops reading options at the program. A short option taking a value can end
// a cluster (-0rn 1) or carry it (-n1). With -I, stdin replaces a marker instead of
// supplying extra arguments at the end.
function xargsCommand(words) {
  let i = 1;
  let marker = null;
  while (i < words.length && words[i].text.startsWith("-")) {
    const option = words[i].text;
    i += 1;
    if (option === "--") break;
    if (option.startsWith("--")) {
      if (option === "--replace") marker = "{}";
      else if (option.startsWith("--replace=")) marker = option.slice(10);
      else if (/^--(arg-file|delimiter|max-args|max-chars|max-lines|max-procs|process-slot-var)$/.test(option)) i += 1;
    } else {
      const flag = /^-[0oprtx]*([aEdILnPsiel])(.*)$/.exec(option);
      if (!flag) continue;
      const [, name, attached] = flag;
      if (name === "i") marker = attached || "{}";
      else if (name === "I") {
        marker = attached || words[i]?.text;
        if (!attached) i += 1;
      } else if (!attached && name !== "e" && name !== "l") i += 1;
    }
  }
  return { words: words.slice(i), marker };
}

const FIND_ACTIONS = new Set(["-exec", "-execdir", "-ok", "-okdir"]);
const FIND_PATTERN = /^-(i?(name|path|wholename|regex|lname)|printf|fprintf|fprint0?)$/;

// These programs pass an argument vector, not shell text. Keep quoted arguments
// together and check each find action separately, including its own working directory.
function* launchedCommands(program, words) {
  if (program === "xargs") yield xargsCommand(words);
  if (program !== "find") return;
  for (let i = 1; i < words.length; i += 1) {
    const action = words[i].text;
    if (FIND_PATTERN.test(action)) {
      i += action === "-fprintf" ? 2 : 1;
      continue;
    }
    if (!FIND_ACTIONS.has(action)) continue;
    const start = i + 1;
    for (i = start; i < words.length; i += 1) {
      if (words[i].text === ";" || (words[i].text === "+" && words[i - 1].text === "{}")) break;
    }
    yield { words: words.slice(start, i), marker: "{}", moved: action.endsWith("dir") };
  }
}

// Every simple command in `text`, in order, with the scripts it runs through substitutions,
// `bash -c`, `eval` or `pwsh -Command` alongside it. Throws a ParseError for text it cannot read
// (an unterminated quote or heredoc), which the caller scans as raw text instead. In bash, a variable
// whose value is known counts as that value; `home` is what `HOME` holds.
export function splitCommands(text, shell = "bash", { home = null } = {}) {
  return splitScript(text, shell, { depth: 0, group: [], ids: { n: 0 }, variables: new Variables(home) });
}

function splitScript(text, shell, { depth, group, ids, variables }) {
  if (depth > 8) throw new ParseError("scripts nested too deeply");
  const out = [];
  const commands = lex(text, shell, group, ids);
  const bash = shell === "bash";
  const flow = new Flow(commands, variables, shell);
  // Adds a command, with the groups whose directory is unknown from it on.
  const emit = (command) => {
    out.push({ ...command, adrift: [...flow.adrift, ...(command.adrift ?? [])] });
    flow.adrift = [];
  };
  // A script inside this one, whose changes to variables end with it.
  const inner = (script, language, raw) => {
    const mark = variables.mark();
    if (script.own) variables.forgetAll({ off: !script.readable });
    const found = splitScript(script.text, language, { depth: depth + 1, group: [...raw.group, nextId(ids)], ids, variables });
    variables.rollback(mark);
    for (const command of found) emit(command);
    return found;
  };
  const visit = (expanded, raw, level, appendsInput = false) => {
    if (level > 8) throw new ParseError("commands nested too deeply");
    const { words, moved } = stripPrefixes(expanded);
    if (words.length === 0 && raw.writes.length === 0) return;
    const writes = bash ? raw.writes.map((word) => variables.expand(word, { split: false })[0]) : raw.writes;
    const program = words.length ? programName(words[0].text) : "";
    emit({
      shell,
      program,
      words: words.map((w) => w.text),
      dynamic: words.map((w) => w.dynamic),
      writes: writes.map((w) => ({ text: w.text, dynamic: w.dynamic })),
      raw: level === 0 ? text.slice(raw.start, raw.end).trim() : words.map((w) => w.text).join(" "),
      group: raw.group,
      moved,
      appendsInput,
      inputNames: words.filter((w) => w.fromInput).map((w) => w.text),
      piped: level === 0 && flow.piped(raw),
      heredocs: raw.heredocs,
    });
    for (const script of wrappedScripts(program, words.slice(1).map((w) => w.text), raw)) {
      // Another shell knows none of this one's variables, and after `eval` none is certain. When this
      // shell has already put values into the script's text, a `$name` left there is not its own.
      const readable = SHELLS.has(program) && !words.some((word) => word.dynamic) && raw.heredocs.length + raw.herestrings.length === 0;
      const found = inner({ text: script.text, own: true, readable }, script.shell, raw);
      // `eval` moves this shell, not one of its own.
      if (program === "eval" && found.some((command) => MOVERS.has(command.program))) flow.adrift.push(raw.group);
    }
    for (const child of launchedCommands(program, words)) {
      const group = [...raw.group, nextId(ids)];
      if (moved || child.moved) flow.adrift.push(group);
      const args = child.words.map((word) =>
        child.marker && word.text.includes(child.marker) ? { ...word, dynamic: true, fromInput: true } : word,
      );
      visit(args, { group, heredocs: [], herestrings: [], writes: [] }, level + 1, !child.marker || appendsInput);
    }
  };
  for (const [index, raw] of commands.entries()) {
    flow.enter(index);
    for (const nested of raw.nested) inner({ text: nested }, shell, raw);
    const expanded = bash ? raw.words.flatMap((word) => variables.expand(word, { split: !assignmentOf(word) })) : raw.words;
    visit(expanded, raw, 0);
    flow.leave(index);
  }
  return out;
}

// --- Directories ---------------------------------------------------------------------------------

const GIT_GLOBAL_WITH_VALUE = new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--super-prefix",
  "--config-env",
]);

// How many words the longest `Git wrappers` prefix takes at `words[at]` (so `cst git` beats
// `cst`), or 0 when none matches. The first word is compared as a program name.
function wrapperLength(words, at, wrappers) {
  let best = 0;
  for (const { words: prefix } of wrappers) {
    const matches = prefix.every((word, k) => (k === 0 ? programName(words[at] ?? "") === word : words[at + k] === word));
    if (matches && prefix.length > best) best = prefix.length;
  }
  return best;
}

// The index of git's first argument in a command's words: 1 after `git`, or past a `Git wrappers`
// prefix, which runs Git with the words after it. -1 when the command does not run Git.
export function gitStart(words, wrappers = []) {
  if (words.length === 0) return -1;
  if (programName(words[0]) === "git") return 1;
  return wrapperLength(words, 0, wrappers) || -1;
}

// The directory each command acts in: the session's, as moved by `cd`, `pushd` and `popd` (a
// subshell's move ends with it), and for git (or a Git wrapper) as moved again by `-C`. Null where
// it cannot be known, as after a `cd` that may have been skipped.
export function resolveDirs(commands, cwd, { platform = process.platform, home = null, wrappers = [] } = {}) {
  const scopes = new Map();
  const start = cwd === null ? null : resolvePath(null, cwd, { platform });
  // Each scope has its directory and its pushd stack, both copied from the enclosing scope.
  const lookup = (group) => {
    const key = group.join(".");
    if (!scopes.has(key)) {
      const parent = group.length ? lookup(group.slice(0, -1)) : { dir: start, stack: [] };
      scopes.set(key, { dir: parent.dir, stack: [...parent.stack] });
    }
    return scopes.get(key);
  };
  const at = (base, command, i) =>
    resolvePath(base, command.words[i], { platform, home, dynamic: command.dynamic[i] });
  const target = (command) =>
    command.words.findIndex(
      (w, index) => index > 0 && w !== "--" && !/^-[LPe@]+$/.test(w) && !/^-(path|literalpath|lp)$/i.test(w),
    );
  return commands.map((command) => {
    for (const group of command.adrift ?? []) Object.assign(lookup(group), { dir: null, stack: [] });
    const scope = lookup(command.group);
    const here = scope.dir;
    if (command.piped && MOVERS.has(command.program)) return here;
    if (CD_PROGRAMS.has(command.program)) {
      const i = target(command);
      scope.dir = i < 0 ? (home ? resolvePath(null, home, { platform }) : null) : at(here, command, i);
      return scope.dir;
    }
    if (PUSH_PROGRAMS.has(command.program)) {
      const i = target(command);
      scope.stack.push(here);
      // A bare `pushd` swaps the top two entries, which is past what this tracks.
      scope.dir = i < 0 ? null : at(here, command, i);
      return scope.dir;
    }
    if (POP_PROGRAMS.has(command.program)) {
      scope.dir = scope.stack.length ? scope.stack.pop() : null;
      return scope.dir;
    }
    const start = gitStart(command.words, wrappers);
    if (start < 0) return here;
    let dir = command.moved ? null : here;
    for (let i = start; i < command.words.length && command.words[i].startsWith("-"); i += 1) {
      if (command.words[i] === "-C") dir = i + 1 < command.words.length ? at(dir, command, i + 1) : null;
      if (GIT_GLOBAL_WITH_VALUE.has(command.words[i])) i += 1;
    }
    return dir;
  });
}

// --- Rules ---------------------------------------------------------------------------------------

const finding = (level, rule, reason) => ({ level, rule, reason });
const shortFlags = (arg) => (/^-[A-Za-z]+$/.test(arg) ? arg.slice(1) : "");

// Asks when the work tree holds changes the command would destroy: tracked changes, or untracked
// files for `git clean`. A state it cannot read asks too (A5).
function dirtyGate(what, state, kind = "tracked") {
  const status = state.status?.() ?? null;
  if (status === null) {
    return [finding("ask", "A5", `Could not check ${state.dir ?? "the target directory"} for uncommitted changes before \`${what}\`.`)];
  }
  if (status[kind] === 0) return [];
  const count = `${status[kind]} ${kind === "tracked" ? "changed" : "untracked"} file(s)`;
  return [finding("ask", "A4", `\`${what}\` would discard uncommitted work: ${state.dir ?? "the work tree"} has ${count}.`)];
}

// A remote's address as its `host` and its `path` (owner and name), for comparing two spellings of
// one repository: without the protocol, user, port, a `www.` or `ssh.` host prefix, trailing `.git`
// or case. Null for one that cannot be compared: a local path, an SSH alias with no dot in it, or a
// form it does not know.
function repositoryAddress(url) {
  const scheme = /^([a-z][a-z+]*):\/\/(?:[^/@]*@)?([^/:@]+)(?::\d+)?\/(.*)$/i.exec(url);
  const [, protocol, host, rest] = scheme ?? /^(?:[^/@:]*@)?()([^/@:]+):(.*)$/.exec(url) ?? [];
  if (!host || !/^[a-z\d-]+(\.[a-z\d-]+)+$/i.test(host)) return null;
  const parts = rest.toLowerCase().split("/").filter(Boolean);
  if (parts.length < 2 || !parts.every((part) => /^[\w.~-]+$/.test(part) && part !== "." && part !== "..")) return null;
  parts.push(parts.pop().replace(/\.git$/, ""));
  return { host: host.toLowerCase().replace(/^(www|ssh)\./, ""), path: parts.join("/"), ssh: !/^(https?|git)$/i.test(protocol) };
}

// Whether two addresses are one repository: true, false, or null when it cannot be told. An SSH host
// may be an alias from the user's SSH config (`github.com-work`), so only its path rules it out.
function sameRepository(one, other) {
  if (one === null || other === null) return null;
  if (one.path !== other.path) return false;
  if (one.host === other.host) return true;
  return one.ssh || other.ssh ? null : false;
}

// `git remote -v` as each remote's fetch and push addresses.
function parseRemotes(out) {
  const found = new Map();
  for (const line of out.split("\n")) {
    const [name, rest = ""] = line.split("\t");
    const [url, kind] = rest.split(" ");
    if (kind !== "(fetch)" && kind !== "(push)") continue;
    if (!found.has(name)) found.set(name, { fetch: [], push: [] });
    found.get(name)[kind.slice(1, -1)].push(url);
  }
  return found;
}

// The findings for a push that lands on `main`: none when it goes to another repository than the
// project's, such as a wiki or a private companion, which take no pull request.
function mainPushGate(remote, state) {
  const where = state.destination?.(remote) ?? null;
  if (where === "other") return [];
  if (where === "project") {
    return [finding("ask", "A1", "This push lands on `main` (or `master`) directly instead of through a pull request.")];
  }
  return [finding("ask", "A5", "This push lands on `main` (or `master`), and the guard could not tell whether that is this project's.")];
}

const LISTED_BRANCHES = 10;

// Asks when a forced branch delete would lose commits: those reachable from the branch and from no
// remote-tracking ref, as of the last fetch. A name it cannot read or find asks too (A5).
function branchDeleteGate(names, state) {
  const what = "`git branch -D`";
  const unknown = (why) => finding("ask", "A5", `Could not tell what ${what} would lose: ${why}.`);
  const list = (items) =>
    items.slice(0, LISTED_BRANCHES).join(", ") + (items.length > LISTED_BRANCHES ? ` and ${items.length - LISTED_BRANCHES} more` : "");
  if (state.elsewhere) return [unknown("the command points Git at another repository")];
  if (state.appendsInput) return [unknown("xargs supplies branch names the guard cannot read")];
  if (state.committed) return [unknown("the same command first moves a branch, which may add commits to it")];
  const branches = state.branches?.() ?? null;
  if (names.length === 0) return [unknown("no branch name could be read")];
  if (branches === null) return [unknown(`the branches of ${state.dir ?? "the target directory"} could not be read`)];
  const readable = (name) => !state.unread?.has(name) && branches.tips.has(name);
  const losing = names.filter((name) => readable(name) && branches.unpushed.has(branches.tips.get(name)));
  const unreadable = names.filter((name) => !readable(name));
  const findings = [];
  if (losing.length) {
    // Counting walks a branch's commits, so only the ones listed are counted.
    const counted = losing.map((name, i) => {
      if (i >= LISTED_BRANCHES) return name;
      const count = unpushedCount(branches.tips.get(name), branches.unpushed);
      return `\`${name}\` (${count} commit${count === 1 ? "" : "s"})`;
    });
    findings.push(finding("ask", "A3", `${what} would delete commits that no remote has, as of the last fetch: ${list(counted)}.`));
  }
  if (unreadable.length) {
    findings.push(unknown(`could not read or find ${list(unreadable.map((name) => `\`${name.slice(0, 80)}\``))}`));
  }
  return findings;
}

// How many commits of `unpushed` (each commit's parents, by id) are reachable from `tip`.
function unpushedCount(tip, unpushed) {
  const seen = new Set([tip]);
  for (const commit of seen) {
    for (const parent of unpushed.get(commit)) if (unpushed.has(parent)) seen.add(parent);
  }
  return seen.size;
}

function classifyPush(args, state) {
  const findings = [];
  const positional = [];
  let force = false;
  let mirror = false;
  let remove = false;
  let all = false;
  let tags = false;
  let repo = null;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--") {
      positional.push(...args.slice(i + 1));
      break;
    }
    if (arg.startsWith("--")) {
      const name = arg.split("=")[0];
      if (name === "--force" || name === "--force-with-lease") force = true;
      else if (name === "--mirror") mirror = true;
      else if (name === "--delete") remove = true;
      else if (name === "--all" || name === "--branches") all = true;
      else if (name === "--tags") tags = true;
      else if (name === "--repo") {
        repo = arg.includes("=") ? arg.slice("--repo=".length) : (args[i + 1] ?? null);
        if (!arg.includes("=")) i += 1;
      } else if (["--push-option", "--receive-pack", "--exec"].includes(name) && !arg.includes("=")) i += 1;
    } else if (shortFlags(arg)) {
      const flags = shortFlags(arg);
      if (flags.includes("f")) force = true;
      if (flags.includes("d")) remove = true;
      if (flags.endsWith("o")) i += 1;
    } else positional.push(arg);
  }
  const refspecs = positional.slice(1);
  if (force || mirror || refspecs.some((ref) => ref.startsWith("+"))) {
    findings.push(
      finding(
        "deny",
        "D5",
        "Force-pushing (`--force`, `-f`, `--force-with-lease`, `--mirror` or a `+` refspec) rewrites the remote's history. Push without it; if history really has to be rewritten, the user runs that push.",
      ),
    );
  }
  if (remove || refspecs.some((ref) => ref.startsWith(":"))) {
    findings.push(finding("ask", "A2", "This push deletes a branch or tag on the remote."));
    return findings;
  }
  const targets = refspecs.map((ref) => {
    const spec = ref.replace(/^\+/, "");
    return spec.slice(spec.indexOf(":") + 1).replace(/^refs\/heads\//, "");
  });
  const remote = positional[0] ?? repo;
  if (all || mirror || targets.some((target) => MAIN_BRANCHES.has(target))) {
    findings.push(...mainPushGate(remote, state));
  } else if (state.appendsInput || refspecs.some((ref) => state.inputNames?.has(ref))) {
    if (state.destination?.(remote) !== "other") {
      findings.push(finding("ask", "A5", "A ref supplied by xargs or find could land on `main`."));
    }
  } else if (refspecs.some((ref) => state.unread?.has(ref)) || targets.some((t) => t === "HEAD" || t === "@") || (refspecs.length === 0 && !tags)) {
    // The current branch, or a name that cannot be read and most often is the current branch.
    const branch = state.elsewhere ? null : (state.branch?.() ?? null);
    if (branch === null && state.destination?.(remote) !== "other") {
      findings.push(finding("ask", "A5", `Could not tell which branch ${state.dir ?? "the target directory"} is on, so not whether this push lands on \`main\`.`));
    } else if (MAIN_BRANCHES.has(branch)) findings.push(...mainPushGate(remote, state));
  }
  return findings;
}

// The subcommand in `args`, the words after `git`, past git's global options, and what follows it.
function gitSubcommand(args) {
  let i = 0;
  while (i < args.length && args[i].startsWith("-")) i += GIT_GLOBAL_WITH_VALUE.has(args[i]) ? 2 : 1;
  return { sub: args[i], options: args.slice(0, i), rest: args.slice(i + 1) };
}

// Findings for one git command; `args` are the words after `git`. `state` gives the directory
// and lazily reads its status, branch and branches, so a harmless command costs no git call.
// `unread` holds the words whose value is unknown. `elsewhere` is true when the command points git at
// another repository than its directory's, and `committed` when it may have put commits on a branch
// by then. `destination` says whose repository a push to a remote reaches.
export function classifyGit(args, state = {}) {
  const { sub, rest } = gitSubcommand(args);
  const has = (...names) => rest.some((arg) => names.includes(arg.split("=")[0]));
  const short = (letter) => rest.some((arg) => shortFlags(arg).includes(letter));

  if (sub === "push") return classifyPush(rest, state);
  if (sub === "branch") {
    const deleting = short("d") || has("--delete");
    if (!short("D") && !(deleting && (short("f") || has("--force")))) return [];
    if (short("r") || short("a") || has("--remotes", "--all")) {
      return [finding("ask", "A3", "This deletes a remote-tracking ref, which the guard uses to tell what a remote already has.")];
    }
    const end = rest.indexOf("--");
    const names = rest.filter((arg, j) => (end >= 0 && j > end) || !arg.startsWith("-"));
    return branchDeleteGate(names, state);
  }
  if (sub === "reset") return has("--hard") ? dirtyGate("git reset --hard", state) : [];
  if (sub === "restore") {
    const staged = has("--staged") || short("S");
    const worktree = has("--worktree") || short("W");
    return !staged || worktree ? dirtyGate("git restore", state) : [];
  }
  if (sub === "switch") {
    return has("--discard-changes", "--force") || short("f") ? dirtyGate("git switch --discard-changes", state) : [];
  }
  if (sub === "clean") {
    if (has("--dry-run") || short("n")) return [];
    if (short("x") || short("X")) {
      return [finding("ask", "A4c", "`git clean -x` also deletes ignored files, such as `.env` and local settings, which `git status` does not show as changes.")];
    }
    return dirtyGate("git clean", state, "untracked");
  }
  if (sub === "checkout") {
    const positional = [];
    // A launcher may supply a path even when no literal argument names a file here.
    let paths = state.appendsInput || rest.some((arg) => state.inputNames?.has(arg));
    for (let j = 0; j < rest.length; j += 1) {
      const arg = rest[j];
      if (arg === "--") {
        paths = true;
        break;
      }
      if (arg.startsWith("--")) {
        const name = arg.split("=")[0];
        if (name === "--force" || name === "--pathspec-from-file") paths = true;
        if (name === "--orphan" && !arg.includes("=")) j += 1;
      } else if (shortFlags(arg)) {
        const flags = shortFlags(arg);
        if (flags.includes("f")) paths = true;
        if (/[bB]$/.test(flags)) j += 1;
      } else positional.push(arg);
    }
    // One word is a branch unless it names a path in the work tree; a second word is a path.
    if (!paths && positional.length >= 2) paths = true;
    if (!paths && positional.length === 1) {
      const [target] = positional;
      // `-`, `@` and `@{-N}` name the previous or current branch, never a path.
      const branchShorthand = target === "-" || target === "@" || /^@\{-\d+\}$/.test(target);
      paths = !branchShorthand && (target === "." || /[*?[]/.test(target) || (state.isPath?.(target) ?? true));
    }
    return paths ? dirtyGate("git checkout", state) : [];
  }
  return [];
}

const GH_VALUE_FLAGS = new Set(["-R", "--repo", "-b", "--body", "-F", "--body-file", "-t", "--subject", "-A", "--author-email", "--match-head-commit"]);

// Findings for one gh command; `args` are the words after `gh`.
export function classifyGh(args) {
  const positional = [];
  const flags = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg.startsWith("-")) {
      flags.push(arg.split("=")[0]);
      if (GH_VALUE_FLAGS.has(arg) || (shortFlags(arg) && "RbFtA".includes(arg.at(-1)))) i += 1;
    } else positional.push(arg);
  }
  if (positional[0] !== "pr" || positional[1] !== "merge") return [];
  const named = [];
  for (const flag of flags) {
    if (["--admin", "--squash", "--rebase", "--auto"].includes(flag)) named.push(flag);
    const letters = shortFlags(flag);
    if (letters.includes("s")) named.push("--squash");
    if (letters.includes("r")) named.push("--rebase");
  }
  if (named.length === 0) return [];
  return [
    finding(
      "deny",
      "D6",
      `\`gh pr merge ${[...new Set(named)].join(" ")}\` is not how pull requests merge here: \`--admin\` skips the required checks, \`--auto\` merges later with no one watching, and \`--squash\`/\`--rebase\` replace the branch's commits. Merge through /land, on the user's word.`,
    ),
  ];
}

// Hazards of Claude Code's Bash tool on this Windows machine (Git Bash): each only warns.
export function windowsWarnings(command, { platform = process.platform, tool = "Bash" } = {}) {
  if (platform !== "win32" || tool !== "Bash") return [];
  const warnings = [];
  const warn = (rule, reason) => warnings.push(finding("warn", rule, reason));
  const { program, words, raw } = command;
  const bare = !/[\\/]/.test(words[0]);
  if (program === "node" && words.some((w) => /^(-e|--eval|-p|--print|-pe)$/.test(w)) && /[\\`]/.test(raw)) {
    warn("W1", "`node -e` with a backslash or backtick: the Bash tool eats backslashes and runs backticks as command substitution. Write the script to a file with the Write tool and run it by path.");
  }
  for (const heredoc of command.heredocs ?? []) {
    if (heredoc.lines > 100 || heredoc.body.includes("`")) {
      warn("W2", `A heredoc of ${heredoc.lines} line(s)${heredoc.body.includes("`") ? " holding backticks" : ""}: long ones, and ones with backticks or apostrophes, fail here with \`unexpected EOF\`. Write the content with the Write tool instead.`);
    }
  }
  if (program === "jq") warn("W3", "There is no `jq` on this machine. Use `gh --jq`, or a `.mjs` script run with node.");
  if (program === "gh" && words.some((w) => w === "--body" || w.startsWith("--body="))) {
    warn("W4", "`gh --body` with inline text: the Bash tool mangles backslashes and backticks in it. Write the body to a file and pass `--body-file`.");
  }
  // Each `$'...'` body is found with a split, then checked for a NUL escape with bounded counts.
  const ansiBodies = raw.split("$'").slice(1).map((rest) => rest.split("'")[0]);
  if (/^(grep|egrep|rg)$/.test(program) && ansiBodies.some((body) => /\\(?:x0{1,2}|0{1,3})(?![0-9])/.test(body))) {
    warn("W5", "`grep $'\\x00'` checks nothing here: bash makes the pattern empty, so it matches every line. Use `grep -cP '\\x00' <file>` (0 is clean).");
  }
  if (bare && (program === "python" || program === "python3")) {
    warn("W6", "A bare `python` may be the Microsoft Store stub, which hangs instead of failing. Prefer node.");
  }
  return warnings;
}

// --- Edits ---------------------------------------------------------------------------------------

// The `<!-- shared:X -->` ... `<!-- /shared:X -->` blocks in LF text, found line by line: each
// opener closes at the first matching closer after it, and an opener inside a closed block is
// part of that block, as with sync-agents.mjs. No regex runs over the whole text.
function sharedBlocks(text) {
  const blocks = [];
  const pending = new Map();
  let offset = 0;
  for (const line of text.split("\n")) {
    const end = offset + line.length;
    const opener = /^<!-- shared:([a-z-]+) -->$/.exec(line);
    const closer = /^<!-- \/shared:([a-z-]+) -->$/.exec(line);
    if (opener && !pending.has(opener[1])) pending.set(opener[1], offset);
    else if (closer && pending.has(closer[1])) {
      const start = pending.get(closer[1]);
      blocks.push({ name: closer[1], start, end, text: text.slice(start, end) });
      for (const [name, at] of pending) if (at >= start) pending.delete(name);
    }
    offset = end + 1;
  }
  return blocks;
}

function occurrences(text, needle) {
  const found = [];
  if (!needle) return found;
  for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + 1)) found.push(at);
  return found;
}

// Codex sends the whole patch as a command. Only headers name paths. Context, additions and
// removals each have a leading character of their own, even when the text looks like a header.
function classifyPatch(command, options) {
  const findings = [];
  const lines = command.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const header = /^\*\*\* (Add File|Update File|Delete File|Move to): (.+)$/.exec(lines[i]);
    if (!header) continue;
    const file = header[2].trim();
    // A move removes the source and can overwrite the destination. Check each as a whole
    // file write. Only an in-place update gets to edit around protected content.
    const inPlace = header[1] === "Update File" && !lines[i + 1]?.startsWith("*** Move to: ");
    const input = { file_path: file };
    if (inPlace) {
      const start = i + 1;
      while (i + 1 < lines.length && !lines[i + 1].startsWith("*** ")) i++;
      input.lines = lines.slice(start, i + 1);
      input.atEnd = lines[i + 1] === "*** End of File";
    } else {
      input.content = "";
    }
    try {
      findings.push(...classifyEdit(inPlace ? "apply_patch" : "Write", input, options));
    } catch (error) {
      // A broken lock on one path must never discard a denial on another.
      findings.push(finding("ask", "G", `Cannot check ${file}: ${error.message}`));
    }
  }
  return findings;
}

// Codex prefers an exact match anywhere ahead of the cursor to one that ignores whitespace.
function findPatchLines(source, start, old, atEnd = false) {
  const last = source.length - old.length;
  const first = atEnd ? Math.max(start, last) : start;
  for (const normalize of [(s) => s, (s) => s.trimEnd(), (s) => s.trim()]) {
    const wanted = old.map(normalize);
    for (let i = first; i <= last; i++) {
      if (wanted.every((line, j) => normalize(source[i + j]) === line)) return i;
    }
  }
  return -1;
}

// Preview an edit without writing it. Return null if a hunk cannot be placed or touches
// a shared block. Context selects the edit but does not change the lines it matches.
function patchedText(text, { lines, atEnd }, blocks = []) {
  const source = text.split("\n");
  if (source.at(-1) === "") source.pop();
  const offsets = [0];
  for (const line of source) offsets.push(offsets.at(-1) + line.length + 1);
  const hunks = [{ anchor: "", body: [] }];
  for (const line of lines) {
    if (line.startsWith("@@")) hunks.push({ anchor: line.slice(3), body: [] });
    else hunks.at(-1).body.push(line);
  }

  const result = [];
  const appended = [];
  let copied = 0;
  let cursor = 0;
  for (const hunk of hunks) {
    if (hunk.anchor) {
      const found = findPatchLines(source, cursor, [hunk.anchor]);
      if (found < 0) return null;
      cursor = found + 1;
    }
    const old = hunk.body.filter((s) => !s.startsWith("+")).map((s) => s.slice(1));
    if (!old.length) {
      for (const line of hunk.body) appended.push(line.slice(1));
      continue;
    }
    cursor = findPatchLines(source, cursor, old, atEnd && hunk === hunks.at(-1));
    if (cursor < 0) return null;
    for (let i = copied; i < cursor; i++) result.push(source[i]);
    for (const line of hunk.body) {
      const pos = offsets[cursor];
      if (line.startsWith("+")) {
        if (blocks.some((b) => b.start < pos && pos < b.end)) return null;
        result.push(line.slice(1));
      } else {
        if (line.startsWith("-")) {
          if (blocks.some((b) => b.start <= pos && pos < b.end)) return null;
        } else result.push(source[cursor]);
        cursor++;
      }
    }
    copied = cursor;
  }
  return result.concat(source.slice(copied), appended).join("\n");
}

// The file is shared with project hooks. Compare the generated registration, including
// its matcher and timeout, independently of formatting and unrelated entries.
function codexRegistrations(text) {
  if (!text) return [];
  let entries;
  try {
    entries = JSON.parse(text)?.hooks?.PreToolUse;
  } catch {
    return [];
  }
  if (!Array.isArray(entries)) return [];
  return entries.flatMap((entry) => {
    if (!Array.isArray(entry?.hooks)) return [];
    const hooks = entry.hooks.filter((hook) =>
      hook?.command === 'node "$(git rev-parse --show-toplevel)/scripts/guard.mjs" --codex');
    return hooks.length ? [{ ...entry, hooks }] : [];
  });
}

function editedText(text, tool, input) {
  if (tool === "Write") return input.content;
  if (tool === "apply_patch") return patchedText(text, input);
  const edits = tool === "MultiEdit" ? input.edits : [input];
  for (const edit of edits ?? []) {
    if (!edit?.old_string || typeof edit.new_string !== "string") return null;
    const old = edit.old_string.replaceAll("\r\n", "\n");
    if (!text.includes(old)) return null;
    text = edit.replace_all
      ? text.replaceAll(old, () => edit.new_string)
      : text.replace(old, () => edit.new_string);
  }
  return text;
}

// Findings for an Edit, Write, MultiEdit or NotebookEdit call.
export function classifyEdit(tool, input, { cwd = null, ctx, settings = emptySettings() }) {
  const { platform } = ctx;
  const target = input.file_path ?? input.notebook_path;
  if (typeof target !== "string") return [];
  const file = resolvePath(cwd, target, { platform, home: ctx.home });
  if (file === null) return [];
  const findings = [];
  const deny = (rule, reason) => findings.push(finding("deny", rule, reason));

  const root = repoRoot(pathApi(platform).dirname(file), ctx);
  const rel = root === null ? null : relativeInside(root, file, platform);
  if (rel !== null) {
    const key = fold(rel, platform);
    const generated = ctx.exists(`${root}/scripts/sync-agents.mjs`);
    if (generated && key.startsWith(".claude/skills/")) {
      deny("D1", `\`${rel}\` is generated from \`.agents/skills/\` by scripts/sync-agents.mjs; an edit here is overwritten. Edit the source and run \`node scripts/sync-agents.mjs\`.`);
    }
    if (generated && key.startsWith(".codex/agents/")) {
      deny("D2", `\`${rel}\` is generated from \`.claude/agents/\` by scripts/sync-agents.mjs; an edit here is overwritten. Edit the source and run \`node scripts/sync-agents.mjs\`.`);
    }
    if (generated && key === ".codex/hooks.json") {
      const text = ctx.readFile(file)?.replaceAll("\r\n", "\n");
      const before = codexRegistrations(text);
      if (before.length && !isDeepStrictEqual(before, codexRegistrations(editedText(text, tool, input)))) {
        deny("D8", "The Codex guard registration is generated by scripts/sync-agents.mjs. Keep it intact when editing project hooks.");
      }
    }
    const installed = new RegExp("^\\.agents/skills/([^/]+)/", platform === "win32" ? "i" : "").exec(rel);
    if (installed) {
      const lockText = ctx.readFile(`${root}/skills-lock.json`);
      const locked = Object.entries(lockText === null ? {} : (JSON.parse(lockText).skills ?? {}));
      const entry = locked.find(([name]) => fold(name, platform) === fold(installed[1], platform));
      if (entry) {
        const [name, { source } = {}] = entry;
        // `.` is this repository installing its own skills (jwh3times/skills itself).
        const fix =
          source === "."
            ? `Edit \`skills/${name}/\` here and run \`npm run build\`.`
            : `Fix it at its source${typeof source === "string" ? `, \`${source}\`` : ""}, then re-run the install command.`;
        deny("D3", `\`.agents/skills/${name}/\` is installed from skills-lock.json, and reinstalling overwrites a local edit. ${fix}`);
      }
    }
    if (key === fold("AGENTS.md", platform)) {
      const current = ctx.readFile(file);
      const blocks = current === null ? [] : sharedBlocks(current.replaceAll("\r\n", "\n"));
      const blockReason = "The `<!-- shared:... -->` blocks in AGENTS.md are written by scripts/sync-agents.mjs from the `agents-md` settings topic. Change the text in jwh3times/skills (settings/agents-md.md) and re-run the sync; edit only outside the markers here.";
      if (blocks.length && tool === "Write" && typeof input.content === "string") {
        const after = sharedBlocks(input.content.replaceAll("\r\n", "\n")).map((b) => b.text);
        if (blocks.map((b) => b.text).join("\0") !== after.join("\0")) deny("D4", blockReason);
      } else if (blocks.length && tool === "apply_patch") {
        if (patchedText(current.replaceAll("\r\n", "\n"), input, blocks) === null) deny("D4", blockReason);
      } else if (blocks.length) {
        const text = current.replaceAll("\r\n", "\n");
        const edits = tool === "MultiEdit" && Array.isArray(input.edits) ? input.edits : [input];
        const overlaps = edits.some((edit) => {
          const needle = typeof edit.old_string === "string" ? edit.old_string.replaceAll("\r\n", "\n") : "";
          return occurrences(text, needle).some((at) =>
            blocks.some((block) => at < block.end && at + needle.length > block.start),
          );
        });
        if (overlaps) deny("D4", blockReason);
      }
    }
  }

  if (tool === "Write" && ctx.exists(file)) findings.push(...protectedFindings(file, "overwrites", settings, ctx));
  return findings;
}

// The literal text an anchored rule's matches all start with (`^docs/agents/x$` gives
// `docs/agents/x`), or null for an unanchored rule. A quantified last character is dropped.
export function literalPrefix(pattern) {
  if (!pattern.startsWith("^")) return null;
  let out = "";
  for (let i = 1; i < pattern.length; i += 1) {
    const c = pattern[i];
    if (c === "\\") {
      const escaped = pattern[i + 1] ?? "";
      if (!/^[^\w\s]$/.test(escaped)) return out;
      out += escaped;
      i += 1;
    } else if ("*?{".includes(c)) return out.slice(0, -1);
    else if (".+()[]|^$".includes(c)) return out;
    else out += c;
  }
  return out;
}

// Asks when `abs` is a protected path. A removal also asks when it takes a protected path with it:
// the repository root or a folder above it, whenever any path is protected, and a folder that an
// anchored rule's literal prefix lies inside (`rm -rf docs` for `^docs/agents/x$`).
function protectedFindings(abs, verb, settings, ctx, { removes = false } = {}) {
  if (settings.protected.length === 0 || abs === null) return [];
  const { platform, root } = ctx;
  const rel = relativeInside(root, abs, platform);
  if (rel === null || rel === "") {
    const holdsRoot = rel === "" || relativeInside(abs, root, platform) !== null;
    if (!removes || !holdsRoot) return [];
    const reasons = settings.protected.map((rule) => rule.reason).join(" ");
    return [finding("ask", "P", `This command ${verb} \`${abs}\`, which holds the whole repository and every protected path in ${SETTINGS_FILE}: ${reasons}`)];
  }
  const key = fold(rel, platform);
  const hit = (rule) => {
    const regex = platform === "win32" ? rule.folded : rule.regex;
    if (regex.test(rel) || regex.test(`${rel}/`)) return true;
    const prefix = removes ? literalPrefix(rule.pattern) : null;
    return Boolean(prefix) && fold(prefix, platform).startsWith(`${key}/`);
  };
  return settings.protected
    .filter(hit)
    .map((rule) => finding("ask", "P", `This command ${verb} \`${rel}\`, protected in ${SETTINGS_FILE}: ${rule.reason}`));
}

const REMOVERS = new Set(["rm", "rmdir", "unlink", "del", "erase", "rd", "remove-item", "ri", "mv", "move", "move-item", "mi"]);
const COPIERS = new Set(["cp", "copy", "copy-item", "cpi", "install"]);
const WRITERS = new Set(["tee", "truncate", "set-content", "sc", "add-content", "ac", "out-file", "new-item", "ni"]);
const PATH_PARAMETERS = /^-(path|literalpath|lp|filepath|destination)$/i;
const PS_SWITCHES = /^-(force|recurse|append|nonewline|passthru|whatif|confirm|noclobber|container)$/i;

// The words naming files a command deletes or overwrites, each marked `removes` when the path
// itself goes (a removal or a move's source) rather than gets written. Redirect targets count.
export function writtenPaths(command, wrappers = []) {
  const { program, shell } = command;
  const args = command.words.map((text, i) => ({ text, dynamic: command.dynamic[i] })).slice(1);
  const named = [];
  const positional = [];
  let target = null;
  for (let i = 0; i < args.length; i += 1) {
    const { text } = args[i];
    if (text === "-t" || text === "--target-directory") {
      target = args[i + 1] ?? null;
      i += 1;
    } else if (text.startsWith("--target-directory=")) target = { ...args[i], text: text.slice(19) };
    else if (PATH_PARAMETERS.test(text)) {
      if (args[i + 1]) named.push(args[i + 1]);
      i += 1;
    } else if (text.startsWith("-")) {
      // A PowerShell parameter that is not a switch takes the next word as its value.
      if (shell === "powershell" && !PS_SWITCHES.test(text) && args[i + 1] && !args[i + 1].text.startsWith("-")) i += 1;
    } else positional.push(args[i]);
  }
  const paths = command.writes.map((word) => ({ ...word, removes: false }));
  const add = (words, removes) => paths.push(...words.map((word) => ({ ...word, removes })));
  if (REMOVERS.has(program)) add([...named, ...positional], true);
  else if (COPIERS.has(program)) add(target ? [target] : named.length ? named : positional.slice(-1), false);
  else if (WRITERS.has(program)) add(named.length ? named : program === "tee" || program === "truncate" ? positional : positional.slice(0, 1), false);
  else if (gitStart(command.words, wrappers) > 0) {
    const git = args.slice(gitStart(command.words, wrappers) - 1);
    const { sub, rest } = gitSubcommand(git.map((word) => word.text));
    if (sub === "rm" && !rest.includes("--cached")) {
      add(git.slice(git.length - rest.length).filter((word) => !word.text.startsWith("-")), true);
    }
  }
  return paths;
}

// A glob stands for the folder it lists (`rm -rf *` removes the contents of `.`).
function globBase(word) {
  const at = word.search(/[*?[]/);
  if (at < 0) return word;
  const head = slashes(word.slice(0, at));
  const slash = head.lastIndexOf("/");
  return slash < 0 ? "." : head.slice(0, slash) || "/";
}

// --- Repository rules ----------------------------------------------------------------------------

const SECTIONS = new Map([
  ["Deny commands", "deny"],
  ["Ask commands", "ask"],
  ["Protected paths", "protected"],
  ["Git wrappers", "wrappers"],
]);

export function emptySettings() {
  return { deny: [], ask: [], protected: [], wrappers: [] };
}

// Parses `docs/agents/guard.md`. Each of its four headings holds `none` (or a `discover:` value,
// which sets no rules) or bullets of the form `` - `<regex>` — <reason> `` (`*` bullets, and an en
// dash or hyphen, work too), a reason continued on indented lines. Under `Git wrappers` the
// backticked text is a command prefix, its words matched literally (`cst git`). Other headings are
// someone else's and ignored. Anything else under the four throws, naming the line.
export function parseGuardSettings(text, file = SETTINGS_FILE) {
  const settings = emptySettings();
  const seen = new Set();
  let section = null;
  let state = null; // { line, none, count }
  let last = null;
  const close = () => {
    if (section && state.count === 0 && !state.none) {
      throw new Error(`${file}:${state.line}: '## ${section}' has no value; write \`none\` or bullets`);
    }
  };
  text.split(/\r?\n/).forEach((line, index) => {
    const n = index + 1;
    const heading = /^(#{1,6})[ \t]+(.*)$/.exec(line);
    if (heading) {
      close();
      // A closing run of `#` is not part of the title; trimmed by hand, not by an overlapping regex.
      let title = heading[2].trim();
      while (title.endsWith("#")) title = title.slice(0, -1);
      title = title.trim();
      section = heading[1] === "##" && SECTIONS.has(title) ? title : null;
      if (section && seen.has(section)) throw new Error(`${file}:${n}: '## ${section}' appears twice`);
      if (section) seen.add(section);
      state = { line: n, none: false, count: 0 };
      last = null;
      return;
    }
    if (!section) return;
    if (!line.trim()) {
      last = null;
      return;
    }
    // `none` (backticked or not) and a `discover:` value (settings/README.md) both mean no rules.
    if (/^`?none`?\.?$/i.test(line.trim()) || /^`?discover:/i.test(line.trim())) {
      if (state.count || state.none) throw new Error(`${file}:${n}: \`none\` must be the only value under '## ${section}'`);
      state.none = true;
      return;
    }
    const bullet = /^[-*][ \t]+`([^`]+)`[ \t]+(?:—|–|--?)[ \t]+(\S.*)$/.exec(line);
    if (bullet) {
      if (state.none) throw new Error(`${file}:${n}: '## ${section}' says \`none\` and also lists rules`);
      if (section === "Git wrappers") {
        const words = bullet[1].trim().split(/\s+/);
        last = { pattern: bullet[1], words: [programName(words[0]), ...words.slice(1)], reason: bullet[2].trim(), line: n };
        settings.wrappers.push(last);
        state.count += 1;
        return;
      }
      let regex;
      let folded;
      try {
        regex = new RegExp(bullet[1]);
        folded = new RegExp(bullet[1], "i");
      } catch (error) {
        throw new Error(`${file}:${n}: invalid regex \`${bullet[1]}\`: ${error.message}`, { cause: error });
      }
      last = { pattern: bullet[1], regex, folded, reason: bullet[2].trim(), line: n };
      settings[SECTIONS.get(section)].push(last);
      state.count += 1;
      return;
    }
    // As in deliver's held paths, reject list items and patterns with a dash even when indented.
    if (last && /^\s+(?![-*+]\s|\d+[.)]\s|`[^`]+`\s+(?:—|–|--?)\s)\S/.test(line)) {
      last.reason += ` ${line.trim()}`;
      return;
    }
    const value = section === "Git wrappers" ? "<command prefix>" : "<regex>";
    throw new Error(
      `${file}:${n}: expected \`none\` or a bullet \`- \\\`${value}\\\` — <reason>\` under '## ${section}'; got ${JSON.stringify(line)}`,
    );
  });
  close();
  return settings;
}

// The repository's rules, and the problem with its file when it is malformed. A malformed file
// must not stop every call (a headless run would be locked out), so the universal rules apply
// alone and the problem rides along as a warning; `--check` fails on it.
function loadSettings(ctx) {
  const text = ctx.readFile(`${ctx.root}/${SETTINGS_FILE}`);
  if (text === null) return { settings: emptySettings(), warnings: [] };
  try {
    return { settings: parseGuardSettings(text), warnings: [] };
  } catch (error) {
    const reason = `${error.message}. Only the universal rules apply until it is fixed; \`node scripts/guard.mjs --check\` shows the problem.`;
    return { settings: emptySettings(), warnings: [finding("warn", "G", reason)] };
  }
}

// --- Decision ------------------------------------------------------------------------------------

// Deny beats ask; warnings ride along as context either way. Null when there is nothing to say.
export function decide(findings) {
  const lines = (level) => [
    ...new Set(findings.filter((f) => f.level === level).map((f) => `[guard ${f.rule}] ${f.reason}`)),
  ];
  const warnings = lines("warn");
  const context = warnings.length ? warnings.join("\n") : null;
  for (const decision of ["deny", "ask"]) {
    const reasons = lines(decision);
    if (reasons.length) return { decision, reason: reasons.join("\n"), context };
  }
  return context === null ? null : { decision: null, reason: null, context };
}

// The hook's stdout: empty, or one hookSpecificOutput object. Only `deny` and `ask` are ever
// written as a permission decision, and only for PreToolUse.
export function render(result, event = "PreToolUse") {
  if (!result) return "";
  const output = { hookEventName: event };
  if (event === "PreToolUse" && (result.decision === "deny" || result.decision === "ask")) {
    output.permissionDecision = result.decision;
    output.permissionDecisionReason = result.reason;
  }
  if (result.context) output.additionalContext = result.context;
  if (Object.keys(output).length === 1) return "";
  return JSON.stringify({ hookSpecificOutput: output });
}

// --- Delivery runs -------------------------------------------------------------------------------

// The Git directory the clone's worktrees share, read from files so that it costs no git call. A
// worktree's `.git` is a file naming its own directory, whose `commondir` names the shared one.
function sharedGitDir(ctx) {
  const dotGit = `${ctx.root.replace(/\/$/, "")}/.git`;
  const pointer = ctx.readFile(dotGit);
  if (!pointer?.startsWith("gitdir:")) return { dir: dotGit };
  // Git writes real paths here, so they are not read as a shell's words (`resolvePath`).
  const from = (base, file) => slashes(pathApi(ctx.platform).resolve(base, file.trim()));
  const own = from(ctx.root, pointer.slice("gitdir:".length));
  const file = `${own}/commondir`;
  const shared = ctx.readFile(file);
  // A submodule can have no commondir. A linked worktree whose pointer is unreadable
  // cannot safely conclude that its private directory holds the run record.
  if (!shared?.trim()) {
    if (ctx.missing(file)) return { dir: own };
    return { problem: `Cannot locate the delivery run record. Check that ${file} is readable and names the shared Git directory.` };
  }
  return { dir: from(own, shared) };
}

// The session a run record names, or null when the record cannot be read.
function runOwner(text) {
  try {
    const { session } = JSON.parse(text);
    return nonemptyString(session);
  } catch {
    return null;
  }
}

// Whether a delivery run is active for `session`. A record that cannot be read counts as active in
// every session, and so does a run when the session is unknown: a wrong denial costs a parked
// ticket, a wrong prompt stalls a run nobody is watching.
export function deliveryRun(ctx, session) {
  const shared = sharedGitDir(ctx);
  if (shared.problem) return { active: true, problem: shared.problem };
  const record = `${shared.dir}/${RUN_RECORD}`;
  const text = ctx.readFile(record);
  if (text === null && ctx.missing(record)) return { active: false, problem: null };
  const owner = runOwner(text);
  if (owner !== null) return { active: session === null || session === owner, problem: null };
  const problem = `The delivery run record ${record} cannot be read, so every session counts as in a run. If the user confirms that no run is going, clear it with \`node .agents/skills/deliver/deliver.mjs end --force\`, or delete that file.`;
  return { active: true, problem };
}

// During a delivery run nobody is there to answer, so what would have been asked is denied.
function denyDuringRun(result, session, ctx) {
  if (result?.decision !== "ask") return result;
  const { active, problem } = deliveryRun(ctx, session);
  if (!active) return result;
  const why = problem ?? "A delivery run is active in this session, so nobody is there to answer.";
  const reason = `[guard delivery-run] Denied, not asked. ${why} The guard would have asked:\n${result.reason}\nIf the ticket cannot go on without this, park the ticket.`;
  return { ...result, decision: "deny", reason };
}

// The helper's command that only proves the guard is on: it does nothing, and running at all means
// no guard stopped it.
function provesGuard({ program, words }) {
  // Match the documented command, never a script name passed to another program.
  const script = words[1] === "--" ? 2 : 1;
  if (program !== "node" || words[script + 1] !== "prove-guard") return false;
  return slashes(words[script]).split("/").at(-1) === "deliver.mjs";
}

function gitState(ctx) {
  const cache = new Map();
  const run = (dir, args) => {
    const key = `${dir}\0${args.join(" ")}`;
    if (!cache.has(key)) cache.set(key, dir === null ? null : ctx.git(dir, args));
    return cache.get(key);
  };
  // Parsed once each, however many commands ask.
  const parsed = new Map();
  const once = (key, parse) => {
    if (!parsed.has(key)) parsed.set(key, parse());
    return parsed.get(key);
  };
  const currentBranch = (dir) => run(dir, ["rev-parse", "--abbrev-ref", "HEAD"])?.trim() || null;
  // The addresses of the project the guard sits in: `origin`'s, or every remote's without one.
  const project = () => {
    const out = run(ctx.root, ["remote", "-v"]);
    if (out === null) return null;
    const remotes = parseRemotes(out);
    const own = remotes.has("origin") ? [remotes.get("origin")] : [...remotes.values()];
    return own.flatMap(({ fetch, push }) => [...fetch, ...push]).map(repositoryAddress);
  };
  // Where git sends a push that names no remote, or null when it cannot be read.
  const defaultRemote = (dir, remotes) => {
    // Every repository sets the last key, so no answer means git failed, never "none configured".
    const out = run(dir, ["config", "--get-regexp", "^(branch\\..*\\.(pushremote|remote)|remote\\.pushdefault|core\\.repositoryformatversion)$"]);
    const branch = currentBranch(dir);
    if (out === null || branch === null) return null;
    const config = new Map(out.split("\n").map((line) => [line.slice(0, line.indexOf(" ")), line.slice(line.indexOf(" ") + 1).trim()]));
    return (
      config.get(`branch.${branch}.pushremote`) ??
      config.get("remote.pushdefault") ??
      config.get(`branch.${branch}.remote`) ??
      (remotes.size === 1 ? [...remotes.keys()][0] : "origin")
    );
  };
  return (dir) => ({
    dir,
    // Whether a push to `remote` (a name, an address, or null for the default) reaches the project
    // the guard sits in: "project", "other", or null when that cannot be read.
    destination: (remote) => {
      const out = run(dir, ["remote", "-v"]);
      const own = once("project", project);
      if (out === null || own === null) return null;
      const remotes = parseRemotes(out);
      const name = remote ?? defaultRemote(dir, remotes);
      if (name === null) return null;
      const targets = (remotes.get(name)?.push ?? [name]).map(repositoryAddress);
      const same = targets.flatMap((target) => own.map((address) => sameRepository(target, address)));
      if (same.includes(true)) return "project";
      return same.length === 0 || same.includes(null) ? null : "other";
    },
    status: () => {
      const out = run(dir, ["status", "--porcelain", "--untracked-files=normal"]);
      if (out === null) return null;
      const lines = out.split("\n").filter(Boolean);
      const untracked = lines.filter((line) => line.startsWith("??")).length;
      return { tracked: lines.length - untracked, untracked };
    },
    branch: () => currentBranch(dir),
    // Every local branch's tip, and every commit no remote has with its parents: two calls, however
    // many branches a command names.
    branches: () => once(`branches ${dir}`, () => {
      const heads = run(dir, ["for-each-ref", "--format=%(objectname) %(refname)", "refs/heads/"]);
      const commits = run(dir, ["rev-list", "--parents", "--branches", "--not", "--remotes"]);
      if (heads === null || commits === null) return null;
      const rows = (out) => out.split("\n").filter(Boolean).map((line) => line.trim().split(" "));
      return {
        tips: new Map(rows(heads).map(([tip, ref]) => [ref.slice("refs/heads/".length), tip])),
        unpushed: new Map(rows(commits).map(([commit, ...parents]) => [commit, parents])),
      };
    }),
    isPath: (word) => {
      const abs = dir === null ? null : resolvePath(dir, word, { platform: ctx.platform, home: ctx.home });
      return abs === null ? true : ctx.exists(abs);
    },
  });
}

// Git reading another repository than the directory says, or other settings than its own, by a
// variable or a global option. Matched anywhere in the command's text, so it errs toward asking.
const ELSEWHERE = /\bGIT_(?:DIR|COMMON_DIR|WORK_TREE|NAMESPACE|OBJECT_DIRECTORY|CONFIG)|--git-dir|--namespace/;
// Settings that decide where a push goes.
const REMOTE_CONFIG = /^(--config-env=)?(url|remote|branch)\./i;
const REMOTE_CHANGES = new Set(["add", "rename", "remove", "rm", "set-url"]);
// The git subcommands that move the checked-out branch, to commits the guard, which runs first,
// cannot see yet, and those that leave it. Git refuses to delete a branch that is checked out, so
// only the two in that order put a branch's new commits at risk.
const MOVING = new Set(["commit", "merge", "pull", "cherry-pick", "revert", "am", "rebase", "reset"]);
const LEAVING = new Set(["switch", "checkout", "worktree"]);

// True when a git command moves a branch that need not be checked out: `git branch -f`, `-M`...
function repointsBranch(sub, rest) {
  const short = (letters) => rest.some((arg) => [...shortFlags(arg)].some((letter) => letters.includes(letter)));
  const long = (...names) => rest.some((arg) => names.includes(arg.split("=")[0]));
  if (sub === "update-ref") return true;
  if (sub === "branch") return !short("dD") && !long("--delete") && (short("fmMcC") || long("--force", "--move", "--copy"));
  if (sub === "checkout") return short("B");
  return sub === "switch" && (short("C") || long("--force-create"));
}

function classifyShell({ tool, input, session, mode }, cwd, ctx, settings) {
  const text = input.command;
  const shell = SHELL_TOOLS.get(tool);
  let commands;
  try {
    commands = splitCommands(text, shell, { home: ctx.home });
  } catch (error) {
    if (!(error instanceof ParseError)) throw error;
    return unparsedFindings(text, error.message, settings);
  }
  const dirs = resolveDirs(commands, cwd, { platform: ctx.platform, home: ctx.home, wrappers: settings.wrappers });
  const state = gitState(ctx);
  const findings = [];
  const elsewhere = ELSEWHERE.test(text);
  let moving = false; // a checked-out branch was moved earlier in the command
  let committed = false; // and then left, or another branch was moved
  let redirected = false; // a remote was changed earlier in the command
  commands.forEach((command, i) => {
    const args = command.words.slice(1);
    // A wrapper's command meets the shared git rules as git's; repository rules below still
    // match it as written.
    const start = gitStart(command.words, settings.wrappers);
    if (start > 0) {
      const gitArgs = command.words.slice(start);
      const unread = new Set(command.words.filter((_, k) => command.dynamic[k]));
      const { sub, options, rest } = gitSubcommand(gitArgs);
      const git = state(dirs[i]);
      const unreadable = elsewhere || redirected || options.some((word) => REMOTE_CONFIG.test(word));
      const destination = (remote) => (unreadable ? null : git.destination(remote));
      const inputNames = new Set(command.inputNames);
      findings.push(...classifyGit(gitArgs, { ...git, destination, unread, elsewhere, committed, appendsInput: command.appendsInput, inputNames }));
      if (repointsBranch(sub, rest) || (moving && LEAVING.has(sub))) committed = true;
      if (MOVING.has(sub) && !rest.includes("--ff-only")) moving = true;
      if (sub === "remote" && REMOTE_CHANGES.has(rest.find((word) => !word.startsWith("-")))) redirected = true;
      if (sub === "config" && rest.some((word) => REMOTE_CONFIG.test(word))) redirected = true;
    }
    if (command.program === "gh") findings.push(...classifyGh(args));
    if (provesGuard(command)) {
      const options = `--session ${session ?? "unknown"} --permission-mode ${mode ?? "unknown"} --guarded "${ctx.root}"`;
      findings.push(finding("deny", "D7", `The guard is on, and this denial is the proof. session id: ${session ?? "unknown"}. A delivery run's plan, start and resume take: ${options}`));
    }
    if (command.words.length > 0) {
      const line = [command.program, ...args].join(" ");
      for (const rule of settings.deny) {
        if (rule.regex.test(line)) findings.push(finding("deny", "R", `${rule.reason} (${SETTINGS_FILE})`));
      }
      for (const rule of settings.ask) {
        if (rule.regex.test(line)) findings.push(finding("ask", "R", `${rule.reason} (${SETTINGS_FILE})`));
      }
      findings.push(...windowsWarnings(command, { platform: ctx.platform, tool }));
    }
    if (settings.protected.length) {
      for (const word of writtenPaths(command, settings.wrappers)) {
        const abs = resolvePath(dirs[i], globBase(word.text), { platform: ctx.platform, home: ctx.home, dynamic: word.dynamic });
        const verb = word.removes ? "removes or moves" : "writes";
        findings.push(...protectedFindings(abs, verb, settings, ctx, { removes: word.removes }));
      }
    }
  });
  return findings;
}

const STATEMENT_PREFIXES = new Set(["sudo", "env", "command", "exec", "nohup", "time"]);
const RISKY_GIT = /^(push|checkout|restore|reset|clean|branch|switch|rm)(\W|$)/;

// True when a statement (words joined by single spaces) starts with a risky git or gh subcommand,
// past the prefixes that only run it. Walked word by word, never by one regex over the statement,
// so an adversarial run of options costs linear time (CodeQL js/redos).
function startsRisky(statement, wrappers = [], depth = 0) {
  const words = statement.split(" ");
  let i = 0;
  while (i < words.length && (ASSIGNMENT.test(words[i]) || STATEMENT_PREFIXES.has(words[i]))) i += 1;
  const program = programName(words[i] ?? "");
  if (depth < 8 && (program === "xargs" || program === "find")) {
    for (const child of launchedCommands(program, words.slice(i).map((text) => ({ text })))) {
      if (startsRisky(child.words.map((word) => word.text).join(" "), wrappers, depth + 1)) return true;
    }
  }
  const wrapped = wrapperLength(words, i, wrappers);
  i += wrapped || 1;
  if (program === "git" || wrapped) {
    while (i < words.length && words[i].startsWith("-")) i += words[i] === "-C" || words[i] === "-c" ? 2 : 1;
    return RISKY_GIT.test(words[i] ?? "");
  }
  if (program === "gh") {
    if (words[i] === "-R") i += 2;
    return words[i] === "pr" && /^merge(\W|$)/.test(words[i + 1] ?? "");
  }
  return false;
}

// Text it cannot parse is never denied, only asked about. It is cut into rough statements, and
// one asks when it starts with a risky git or gh subcommand or matches a repository rule, so a
// word like `push` in a commit message is not mistaken for a command.
function unparsedFindings(text, why, settings) {
  const statements = text
    .split(/\r?\n|;|&&|\|\||\||&|\$\(|`|\(|\)|\{|\}/)
    .map((statement) => statement.trim().replace(/\s+/g, " "))
    .filter(Boolean);
  const findings = [];
  const risky = statements.find((statement) => startsRisky(statement, settings.wrappers));
  if (risky) {
    findings.push(finding("ask", "A5", `Could not parse this command (${why}), and it runs \`${risky.slice(0, 80)}\`.`));
  }
  for (const rule of [...settings.deny, ...settings.ask]) {
    if (statements.some((statement) => rule.regex.test(statement))) {
      findings.push(finding("ask", "A5", `Could not parse this command (${why}), and it matches a ${SETTINGS_FILE} rule: ${rule.reason}`));
    }
  }
  return findings;
}

// The decision for one hook payload. `ctx` carries every side effect: platform, home, the project
// root, `exists`, `missing` (certainly not there, where `exists` is also false for a file it may not
// see), `readFile` (text or null) and `git(dir, args)` (stdout or null).
export function evaluate(payload, ctx, { post = false, codex = false } = {}) {
  // Codex labels PowerShell calls Bash. Claude Code can actually run Bash on Windows.
  const call = codex && ctx.platform === "win32" && payload.tool === "Bash"
    ? { ...payload, tool: "PowerShell" }
    : payload;
  return denyDuringRun(judge(call, ctx, post), payload.session ?? null, ctx);
}

function judge(payload, ctx, post) {
  const { tool, input } = payload;
  const cwd = payload.cwd ?? ctx.cwd ?? null;
  if (post) {
    const target = input.file_path ?? input.notebook_path;
    const file = typeof target === "string" ? resolvePath(cwd, target, { platform: ctx.platform, home: ctx.home }) : null;
    const text = file === null ? null : ctx.readFile(file);
    const at = text === null ? -1 : text.indexOf("\u0000");
    if (at < 0) return null;
    return decide([
      finding("warn", "W7", `\`${target}\` now holds a NUL byte (character ${at}), usually a mangled escape. Find it with \`grep -cP '\\x00' <file>\` and fix it before going on.`),
    ]);
  }
  const shell = SHELL_TOOLS.has(tool);
  const patch = tool === "apply_patch";
  if (shell || patch) {
    if (typeof input.command !== "string") return null;
  } else if (!EDIT_TOOLS.has(tool)) return null;

  const { settings, warnings } = loadSettings(ctx);
  const options = { cwd, ctx, settings };
  let findings;
  if (shell) findings = classifyShell(payload, cwd, ctx, settings);
  else if (patch) findings = classifyPatch(input.command, options);
  else findings = classifyEdit(tool, input, options);
  return decide([...warnings, ...findings]);
}

// --- Main ----------------------------------------------------------------------------------------

// Its folder is listed because Windows calls a file missing under something that is no folder. With
// no listing, the file is missing only when the folder is.
function isMissing(file) {
  const folder = path.dirname(file);
  try {
    return !readdirSync(folder).includes(path.basename(file));
  } catch {
    try {
      lstatSync(folder);
      return false;
    } catch (error) {
      return error.code === "ENOENT";
    }
  }
}

// The working directory, or null when it cannot be read, as once it is deleted.
function workingDirectory() {
  try {
    return slashes(process.cwd());
  } catch {
    return null;
  }
}

export function defaultContext({ gitBudget = GIT_BUDGET_MS } = {}) {
  let home;
  return {
    platform: process.platform,
    // Run detection needs no home directory, even when a failed lookup broke the hook.
    get home() {
      return (home ??= os.homedir());
    },
    root: slashes(defaultRoot),
    cwd: workingDirectory(),
    exists: (file) => existsSync(file),
    missing: isMissing,
    readFile: (file) => {
      try {
        return readFileSync(file, "utf8");
      } catch {
        return null;
      }
    },
    git: (dir, args) => {
      // `performance.now()` counts from the process's start.
      const left = Math.floor(gitBudget - performance.now());
      if (left <= 0) return null;
      try {
        return execFileSync("git", args, {
          cwd: dir,
          encoding: "utf8",
          timeout: Math.min(GIT_TIMEOUT_MS, left),
          maxBuffer: GIT_MAX_OUTPUT,
          stdio: ["ignore", "pipe", "ignore"],
          windowsHide: true,
          env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
        });
      } catch {
        return null;
      }
    },
  };
}

function readStdin() {
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

function check() {
  const file = path.join(defaultRoot, SETTINGS_FILE);
  if (!existsSync(file)) {
    console.log(`No ${SETTINGS_FILE}: only the universal rules apply.`);
    return 0;
  }
  try {
    const settings = parseGuardSettings(readFileSync(file, "utf8"));
    console.log(
      `${SETTINGS_FILE}: ${settings.deny.length} deny, ${settings.ask.length} ask and ${settings.protected.length} protected-path rule(s), and ${settings.wrappers.length} Git wrapper(s).`,
    );
    return 0;
  } catch (error) {
    console.error(error.message);
    return 1;
  }
}

function main(argv) {
  if (argv.includes("--check")) return check();
  const runAt = argv.indexOf("--delivery-run");
  if (runAt >= 0) {
    console.log(JSON.stringify(deliveryRun(defaultContext(), argv[runAt + 1] || null)));
    return 0;
  }
  const post = argv.includes("--post");
  const event = post ? "PostToolUse" : "PreToolUse";
  let ctx = null;
  let session = null;
  let output;
  try {
    ctx = defaultContext();
    const payload = parsePayload(readStdin());
    session = payload.session;
    output = render(evaluate(payload, ctx, { post, codex: argv.includes("--codex") }), event);
  } catch (error) {
    const reason = `[guard] guard failed: ${error?.message ?? error}`;
    const failed = { decision: "ask", reason };
    if (post) output = render({ decision: null, context: reason }, event);
    // Without a context there is no telling whether a run is active, so it asks.
    else output = render(ctx === null ? failed : denyDuringRun(failed, session, ctx), event);
  }
  if (output) process.stdout.write(`${output}\n`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch {
    process.exitCode = 0;
  }
}
