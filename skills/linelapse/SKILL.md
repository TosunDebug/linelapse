---
name: linelapse
description: Use when the user wants to see how one file evolved over git history, watch it replayed, or find out which of its lines were written by whom or by an AI agent.
argument-hint: "<file>"
---

# linelapse

File: $ARGUMENTS (if empty, take it from the conversation; if unclear, ask). Needs Node 20+ and git.

## Show the history (default)

Write a single HTML file outside the repository and tell the user its full path:

```bash
node "${CLAUDE_PLUGIN_ROOT}/bin/linelapse.js" path/to/file --html "${TMPDIR:-${TEMP:-/tmp}}/file.linelapse.html" --force
```

Tell the user the file holds every old version of the source, including deleted secrets, before they share it.

Do not start server mode (no `--html`) unless the user asks: it blocks until stopped. If they ask, run it in the background.

## Answer questions about it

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

Report limits with the answer:

- "no agent trace" does not mean a person wrote it. Attribution is per commit, from explicit signatures only.
- If `truncated` is true, older commits were left out and lines born at commit 0 have an unknown author (unless `src` is set). Raise `--max` if needed.
- A moved line counts for the commit that moved it.
