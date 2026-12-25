// Only explicit traces count: a bot's own e-mail or login, or a footer the tool writes.
// A person who happens to be called Claude or Devin matches nothing here.
const botMail = (login) => new RegExp(`^(\\d+\\+)?${login}(\\[bot\\])?@users\\.noreply\\.github\\.com$`, 'i');

const AGENTS = [
  { name: 'Claude', emails: [/^noreply@anthropic\.com$/i, botMail('claude(?=\\[)')], logins: ['claude[bot]'] },
  { name: 'Codex', emails: [/^noreply@openai\.com$/i, botMail('chatgpt-codex-connector')], logins: ['chatgpt-codex-connector[bot]'], nameNeeded: /codex/i },
  { name: 'Copilot', emails: [botMail('copilot'), botMail('copilot-swe-agent'), /^copilot@github\.com$/i], logins: ['copilot-swe-agent[bot]'] },
  { name: 'Cursor', emails: [/^cursoragent@cursor\.com$/i, botMail('cursor(?=\\[)')], logins: ['cursor[bot]'] },
  { name: 'Gemini', emails: [botMail('gemini-code-assist')], logins: ['gemini-code-assist[bot]'] },
  { name: 'Jules', emails: [botMail('google-labs-jules')], logins: ['google-labs-jules[bot]'] },
  { name: 'Devin', emails: [botMail('devin-ai-integration')], logins: ['devin-ai-integration[bot]'] },
  { name: 'Aider', emails: [/^(noreply|aider)@aider\.chat$/i], logins: [] },
  { name: 'Amp', emails: [/^amp@ampcode\.com$/i], logins: [] },
  { name: 'opencode', emails: [botMail('opencode-agent')], logins: ['opencode-agent[bot]'] },
];

// A footer is a whole line, "Generated with/by X" or "[X](url)", optionally with 🤖 and _ or *.
// The same words inside a sentence are prose.
const footer = (tool) =>
  `^[ \\t]*(?:[_*]|🤖[ \\t]*)*Generated (?:with|by) (?:\\[(?:${tool})\\]\\(https?://[^)\\s]*\\)|(?:${tool}))\\.?[_*]*[ \\t\\r]*$`;

const TOOLS = [
  ['Claude', 'Claude Code'], ['Codex', '(?:OpenAI )?Codex(?: CLI)?'], ['Copilot', '(?:GitHub )?Copilot'],
  ['Cursor', 'Cursor'], ['Gemini', 'Gemini(?: CLI| Code Assist)?'], ['Devin', 'Devin(?: AI)?'],
  ['Aider', '[Aa]ider'], ['Amp', 'Amp'], ['opencode', '[Oo]pen[Cc]ode'],
];

const FOOTERS = [
  ...TOOLS.map(([name, tool]) => ({ name, pattern: new RegExp(footer(tool), 'mu') })),
  { name: 'Amp', pattern: /^Amp-Thread-ID:\s*https:\/\/ampcode\.com\//m },
];

/** Every footer line, for removal from the message body. */
export const FOOTER_LINES = new RegExp(`${footer(TOOLS.map(([, tool]) => tool).join('|'))}\\n?`, 'gmu');

function identify(name, email) {
  const agent = AGENTS.find((a) =>
    a.logins.includes(name.toLowerCase()) ||
    (a.emails.some((e) => e.test(email)) && (!a.nameNeeded || a.nameNeeded.test(name))));
  return agent?.name ?? null;
}

const found = (name, evidence) => ({ kind: 'agent', name, evidence });

export function detectOrigin({ authorName, authorEmail, message }) {
  for (const [, name, email] of message.matchAll(/^co-authored-by:[ \t]*(.*?)[ \t]*<([^<>\n]*)>[ \t]*$/gim)) {
    const agent = identify(name, email);
    if (agent) return found(agent, 'Co-authored-by trailer');
  }
  // aider's default attribution appends "(aider)" to the author name.
  const author = identify(authorName, authorEmail) ?? (/\(aider\)$/.test(authorName) ? 'Aider' : null);
  if (author) return found(author, 'author');
  const footer = FOOTERS.find((f) => f.pattern.test(message));
  return footer ? found(footer.name, 'commit footer') : { kind: 'none', name: null, evidence: null };
}
