# linelapse

[![CI](https://github.com/TosunDebug/linelapse/actions/workflows/ci.yml/badge.svg)](https://github.com/TosunDebug/linelapse/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/TosunDebug/linelapse/blob/main/LICENSE)

Replay the git history of a whole repository in your browser as a film, then open any file and replay it line by line. You see which lines came from commits signed by an AI agent.

English | [Türkçe](https://github.com/TosunDebug/linelapse/blob/main/README.tr.md)

![linelapse replaying the history of a repository: blocks are files, orange lines came from agent-signed commits](https://raw.githubusercontent.com/TosunDebug/linelapse/main/docs/demo.webp)

Live demo: [a whole repository](https://tosundebug.github.io/linelapse/) or [one file](https://tosundebug.github.io/linelapse/file.html)

Run the [npm package](https://www.npmjs.com/package/linelapse) inside a repository.

```sh
npx linelapse                # the whole repository
npx linelapse path/to/file   # one file
npx linelapse path/to/folder # one folder
```

Requires Node 20 or newer and `git` on your PATH. From outside a repository, pass `--repo <dir>`.

You can also run `npx github:TosunDebug/linelapse` to get linelapse from GitHub.

> **Repositories you do not trust, on Windows:** do not run `npx` inside them. npm starts commands through `cmd.exe`, which looks in the current folder first, so a `node.cmd` or `linelapse.cmd` planted in the repository would run before linelapse does. Run it from another folder: `npx linelapse --repo <dir>`.

## What you see

### The map

Without an argument, or with a folder, you get the whole repository or that folder.

- Each block is a file, grouped by folder. A bigger block has more lines, but the area is not exactly proportional.
- The colors in a block are the shares of the lines **added** to that file so far. They are not the shares of the lines that are still there. Color by **Agent or not** or **Author**.
- While the film plays, the files a commit changes light up in full color. When it stops, every file does.
- The current commit is shown below the map: subject, author, date, lines added and removed, and the short hash.
- The strip at the bottom is the timeline. It has one band per top-level folder or file (the 14 biggest, the rest together). Drag it to move through history.
- Point at a block to see its path, line count and who added to it.
- Click a file to replay it line by line. **All files** takes you back to the map. On a touch screen, the first tap shows the file details and the second tap opens it.

### The file

With a file, or after you click one on the map:

- The file, animated commit by commit, following renames.
- The current commit, with the hash as a link when `origin` is on GitHub, GitLab or Bitbucket.
- At the bottom, a timeline where every column is a commit and every thread is a line.
- Lines colored by **Agent or not**, **Author** or **Age**.

Click a line to see its whole life: who wrote it, each edit, and who removed it. Its thread is also drawn on the timeline. Click it again or press Esc to close.

Add `#<commit hash>` (at least 4 characters) to the page address to open at that commit.

### Save video

**Save video** on the map records the film in your browser, at 1280x720. It records in real time, about 24 seconds of film plus a short pause at the end. Very short histories take less. Keep the tab visible: recording pauses while it is hidden. Pausing, moving through history, changing the color or theme, or leaving the page cancels it. The file is WebM, or MP4 if the browser cannot record WebM. The button is hidden if the browser cannot record, or if there is only one commit. The video is not uploaded anywhere.

### Keyboard

| Key | Action |
| --- | --- |
| Space | Play or pause (not while a button, link or color option has focus) |
| Left / Right | Previous / next commit |
| Home / End | First / last commit |
| Up / Down | Map focused: move between files, the biggest first |
| Enter | Map focused: open the picked file |
| Enter | Code focused: open the history of a line |
| Up / Down | With a line open: move to the line above or below |
| Esc | Close the line history, or the file details on the map |

## Options

| Option | Effect |
| --- | --- |
| `--repo <dir>` | Repository to read; the file or folder path is relative to it |
| `--rev <rev>` | End at this revision (default: `HEAD`) |
| `--since <date>` | Only commits after this date |
| `--until YYYY-MM-DD` | Use the last first-parent commit reachable from `--rev` through 23:59:59 UTC on this day. Git uses the committer date for this cutoff. The displayed author date may differ. Example `npx linelapse src --since 2025-01-01T00:00:00Z --until 2025-01-31` |
| `--max <n>` | At most n commits, newest kept (default: 300 for a file, 2000 for a repository or folder). A file opened from the map always uses 300 |
| `--html [path]` | Write a single HTML file instead of serving (default name: `<file name>.linelapse.html`, or `<repository name>.linelapse.html` for a repository or folder) |
| `--force` | Let `--html` overwrite an existing file |
| `--json` | Print the data to stdout |
| `--port <n>` | Server port (default: random) |
| `--no-open` | Do not open the browser |
| `--redact-authors` | Replace author names with "Author N" |
| `--help`, `--version` | Print help or version |

Without `--html` or `--json`, linelapse serves the page until you press Ctrl+C.

## Sharing as one HTML file

```sh
npx linelapse src/app.js --html app-history.html
npx linelapse --html film.html
```

The second command writes the whole repository to `film.html`.

The page works offline and needs no server.

**Read this before you share a file's page.** It contains the source of **every old version** of that file in the replayed range, including lines deleted long ago. A password or token that was committed once and removed later is in there. It also contains commit messages, author names, dates, the repository name and the remote URL for GitHub, GitLab and Bitbucket.

**A repository or folder page holds no source code.** It does hold the paths of all the files in the film, including deleted ones, plus commit messages, author names, dates, line counts, the repository name and the remote URL. Clicking a file does nothing in a single HTML page: there is no server to read the file.

The `--json` output holds the same data as the page. A saved video shows file names, commit subjects and author names.

File paths are written as they are, including the paths of deleted files. A file with an email address or a secret in its name shows up, and `--redact-authors` does not change that.

For a replay without commit text, use `linelapse --redact-messages --redact-authors --html review.html`. This also omits PR numbers derived from subjects. Commit IDs, origin labels, paths, and any code in the replay remain visible.

`--redact-authors` only replaces the author names. Names written in commit messages, paths or code stay, and so does everything else. Email addresses in commit messages are replaced with `[email]`; email addresses inside code or paths are not.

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
- When older history is cut off (`--max`, `--since`, a shallow clone), nobody can be named for the lines that already existed. The page shows them in gray as "Older than this film"; the `--json` output has `truncated: true`. For a file it credits them to the first commit; for a repository it lists them in `start`.

There is no style analysis or guessing.

## Privacy

linelapse reads your local repository with `git` and makes no network requests. The server listens on `127.0.0.1` only, and the page blocks network connections with a Content Security Policy. Commit and pull request links open the forge only when you click them. (`npx` may download linelapse from npm or GitHub.)

## Use it in Claude Code

```
/plugin marketplace add TosunDebug/linelapse
/plugin install linelapse@tosundebug
```

Then ask, for example, "how did this repository grow?", "how did src/app.js evolve?" or "which lines here did an agent write?", or run `/linelapse:linelapse src/app.js`.

## Known limits

- Binary files are left out of the map, and the header says how many. A file that was binary in any commit of the range is left out. Symlinks and submodules are not shown.
- In a file's film, versions that are binary or over 2 MB are skipped. A file whose newest version is one of these cannot be opened.
- With `--since`, clicking a file that is on the map but did not change since that date plays the whole history of the file.
- A partial clone that lacks old file contents stops with an error that says to run `git fetch --refetch --no-filter`.
- Both films follow the main line (first parent). A merge shows what it changed there, and lines it brought in are credited to side-branch commits. A file's film finds the writer of each line. The map splits the lines by how much each side commit added, so the two can differ.
- A rename that git does not detect shows as one file deleted and another added. In a folder film, a file moved in from outside the folder appears as new.
- In a file's film, a moved line shows as removed and added again, and is credited to the commit that moved it.
- In a file's film, a line rewritten beyond recognition starts a new life, and very large rewrites are matched approximately.

## Thanks

The idea of replaying a file's history comes from [pomber/git-history](https://github.com/pomber/git-history). No code was taken from it.

## Paid companion

[Release Notes](https://tools.webboss.com.tr/tools/release-notes) is a separate paid product. Paste your git log, turn commits into sentences customers understand and export a web page, e-mail, CHANGELOG or GitHub release. Sales are not open yet. This repository stays free under the MIT license.

## License

[MIT](https://github.com/TosunDebug/linelapse/blob/main/LICENSE). Third-party components are listed in [THIRD_PARTY.md](https://github.com/TosunDebug/linelapse/blob/main/THIRD_PARTY.md). The demos show the history of [claude-agent-sdk-python](https://github.com/anthropics/claude-agent-sdk-python), MIT ([license text](https://github.com/TosunDebug/linelapse/blob/main/docs/DEMO_SOURCE_LICENSE)).
