'use strict';

const fs = require('fs');
const path = require('path');
const { OllamaPcError } = require('./errors');

const PLACEHOLDER_MARKER = '[PLATZHALTER';
const SHARED_PROFILE = 'alle';
const PROFILE_PATTERN = /^[a-z0-9_-]+$/;

function isMissing(err) {
  return err.code === 'ENOENT' || err.code === 'ENOTDIR';
}

function listProfiles(dir) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  } catch (err) {
    if (isMissing(err)) return [];
    throw err;
  }
}

function resolveProfiles(dir, profile) {
  if (profile === undefined || profile === null || profile === '' || profile === SHARED_PROFILE) return [SHARED_PROFILE];
  if (typeof profile !== 'string' || !PROFILE_PATTERN.test(profile)) {
    throw new OllamaPcError('INVALID_INPUT', `profile muss aus a-z, 0-9, _ und - bestehen, ist aber ${JSON.stringify(profile)}`);
  }
  const available = listProfiles(dir);
  if (available.length && !available.includes(profile)) {
    throw new OllamaPcError(
      'UNKNOWN_PROFILE',
      `Wissensprofil "${profile}" existiert nicht in ${dir} (vorhanden: ${available.join(', ')})`,
      { profile, available },
    );
  }
  return [SHARED_PROFILE, profile];
}

function loadProfileDir(dir, profile, exclude) {
  const profileDir = path.join(dir, profile);
  let names;
  try {
    names = fs.readdirSync(profileDir);
  } catch (err) {
    if (isMissing(err)) return [];
    throw err;
  }
  return names
    .filter((name) => name.toLowerCase().endsWith('.md') && !exclude.includes(name))
    .sort()
    .map((name) => {
      const lines = fs.readFileSync(path.join(profileDir, name), 'utf8').split('\n');
      const kept = lines.filter((line) => !line.includes(PLACEHOLDER_MARKER));
      return { name: `${profile}/${name}`, text: kept.join('\n').trim(), ignoredLines: lines.length - kept.length };
    })
    .filter((file) => file.text);
}

// exclude: Dateinamen, die nicht geladen werden (z. B. E-Mail-Regeln, die für einen anderen Kanal nicht gelten).
function loadKnowledge(dir, profile, { exclude = [] } = {}) {
  return resolveProfiles(dir, profile).flatMap((name) => loadProfileDir(dir, name, exclude));
}

// eigenesThema: lädt nur bei Treffer und grenzt dann wie ein normales Thema ein, damit das Wissen nicht zusätzlich wächst.
function selectByTopic(files, themen, text) {
  if (!themen) return files;
  const eigenesThema = (name) => Boolean(themen[name] && themen[name].eigenesThema);
  if (!text) return files.filter((file) => !eigenesThema(file.name));
  const nurBeiTreffer = (name) => eigenesThema(name) || Boolean(themen[name] && themen[name].nurBeiTreffer);
  const matches = (name) => new RegExp(themen[name].muster || themen[name], 'i').test(text);
  const grenztEin = (name) => eigenesThema(name) || !nurBeiTreffer(name);
  const eingegrenzt = files.some((file) => themen[file.name] && grenztEin(file.name) && matches(file.name));
  return files.filter((file) => {
    if (!themen[file.name]) return true;
    if (nurBeiTreffer(file.name)) return matches(file.name);
    return !eingegrenzt || matches(file.name);
  });
}

function formatKnowledge(files) {
  if (!files.length) return '';
  const body = files.map((file) => `### Datei: ${file.name}\n\n${file.text}`).join('\n\n');
  return `<firmenwissen>\n${body}\n</firmenwissen>`;
}

module.exports = { loadKnowledge, selectByTopic, formatKnowledge, PLACEHOLDER_MARKER };
