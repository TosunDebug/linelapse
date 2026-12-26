---
name: linelapse
description: Use when the user wants to see how a repository, folder or file evolved over git history, watch it replayed, or find out who or which AI agent wrote its lines.
argument-hint: "[file or folder]"
---

# linelapse

Target: $ARGUMENTS (if empty, take it from the conversation). A file gives its line film. A folder gives the film of that folder, and no argument gives the whole repository. Needs Node 20+ and git.

## Show the history (default)

Write a single HTML file outside the repository and tell the user its full path:

```bash
node "${CLAUDE_PLUGIN_ROOT}/bin/linelapse.js" path/to/file --html "${TMPDIR:-${TEMP:-/tmp}}/file.linelapse.html" --force
```

For a folder, pass the folder instead. For the whole repository, pass no path.

Before they share it, tell the user what the file holds. For a file: every old version of the source, including deleted secrets. For a repository or folder: no source, but file paths, commit messages and author names. Clicking a file works only in server mode.

Do not start server mode (no `--html`) unless the user asks: it blocks until stopped. If they ask, run it in the background.

## Answer questions about a file

Never print the full `--json` output into the conversation: it contains every version of the file. Pipe it through a filter:

```bash
node "${CLAUDE_PLUGIN_ROOT}/bin/linelapse.js" path/to/file --json | node -e '
const d = JSON.parse(require("fs").readFileSync(0, "utf8"));
const now = d.frames.at(-1), agent = {}, author = {};
for (const id of now) {
  const { born, src } = d.lines[id], c = src == null ? d.commits[born] : d.sources[src], older = d.truncated && born === 0 && src == null && "older than the range";
  const a = older || c.origin.name || "no agent trace", w = older || c.author;
  agent[a] = (agent[a] || 0) + 1;
  author[w] = (author[w] || 0) + 1;
}
console.log({ commits: d.commits.length, truncated: d.truncated, lines: now.length, agent, author });
for (const c of d.commits.slice(-10)) console.log(c.short, c.date.slice(0, 10), c.author, c.origin.name || "-", "+" + c.added, "-" + c.removed, c.subject);
'
```

Change the filter to fit the question. `frames[i]` lists line ids at commit `i`; `lines[id]` has `text`, `born`, `died` (commit indexes), `from` (the line it was edited from) and `src` (index into `sources` when a merge brought the line in from another commit).

## Answer questions about a repository or folder

`--json` without a path (or with a folder) has no source text, but it can be large. Filter it:

```bash
node "${CLAUDE_PLUGIN_ROOT}/bin/linelapse.js" --json | node -e '
const d = JSON.parse(require("fs").readFileSync(0, "utf8"));
const added = {};
d.commits.forEach((c, i) => {
  for (const [, n, , , from] of d.changes[i]) {
    let rest = n;
    for (const [s, m] of from || []) { const k = d.sources[s].origin.name || "no agent trace"; added[k] = (added[k] || 0) + m; rest -= m; }
    const k = c.origin.name || "no agent trace";
    added[k] = (added[k] || 0) + rest;
  }
});
console.log({ repo: d.repo, dir: d.dir, commits: d.commits.length, files: d.files.length, truncated: d.truncated, linesAdded: added });
'
```

Fields: `files[i].path`; `start` is `[file, lines]` pairs present before the first commit; `commits[i]` has `short`, `date`, `author`, `subject`, `origin`, `added`, `removed`; `changes[i]` is a list of `[file, added, removed, linesAfter, sources]` (`linesAfter` is null when the file was deleted; `sources`, only on merges, is `[index into d.sources, lines]` pairs); `skipped` counts binary files, symlinks and submodules left out. `added` counts lines added, not lines that survive.

Report limits with the answer:

- "no agent trace" does not mean a person wrote it. Attribution is per commit, from explicit signatures only.
- If `truncated` is true, older commits were left out and lines born at commit 0 have an unknown author (unless `src` is set). Raise `--max` if needed.
- A moved line counts for the commit that moved it.
