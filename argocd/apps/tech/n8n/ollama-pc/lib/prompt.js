'use strict';

const fs = require('fs');
const { OllamaPcError } = require('./errors');
const { loadKnowledge, selectByTopic, formatKnowledge, PLACEHOLDER_MARKER } = require('./knowledge');

const CHAT_TEMPLATE_OVERHEAD_TOKENS = 64;
const OMISSION_NOTE_TOKENS = 48;
const ENTRY_OVERHEAD_TOKENS = 8;

function estimateTokens(text, charsPerToken) {
  return Math.ceil(String(text).length / charsPerToken);
}

function readOptional(file) {
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch (err) {
    if (err.code === 'ENOENT') return '';
    throw err;
  }
}

const CHANNELS = ['email', 'instagram'];
// Die E-Mail-Verhaltensregeln (Entwurf, Signatur, Platzhalter) gelten nicht für Instagram-DMs, dort gilt instagram_system.md.
const EMAIL_ONLY_KNOWLEDGE = ['00_hinweise_fuer_die_ki.md'];

function channelOf(input) {
  const channel = input && input.channel !== undefined && input.channel !== null && input.channel !== '' ? input.channel : 'email';
  if (!CHANNELS.includes(channel)) {
    throw new OllamaPcError('INVALID_INPUT', `channel muss einer von ${CHANNELS.join(', ')} sein, ist aber ${JSON.stringify(channel)}`);
  }
  return channel;
}

function loadTopics(config) {
  const raw = config.themenFile ? readOptional(config.themenFile) : '';
  return raw ? JSON.parse(raw)[config.mandant] : undefined;
}

function topicText({ context, history = [], mail = {} } = {}) {
  const attached = mail.attachments && mail.attachments.length ? 'Anhänge' : '';
  return [mail.subject, mail.text, attached, context, ...history.slice(-2).map((entry) => entry.text)].filter(Boolean).join('\n');
}

function loadPromptFiles(config, { profile, channel = 'email', input } = {}) {
  const warnings = [];
  const instagram = channel === 'instagram';
  const systemFile = instagram ? config.instagramSystemPromptFile : config.systemPromptFile;
  const system = readOptional(systemFile);
  if (!system) {
    throw new OllamaPcError('SYSTEM_PROMPT_MISSING', `Systemprompt-Datei fehlt oder ist leer: ${systemFile}`);
  }
  if (system.includes(PLACEHOLDER_MARKER)) {
    warnings.push(`Systemprompt enthält noch ${PLACEHOLDER_MARKER}…]-Platzhalter (z. B. Signatur)`);
  }

  let examples = instagram ? '' : readOptional(config.examplesFile);
  if (examples.includes(PLACEHOLDER_MARKER)) {
    warnings.push(`Beispiel-Antworten werden ignoriert, solange sie ${PLACEHOLDER_MARKER}…]-Platzhalter enthalten`);
    examples = '';
  }

  const allFiles = loadKnowledge(config.knowledgeDir, profile, { exclude: instagram ? EMAIL_ONLY_KNOWLEDGE : [] });
  const themen = loadTopics(config);
  // Instagram und Aufrufe ohne Eingabe grenzen nicht ein, eigene Themen kommen aber auch dort nur bei Treffer dazu.
  const ausgewaehlt = selectByTopic(allFiles, themen, input ? topicText(input) : '');
  const eigene = new Set(ausgewaehlt.filter((file) => themen?.[file.name]?.eigenesThema).map((file) => file.name));
  const knowledgeFiles =
    instagram || !input ? allFiles.filter((file) => !themen?.[file.name]?.eigenesThema || eigene.has(file.name)) : ausgewaehlt;
  for (const file of knowledgeFiles) {
    if (file.ignoredLines > 0) {
      warnings.push(`Firmenwissen ${file.name}: ${file.ignoredLines} Zeile(n) mit ${PLACEHOLDER_MARKER}…] ignoriert`);
    }
  }
  const knowledgeBlock = formatKnowledge(knowledgeFiles);
  const knowledgeTokens = knowledgeBlock ? estimateTokens(knowledgeBlock, config.charsPerToken) : 0;
  const knowledgeRatio = knowledgeTokens / config.numCtx;
  if (knowledgeRatio > config.knowledgeWarnRatio) {
    warnings.push(
      `Firmenwissen belegt ca. ${knowledgeTokens} Token (${Math.round(knowledgeRatio * 100)}% von num_ctx ${config.numCtx}, Grenze ${Math.round(config.knowledgeWarnRatio * 100)}%): Wissen kürzen, num_ctx erhöhen oder RAG einsetzen`,
    );
  }

  const parts = [system, examples && `## Beispiel-Antworten\n\n${examples}`, knowledgeBlock].filter(Boolean);
  return {
    system: parts.join('\n\n'),
    ohneBeispiele: examples ? [system, knowledgeBlock].filter(Boolean).join('\n\n') : '',
    warnings,
    knowledge: { files: knowledgeFiles.map((f) => f.name), tokens: knowledgeTokens, ratio: knowledgeRatio },
  };
}

