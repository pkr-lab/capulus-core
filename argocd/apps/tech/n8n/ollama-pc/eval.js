#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].slice(2)] = process.argv[i + 1];

const root = path.resolve(args.code || __dirname);
const { loadConfig } = require(path.join(root, 'lib', 'config'));
const { generateReply } = require(path.join(root, 'lib', 'run'));

const dir = path.resolve(args.faelle || path.join(__dirname, 'testdata', 'faelle'));

const IMMER_VERBOTEN = [
  ['bestätigt Eingang', /(ist|sind) (bei uns )?eingegangen|haben (wir )?[^.\n]{0,60}erhalten\b|liegt uns vor/i],
  ['Anrede Herr/Frau', /^\s*(guten tag|hallo|liebe|sehr geehrte)[^\n]*\b(herr|frau) /im],
  ['selbst geschriebener Upload-Link', /sharepoint\.com/i],
  ['verweist auf das eigene Team', /ausbildung@andernach/i],
];

function bewerte(reply, erwartet) {
  const text = reply.replace(/\[INTERN:[^\]]*\]/g, '');
  const fehler = [];
  const hatLink = /\[KURSLINK:/.test(text);
  if (erwartet.link && !hatLink) fehler.push('Upload-Link fehlt');
  for (const muster of erwartet.muss || []) if (!regex(muster).test(text)) fehler.push(`fehlt: ${muster}`);
  for (const muster of erwartet.darf_nicht || []) if (regex(muster).test(text)) fehler.push(`verboten: ${muster}`);
  for (const [name, muster] of IMMER_VERBOTEN) if (muster.test(text)) fehler.push(name);
  for (const [, hinweis] of reply.matchAll(/\[INTERN: ((?:Entwurf|Anrede mit|Person steht laut|Selbsterklärung wurde|Adresse steht|Upload-Frist)[^\]]*)\]/g)) fehler.push(`Prüfung: ${hinweis}`);
  return { fehler, linkZusaetzlich: !erwartet.link && hatLink };
}

function regex(muster) {
  return muster.startsWith('(?i)') ? new RegExp(muster.slice(4), 'i') : new RegExp(muster);
}

async function main() {
  const config = loadConfig({ OLLAMA_WAKE_MODE: 'none', OLLAMA_TEMPERATURE: '0.3', OLLAMA_KEEP_ALIVE: '10m', ...process.env });
  const namen = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && (!args.nur || args.nur.split(',').some((n) => f.startsWith(n)))).sort();
  let bestanden = 0;
  let zusaetzlich = 0;
  for (const name of namen) {
    const fall = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    const antwort = await generateReply(config, fall.input);
    const { fehler, linkZusaetzlich } = bewerte(antwort.reply, fall.erwartet);
    if (!fehler.length) bestanden += 1;
    if (linkZusaetzlich) zusaetzlich += 1;
    console.log(`\n===== ${name}: ${fehler.length ? `FEHLER ${fehler.join(' | ')}` : 'ok'}${linkZusaetzlich ? ' (zusätzlicher Link)' : ''}\n${antwort.reply}`);
  }
  console.log(`\nERGEBNIS ${bestanden}/${namen.length} ok, ${zusaetzlich} zusätzliche Links`);
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
