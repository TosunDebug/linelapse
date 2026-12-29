import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { UserError } from './errors.js';
import { buildHistory } from './history.js';
import { buildRepo, kindOf } from './repo.js';
import { renderHtml } from './html.js';
import { startServer } from './server.js';
import { openBrowser } from './open.js';

const HELP = `Usage: linelapse [file or folder] [options]

Replay the git history of a whole repository in your browser.
With a folder: only that folder. With a file: the file, line by line.

  --repo <dir>       repository (the file path is relative to it)
  --rev <rev>        end at this revision (default: HEAD)
  --since <date>     only commits after this date
  --until YYYY-MM-DD end at the last first-parent commit through this UTC day (committer date)
  --max <n>          at most n commits, newest kept (default: 300; repository: 2000)
  --html [path]      write a single HTML file instead of serving
  --force            let --html overwrite an existing file
  --json             print the data to stdout
  --port <n>         server port (default: random)
  --no-open          do not open the browser
  --redact-authors   replace names with "Author N"
  --redact-messages  omit commit subjects, bodies and PR numbers
  --help, --version
`;

const OPTIONS = {
  repo: { type: 'string' }, rev: { type: 'string' }, since: { type: 'string' }, until: { type: 'string' }, max: { type: 'string' },
  html: { type: 'string' }, force: { type: 'boolean' }, json: { type: 'boolean' }, port: { type: 'string' },
  'no-open': { type: 'boolean' }, 'redact-authors': { type: 'boolean' }, 'redact-messages': { type: 'boolean' }, help: { type: 'boolean' }, version: { type: 'boolean' },
};

function integer(name, value, min, max) {
  const n = Number(value);
  if (!/^\d+$/.test(value) || n < min || n > max) throw new UserError(`--${name} must be a whole number from ${min} to ${max}`, 2);
  return n;
}

function parse(argv) {
  // --html takes an optional value, which parseArgs cannot express: rewrite it to --html=value first.
  const args = [];
  let borrowed = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--') {
      args.push(...argv.slice(i));
      break;
    }
    if (argv[i] !== '--html') args.push(argv[i]);
    else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('-')) args.push(`--html=${(borrowed = argv[++i])}`);
    else args.push('--html=');
  }
  let values, positionals;
  try {
    ({ values, positionals } = parseArgs({ args, options: OPTIONS, allowPositionals: true }));
  } catch (error) {
    throw new UserError(error.message.split(/\. |\n/)[0], 2);
  }
  // `linelapse --html app.js`: the word after --html was the input file, unless it names a page to write.
  if (!positionals.length && borrowed !== null && values.html === borrowed && !/\.html?$/i.test(borrowed)) {
    positionals = [borrowed];
    values.html = '';
  }
  return { values, positionals };
}

const real = (path) => {
  try {
    return realpathSync.native(path);
  } catch {
    return resolve(path);
  }
};

function writeHtml(target, html, force, source, hint = '') {
  if (real(target) === real(source)) throw new UserError(`Refusing to overwrite the source file: ${target}`);
  try {
    writeFileSync(target, html, { flag: force ? 'w' : 'wx' });
  } catch (error) {
    if (error.code === 'EEXIST') throw new UserError(`${target} already exists (use --force to overwrite${hint})`);
    throw new UserError(`Cannot write ${target}: ${error.code}`);
  }
}

async function serve(html, port, open, filePage) {
  const { server, url } = await startServer(html, port, filePage).catch((error) => {
    throw new UserError(`Cannot listen on port ${port}: ${error.code}`);
  });
  process.stdout.write(`linelapse is playing at ${url}  (Ctrl+C to stop)\n`);
  if (open) openBrowser(url);
  await new Promise((done) => {
    const stop = () => {
      server.close(done);
      server.closeAllConnections();
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
}

async function run(argv) {
  const { values, positionals } = parse(argv);
  if (values.help) return process.stdout.write(HELP);
  if (values.version) {
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    return process.stdout.write(`${version}\n`);
  }
  if (positionals.length > 1) throw new UserError('Expected at most one file or folder (see --help)', 2);
  if (values.json && values.html !== undefined) throw new UserError('Use either --json or --html', 2);
  const port = values.port === undefined ? 0 : integer('port', values.port, 0, 65535);
  const slow = process.stderr.isTTY ? setTimeout(() => process.stderr.write('Reading history...\n'), 1000) : undefined;
  const [input] = positionals;
  const { folder, at } = input === undefined ? { folder: true } : await kindOf({ repo: values.repo, path: input, rev: values.rev, until: values.until });
  const options = {
    repo: values.repo,
    rev: values.rev,
    since: values.since,
    until: values.until,
    max: values.max === undefined ? undefined : integer('max', values.max, 1, 100000),
    redactAuthors: values['redact-authors'],
    redactMessages: values['redact-messages'],
    warn: (message) => process.stderr.write(`linelapse: ${message}\n`),
  };
  const { data, fileFilm } = await (folder ? buildRepo({ ...options, dir: input }) : buildHistory({ ...options, file: input, at }).then((data) => ({ data })))
    .finally(() => clearTimeout(slow));
  if (values.json) return process.stdout.write(`${JSON.stringify(data)}\n`);
  if (values.html === undefined) {
    const filePage = fileFilm && (async (index) => {
      const film = await fileFilm(index);
      return film && renderHtml({ ...film, map: true });
    });
    // `live`: the page can open the line film of a file. A single HTML file has no server behind it.
    return serve(renderHtml(folder ? { ...data, live: true } : data), port, !values['no-open'], filePage);
  }
  const html = renderHtml(data);
  const target = values.html || `${basename(data.file ?? data.repo)}.linelapse.html`;
  // `--html index.html` alone names the page to write; the file may have been meant as the input.
  const hint = input === undefined && values.html ? `; for the film of that file: linelapse ${values.html} --html` : '';
  writeHtml(target, html, values.force, resolve(values.repo ?? '.', input ?? '.'), hint);
  process.stdout.write(`Wrote ${target} (${data.commits.length} commits)\n`);
}

export async function main(argv) {
  // A closed pipe (`--json | head`) is not an error.
  process.stdout.on('error', (e) => { if (e.code !== 'EPIPE') throw e; });
  try {
    await run(argv);
    return 0;
  } catch (error) {
    process.stderr.write(`linelapse: ${String(error.message).split('\n')[0]}\n`);
    return error.exitCode ?? 1;
  }
}