function attachmentLine(attachments) {
  return Array.isArray(attachments) && attachments.length ? `Anhänge: ${attachments.join(', ')}` : '';
}

function formatMail({ from, date, subject, text, attachments }) {
  const header = [from && `Von: ${from}`, date && `Datum: ${date}`, subject && `Betreff: ${subject}`, attachmentLine(attachments)].filter(Boolean);
  return header.length ? `${header.join('\n')}\n\n${text}` : text;
}

function formatHistoryEntry({ from, date, text, attachments }) {
  const label = [date && `[${date}]`, from].filter(Boolean).join(' ');
  const body = [attachmentLine(attachments), text].filter(Boolean).join('\n');
  return label ? `${label}:\n${body}` : body;
}

function validateInput(input) {
  if (!input || typeof input !== 'object') throw new OllamaPcError('INVALID_INPUT', 'Eingabe muss ein JSON-Objekt sein');
  if (!input.mail || typeof input.mail.text !== 'string' || !input.mail.text.trim()) {
    throw new OllamaPcError('INVALID_INPUT', 'mail.text fehlt oder ist leer');
  }
  if (input.history !== undefined && !Array.isArray(input.history)) {
    throw new OllamaPcError('INVALID_INPUT', 'history muss ein Array sein');
  }
  for (const entry of input.history || []) {
    if (!entry || typeof entry.text !== 'string') throw new OllamaPcError('INVALID_INPUT', 'Jeder history-Eintrag braucht ein Feld text');
  }
}

function formatToday(now) {
  return new Intl.DateTimeFormat('de-DE', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Europe/Berlin',
  }).format(now);
}

function buildInstagramMessage({ context, entries, omitted, mail, today }) {
  const sections = [`## Heutiges Datum\n\n${today}`];
  if (context && context.trim()) sections.push(`## Zusatzkontext\n\n${context.trim()}`);
  if (entries.length || omitted > 0) {
    const note = omitted > 0 ? `(Hinweis: ${omitted} ältere Nachricht(en) wurden aus Platzgründen weggelassen.)\n\n` : '';
    sections.push(`## Bisheriger Chat (chronologisch, älteste zuerst)\n\n${note}${entries.join('\n\n---\n\n')}`);
  }
  sections.push(`## Zu beantwortende Instagram-Nachricht\n\n${mail.text}`);
  sections.push('Schreibe jetzt die Antwort auf die letzte Nachricht. Gib ausschließlich den Antworttext aus, ohne Erklärungen.');
  return sections.join('\n\n---\n\n');
}

function buildUserMessage({ context, entries, omitted, mail, today, fakten, channel = 'email' }) {
  if (channel === 'instagram') return buildInstagramMessage({ context, entries, omitted, mail, today });
  const sections = [`## Heutiges Datum\n\n${today}`];
  if (context && context.trim()) sections.push(`## Zusatzkontext\n\n${context.trim()}`);
  if (entries.length || omitted > 0) {
    const note = omitted > 0 ? `(Hinweis: ${omitted} ältere E-Mail(s) wurden aus Platzgründen weggelassen.)\n\n` : '';
    sections.push(`## E-Mail-Verlauf (chronologisch, älteste zuerst)\n\n${note}${entries.join('\n\n---\n\n')}`);
  }
  sections.push(`## Zu beantwortende E-Mail\n\n${formatMail(mail)}`);
  if (fakten) sections.push(fakten);
  sections.push('Schreibe jetzt die Antwort auf die letzte E-Mail. Gib ausschließlich den Antworttext aus, ohne Betreffzeile und ohne Erklärungen.');
  return sections.join('\n\n---\n\n');
}

