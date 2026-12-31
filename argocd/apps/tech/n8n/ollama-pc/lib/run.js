'use strict';

const { ensureReady, preload, chat, stats } = require('./ollama');
const { channelOf, loadPromptFiles, buildMessages, cleanReply, stripClosing, ensureThanks } = require('./prompt');
const { OllamaPcError } = require('./errors');
const { aufbereiten } = require('./auskunft');
const { ermittle, faktenBlock, nachbearbeiten } = require('./fakten');
const { kursdaten } = require('./kurse');
const { korrigiereWochentage } = require('./wochentag');

const MAX_ATTEMPTS = 2;
const SAFETY_FACTOR = 0.9;

function quelleVon({ mail = {}, history = [], context = '' }) {
  return [mail.subject, mail.text, context, ...history.map((e) => e.text)].filter(Boolean).join('\n');
}

function passendeVorlagen(prompts, input, config, log = () => {}) {
  try {
    buildMessages(prompts, input, config);
    return prompts;
  } catch (err) {
    if (err.code !== 'PROMPT_TOO_LARGE' || !prompts.ohneBeispiele) throw err;
    const kurz = { ...prompts, system: prompts.ohneBeispiele };
    buildMessages(kurz, input, config);
    log('Warnung: Eingabe zu groß, Beispiel-Antworten werden für diese Mail weggelassen');
    return kurz;
  }
}

async function generateReply(config, input, { log = () => {}, ready } = {}) {
  const channel = channelOf(input);
  const { kontext: stand = '', kurse = '' } = input && input.isc ? aufbereiten(input.isc) : {};
  const mitKontext = (zusatz) => (zusatz ? { ...input, context: [input.context, zusatz].filter(Boolean).join('\n\n') } : input);
  const fakten = channel === 'email' ? ermittle(input) : null;
  const auswahl = mitKontext([kurse, fakten && fakten.warteliste.length ? 'Warteliste' : ''].filter(Boolean).join('\n'));
  const suchtext = [input && input.mail && input.mail.subject, input && input.mail && input.mail.text, kurse].filter(Boolean).join('\n');
  const aktuell = fakten && (fakten.uni || fakten.ausbilder) ? '' : await kursdaten(config.kurseUrl, suchtext, { log });
  input = mitKontext(channel === 'email' ? stand : [stand, aktuell].filter(Boolean).join('\n\n'));
  if (fakten) input = { ...input, fakten: [faktenBlock(fakten), aktuell].filter(Boolean).join('\n\n') };
  const prompts = loadPromptFiles(config, { profile: input && input.profile, channel, input: auswahl });
  log(
    `Firmenwissen (Mandant ${config.mandant}, Profil ${(input && input.profile) || 'alle'}): ${prompts.knowledge.files.length} Datei(en), ca. ${prompts.knowledge.tokens} Token (${Math.round(prompts.knowledge.ratio * 100)}% von num_ctx ${config.numCtx})`,
  );
  prompts.warnings.forEach((warning) => log(`Warnung: ${warning}`));
  const vorlagen = passendeVorlagen(prompts, input, config, log);
  const readiness = ready || (await ensureReady(config, { log }));

  log(`Modell ${config.model} wird vorgeladen (num_ctx ${config.numCtx}, keep_alive ${config.keepAlive})`);
  const preloadStart = Date.now();
  await preload(config);
  const preloadMs = Date.now() - preloadStart;

  let charsPerToken = config.charsPerToken;
  let built;
  let body;
  const limit = config.numCtx - config.responseReserveTokens;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    built = buildMessages(vorlagen, input, { ...config, charsPerToken });
    if (built.omitted > 0) log(built.warnings[built.warnings.length - 1]);
    log(`Anfrage an ${config.model}: ca. ${built.estimatedTokens} Token geschätzt, Verlauf ${built.keptHistory}/${built.keptHistory + built.omitted}`);
    body = await chat(config, built.messages);

    const tooLarge = body.prompt_eval_count > limit;
    if (!tooLarge || attempt === MAX_ATTEMPTS || built.keptHistory === 0) break;

    charsPerToken = Math.min(charsPerToken, (built.totalChars / body.prompt_eval_count) * SAFETY_FACTOR);
    log(`Prompt belegte ${body.prompt_eval_count} Token (Limit ${limit}), Verlauf wird mit ${charsPerToken.toFixed(2)} Zeichen/Token neu gekürzt`);
  }

  const warnings = [...built.warnings];
  if (body.done_reason === 'length') {
    warnings.push(`Antwort wurde durch das Kontextlimit abgeschnitten (num_ctx ${config.numCtx})`);
  }
  if (body.prompt_eval_count > limit) {
    warnings.push(`Prompt belegt ${body.prompt_eval_count} Token und lässt weniger als ${config.responseReserveTokens} Token für die Antwort`);
  }

  const reply = cleanReply(body.message && body.message.content);
  if (!reply) throw new OllamaPcError('EMPTY_REPLY', `Modell ${config.model} lieferte eine leere Antwort`);

  return {
    reply: fakten ? korrigiereWochentage(nachbearbeiten(ensureThanks(stripClosing(reply)), fakten, prompts.system, `${quelleVon(input)}\n${aktuell}`)) : reply,
    model: config.model,
    woke: readiness.woke,
    waited_ms: readiness.waitedMs,
    preload_ms: preloadMs,
    history_omitted: built.omitted,
    knowledge: prompts.knowledge,
    isc: Boolean(stand),
    stats: stats(body),
    warnings,
  };
}

module.exports = { generateReply, passendeVorlagen };
