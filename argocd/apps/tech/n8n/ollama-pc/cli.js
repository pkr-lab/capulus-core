#!/usr/bin/env node
'use strict';

const { loadConfig } = require('./lib/config');
const { isUp, ps, ensureReady } = require('./lib/ollama');
const { generateReply } = require('./lib/run');
const { resolve, decide, loadEntries } = require('./lib/kurslinks');
const { OllamaPcError } = require('./lib/errors');
const { erkenne, aufbereiten, neuerEntwurf, unveraendert } = require('./lib/auskunft');

function log(message) {
  process.stderr.write(`[ollama-pc] ${message}\n`);
}

function readStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.on('data', (chunk) => chunks.push(chunk));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', reject);
  });
}

async function readJsonStdin() {
  const raw = await readStdin();
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new OllamaPcError('INVALID_INPUT', `stdin ist kein gültiges JSON: ${err.message}`);
  }
}

function print(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

async function main(argv) {
  const command = argv[2];
  const config = loadConfig();

  if (command === 'probe') {
    print({ ok: true, up: await isUp(config) });
    return;
  }
  if (command === 'ps') {
    print({ ok: true, models: await ps(config) });
    return;
  }
  if (command === 'wake') {
    print({ ok: true, ...(await ensureReady(config, { log })) });
    return;
  }
  if (command === 'chat') {
    const input = await readJsonStdin();
    print({ ok: true, ...(await generateReply(config, input, { log })) });
    return;
  }
  if (command === 'kurslink') {
    const input = await readJsonStdin();
    // Entweder ein Array von Hinweistexten oder { hints: [...], context: "Mailtext samt Verlauf" }.
    const hints = Array.isArray(input) ? input : input && input.hints;
    const context = Array.isArray(input) || !input ? '' : String(input.context || '');
    if (!Array.isArray(hints)) {
      throw new OllamaPcError('INVALID_INPUT', 'stdin muss ein JSON-Array von Hinweistexten oder { hints, context } sein');
    }
    const entries = loadEntries(config.kurslinksFile);
    print({ ok: true, results: hints.map((hint) => ({ hint, ...resolve(hint, entries), ...decide(hint, entries, { context }) })) });
    return;
  }
  if (command === 'auskunft') {
    print({ ok: true, ...(await erkenne(config, await readJsonStdin(), { log })) });
    return;
  }
  if (command === 'auskunft-text') {
    print({ ok: true, ...aufbereiten(await readJsonStdin()) });
    return;
  }
  if (command === 'auskunft-entwurf') {
    const input = await readJsonStdin();
    const artikel = unveraendert(input.draft, input.entwurfHtml);
    print({ ok: true, ersetzen: Boolean(artikel), new_article: artikel ? { ...artikel, body: neuerEntwurf(input) } : null });
    return;
  }
  throw new OllamaPcError('USAGE', 'Aufruf: cli.js probe | ps | wake | chat | kurslink | auskunft | auskunft-text | auskunft-entwurf (JSON auf stdin)');
}

main(process.argv).catch((err) => {
  const code = err instanceof OllamaPcError ? err.code : 'UNEXPECTED';
  log(`${code}: ${err.message}`);
  print({ ok: false, error: { code, message: err.message } });
  process.exitCode = 1;
});
