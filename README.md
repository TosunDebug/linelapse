# linelapse

[![CI](https://github.com/TosunDebug/linelapse/actions/workflows/ci.yml/badge.svg)](https://github.com/TosunDebug/linelapse/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Replay the git history of one file in your browser and see which lines came from commits signed by an AI agent.

English | [Türkçe](README.tr.md)

![linelapse replaying the history of a Python file](docs/demo.gif)

```sh
npx github:TosunDebug/linelapse path/to/file
```

Requires Node 20 or newer and `git` on your PATH. Run it inside the repository, or pass `--repo <dir>`.

> **Repositories you do not trust, on Windows:** do not run `npx` inside them. npm starts commands through `cmd.exe`, which looks in the current folder first, so a `node.cmd` or `linelapse.cmd` planted in the repository would run before linelapse does. Run it from another folder: `npx github:TosunDebug/linelapse path/to/file --repo <dir>`.

[Live demo](https://tosundebug.github.io/linelapse/)

## What you see

- The file, animated commit by commit, following renames.
- The current commit: subject, author, date, lines added and removed, and the short hash (a link when `origin` is on GitHub, GitLab or Bitbucket).
- At the bottom, a timeline where every column is a commit and every thread is a line. Drag it to move through history.
- Lines colored by **Agent or not**, **Author** or **Age**.

Click a line to see its whole life: who wrote it, each edit, and who removed it. Its thread is also drawn on the timeline. Click it again or press Esc to close.

Add `#<commit hash>` (at least 4 characters) to the page address to open at that commit.

### Keyboard

| Key | Action |
| --- | --- |
| Space | Play or pause (not while a button, link or color option has focus) |
| Left / Right | Previous / next commit |
| Home / End | First / last commit |
| Enter | With the code focused: open the history of a line |
| Up / Down | With a line open: move to the line above or below |
| Esc | Close the line history |

## Options

| Option | Effect |
| --- | --- |
| `--repo <dir>` | Repository to read; the file path is relative to it |
| `--rev <rev>` | End at this revision (default: `HEAD`) |
| `--since <date>` | Only commits after this date |
| `--max <n>` | At most n commits, newest kept (default: 300) |
| `--html [path]` | Write a single HTML file instead of serving (default name: `<file name>.linelapse.html`) |
| `--force` | Let `--html` overwrite an existing file |
| `--json` | Print the data to stdout |
| `--port <n>` | Server port (default: random) |
| `--no-open` | Do not open the browser |
| `--redact-authors` | Replace author names with "Author N" |
| `--help`, `--version` | Print help or version |

Without `--html` or `--json`, linelapse serves the page until you press Ctrl+C.

## Sharing as one HTML file

```sh
npx github:TosunDebug/linelapse src/app.js --html app-history.html
```

The page works offline and needs no server.

**Read this before you share it.** The file contains the source of **every old version** of that file in the replayed range, including lines deleted long ago. A password or token that was committed once and removed later is in there. It also contains commit messages, author names, dates, the repository name and the remote URL for GitHub, GitLab and Bitbucket. The `--json` output holds the same data.

`--redact-authors` only replaces the author names. Names written in commit messages or in the code stay, and so does everything else. Email addresses in commit messages are replaced with `[email]`; email addresses inside the code are not.

## How "Agent or not" decides

A commit is attributed to an agent only if it carries an explicit trace:

- a `Co-authored-by` trailer with the agent's own address,
- an agent's own address or bot account as the commit author,
- aider's `(aider)` author suffix,
- or a footer line such as `Generated with [Claude Code]` or `Amp-Thread-ID`.

Recognized: Claude, Codex, Copilot, Cursor, Gemini, Jules, Devin, Aider, Amp, opencode.

The limits:

- "No agent trace" does **not** mean a person wrote the code. Many tools leave no trace, and traces can be turned off or removed.
- Attribution is per commit. Every line that an agent-signed commit adds or changes counts as the agent's, including lines a person typed.
- When older history is cut off (`--max`, `--since`, a shallow clone), nobody can be named for the lines that already existed. The page shows them in gray as "Older than this film"; the `--json` output has `truncated: true` and credits them to the first commit.

There is no style analysis or guessing.

## Privacy

linelapse reads your local repository with `git` and makes no network requests. The server listens on `127.0.0.1` only, and the page blocks network connections with a Content Security Policy. Commit and pull request links open the forge only when you click them. (`npx` itself downloads linelapse from GitHub.)

## Use it in Claude Code

```
/plugin marketplace add TosunDebug/linelapse
/plugin install linelapse@tosundebug
```

Then ask, for example, "how did src/app.js evolve?" or "which lines here did an agent write?", or run `/linelapse:linelapse src/app.js`.

## Known limits

- One file at a time.
- A moved line shows as removed and added again, and is credited to the commit that moved it.
- A line rewritten beyond recognition starts a new life.
- Binary files and versions over 2 MB are not shown.
- The film follows the main line (first parent). A merge shows what it changed there, and lines it brought in are credited to the side-branch commit that wrote them.
- Very large rewrites are matched approximately.

## Thanks

The idea of replaying a file's history comes from [pomber/git-history](https://github.com/pomber/git-history). No code was taken from it.

## License

[MIT](LICENSE). Third-party components are listed in [THIRD_PARTY.md](THIRD_PARTY.md). The demo shows the history of a file from [claude-agent-sdk-python](https://github.com/anthropics/claude-agent-sdk-python), MIT ([license text](docs/DEMO_SOURCE_LICENSE)).