function buildMessages(prompts, input, { numCtx, responseReserveTokens, charsPerToken, now = new Date() }) {
  validateInput(input);
  const channel = channelOf(input);
  const today = formatToday(now);
  const history = (input.history || []).filter((entry) => entry.text.trim());
  const cpt = charsPerToken;

  const baseUser = buildUserMessage({ context: input.context, entries: [], omitted: 0, mail: input.mail, today, fakten: input.fakten, channel });
  const fixedTokens =
    estimateTokens(prompts.system, cpt) + estimateTokens(baseUser, cpt) + CHAT_TEMPLATE_OVERHEAD_TOKENS + OMISSION_NOTE_TOKENS;
  const available = numCtx - responseReserveTokens - fixedTokens;
  if (available < 0) {
    throw new OllamaPcError(
      'PROMPT_TOO_LARGE',
      `Systemprompt, Zusatzkontext und zu beantwortende Mail benötigen ca. ${fixedTokens} Token, verfügbar sind ${numCtx - responseReserveTokens} (num_ctx ${numCtx} abzüglich ${responseReserveTokens} Reserve). OLLAMA_NUM_CTX erhöhen oder Eingabe kürzen.`,
      { fixedTokens, numCtx, responseReserveTokens },
    );
  }

  const kept = [];
  let used = 0;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const formatted = formatHistoryEntry(history[i]);
    const tokens = estimateTokens(formatted, cpt) + ENTRY_OVERHEAD_TOKENS;
    if (used + tokens > available) break;
    used += tokens;
    kept.unshift(formatted);
  }

  const omitted = history.length - kept.length;
  const user = buildUserMessage({ context: input.context, entries: kept, omitted, mail: input.mail, today, fakten: input.fakten, channel });
  const messages = [
    { role: 'system', content: prompts.system },
    { role: 'user', content: user },
  ];
  const warnings = [...prompts.warnings];
  if (omitted > 0) {
    warnings.push(`${omitted} von ${history.length} älteren Mails im Verlauf gekürzt (Budget ${available} Token, num_ctx ${numCtx})`);
  }

  return {
    messages,
    omitted,
    keptHistory: kept.length,
    estimatedTokens: fixedTokens + used,
    totalChars: prompts.system.length + user.length,
    warnings,
  };
}

function cleanReply(text) {
  const trimmed = String(text || '').trim();
  const lines = trimmed.split('\n');
  if (lines.length > 1 && /^\s*(\*\*)?(betreff|subject)\s*:/i.test(lines[0])) {
    return lines.slice(1).join('\n').trim();
  }
  return trimmed;
}

const CLOSING_LINE = /^\s*(mit freundlichen|freundliche|viele|beste|herzliche|liebe|sportliche|schöne|schone)\s+gr(ü|ue|u)(ß|ss)(e|en)\s*[,.!]?\s*$/i;
const CLOSING_LOOKBACK_LINES = 12;

function stripClosing(reply) {
  const lines = reply.split('\n');
  const stop = Math.max(lines.length - CLOSING_LOOKBACK_LINES, 0);
  for (let i = lines.length - 1; i >= stop; i -= 1) {
    if (CLOSING_LINE.test(lines[i])) return lines.slice(0, i).join('\n').trimEnd();
  }
  return reply;
}

const ANREDE_ZEILE = /^\s*(guten (tag|morgen|abend)|hallo|liebe[rn]?|sehr geehrte[rn]?|hi)\b[^\n]*[,!]\s*$/i;
const DANK_SATZ = /^\s*(?:(?:vielen|herzlichen|besten|recht herzlichen|großen|grossen)\s+dank|danke|dankeschön|wir\s+danken|ich\s+danke|schön,?\s+dass|es\s+freut\s+(?:uns|mich))\b/i;
const SIE_FORM = /\b(Sie|Ihnen|Ihr|Ihre|Ihren|Ihrem|Ihrer|Ihres)\b/;
const DU_FORM = /\b(du|dir|dich|dein|deine|deinen|deinem|deiner|deines)\b/i;
const INTERN_ZEILE = /^\s*\[INTERN:/;

function ensureThanks(reply) {
  const lines = String(reply).split('\n');
  let anrede = 0;
  while (anrede < lines.length && (!lines[anrede].trim() || INTERN_ZEILE.test(lines[anrede]))) anrede += 1;
  if (anrede >= lines.length || !ANREDE_ZEILE.test(lines[anrede])) return reply;
  let first = anrede + 1;
  while (first < lines.length && !lines[first].trim()) first += 1;
  if (first >= lines.length) return reply;

  const lowercase = /,\s*$/.test(lines[anrede]);
  const rest = lines.slice(first);
  const formal = SIE_FORM.test(rest.join('\n')) || !DU_FORM.test(rest.join('\n'));
  const head = lines.slice(0, anrede + 1);
  if (!DANK_SATZ.test(rest[0])) {
    const sentence = formal ? 'Vielen Dank für Ihre Nachricht.' : 'Vielen Dank für deine Nachricht.';
    return [...head, '', lowercase ? `v${sentence.slice(1)}` : sentence, '', ...rest].join('\n');
  }
  const thanks = lowercase ? rest[0].replace(/^(\s*)(\S)/, (_, space, letter) => space + letter.toLowerCase()) : rest[0];
  const gap = rest[1] !== undefined && rest[1].trim() && /[.!]\s*$/.test(thanks) ? [''] : [];
  return [...head, '', thanks, ...gap, ...rest.slice(1)].join('\n');
}

module.exports = { channelOf, loadPromptFiles, buildMessages, cleanReply, stripClosing, ensureThanks };
