import { Logger as BasisLogger } from "./basis.js";

export type { LogFields } from "./basis.js";

const SENSITIVE_KEY =
  /pass|cookie|csrf|token|secret|totp|base64|authoriz|user|screenshot|html|buffer|name|geburt|strasse|plz|^ort$|land|anrede|geschlecht|uid|diff|mitglied|adresse|href|url/i;

export class Logger extends BasisLogger {
  constructor(silent = false) {
    super(silent, SENSITIVE_KEY);
  }
}

export const logger = new Logger();
