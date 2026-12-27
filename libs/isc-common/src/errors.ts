const ERROR_CODES = [
  "VALIDATION_FAILED",
  "LOGIN_FAILED",
  "LOGIN_UNEXPECTED",
  "TOTP_FAILED",
  "WRONG_GLIEDERUNG",
  "FORM_CHANGED",
  "FORM_INVALID",
  "SEWOBE_NO_MATCH",
  "SEWOBE_AMBIGUOUS",
  "SEWOBE_DATA_INVALID",
  "ISC_CONFLICT",
  "ISC_AMBIGUOUS",
  "GESCHLECHT_FEHLT",
  "LAND_UNBEKANNT",
  "KEINE_NUMMER_FREI",
  "GRUPPE_UNBEKANNT",
  "GRUPPE_FEHLGESCHLAGEN",
  "SAVE_FAILED",
  "SAVE_UNCONFIRMED",
  "UPLOAD_FAILED",
  "PUBLISH_FAILED",
  "SEMINAR_NOT_ALLOWED",
  "STATE_CHANGED",
  "TIMEOUT",
  "BUSY",
  "INTERNAL",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const HTTP_STATUS_BY_CODE: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  LOGIN_FAILED: 502,
  LOGIN_UNEXPECTED: 502,
  TOTP_FAILED: 502,
  WRONG_GLIEDERUNG: 502,
  FORM_CHANGED: 502,
  FORM_INVALID: 422,
  SEWOBE_NO_MATCH: 422,
  SEWOBE_AMBIGUOUS: 422,
  SEWOBE_DATA_INVALID: 422,
  ISC_CONFLICT: 422,
  ISC_AMBIGUOUS: 422,
  GESCHLECHT_FEHLT: 422,
  LAND_UNBEKANNT: 422,
  KEINE_NUMMER_FREI: 422,
  GRUPPE_UNBEKANNT: 422,
  GRUPPE_FEHLGESCHLAGEN: 502,
  SAVE_FAILED: 502,
  SAVE_UNCONFIRMED: 502,
  UPLOAD_FAILED: 502,
  PUBLISH_FAILED: 502,
  SEMINAR_NOT_ALLOWED: 403,
  STATE_CHANGED: 409,
  TIMEOUT: 504,
  BUSY: 429,
  INTERNAL: 500,
};

export class IscBotError extends Error {
  readonly code: ErrorCode;
  readonly step: string | undefined;
  readonly details: string[];
  newsId: number | undefined;

  constructor(code: ErrorCode, message: string, options: { step?: string; details?: string[]; newsId?: number } = {}) {
    super(message);
    this.name = "IscBotError";
    this.code = code;
    this.step = options.step;
    this.details = options.details ?? [];
    this.newsId = options.newsId;
  }
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export class ValidationError extends IscBotError {
  constructor(message: string, details: string[] = []) {
    super("VALIDATION_FAILED", message, { details });
    this.name = "ValidationError";
  }
}

export function isPlaywrightTimeout(error: unknown): boolean {
  return error instanceof Error && error.name === "TimeoutError";
}

export function errorCodeOf(error: unknown): ErrorCode {
  if (error instanceof IscBotError) return error.code;
  if (isPlaywrightTimeout(error)) return "TIMEOUT";
  return "INTERNAL";
}
