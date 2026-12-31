'use strict';

const TAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const TAG_VOR_DATUM = new RegExp(`\\b(${TAGE.join('|')}|Sonnabend)(,?\\s+(?:(?:den|dem|der)\\s+)?)(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4}|\\d{2}(?!\\d))?`, 'g');
const RUECKBLICK_TAGE = 60;

function datum(tag, monat, jahr, now) {
  const bau = (j) => {
    const d = new Date(Date.UTC(j, monat - 1, tag));
    return d.getUTCMonth() === monat - 1 && d.getUTCDate() === tag ? d : null;
  };
  if (jahr) return bau(jahr.length === 2 ? 2000 + Number(jahr) : Number(jahr));
  const diesesJahr = bau(now.getFullYear());
  return diesesJahr && now - diesesJahr > RUECKBLICK_TAGE * 86400000 ? bau(now.getFullYear() + 1) : diesesJahr;
}

function korrigiereWochentage(text, { now = new Date() } = {}) {
  return text.replace(TAG_VOR_DATUM, (treffer, name, mitte, tag, monat, jahr) => {
    const d = datum(Number(tag), Number(monat), jahr, now);
    if (!d) return treffer;
    const richtig = TAGE[d.getUTCDay()];
    if (richtig === name || (richtig === 'Samstag' && name === 'Sonnabend')) return treffer;
    return `${richtig}${treffer.slice(name.length)}`;
  });
}

module.exports = { korrigiereWochentage };
