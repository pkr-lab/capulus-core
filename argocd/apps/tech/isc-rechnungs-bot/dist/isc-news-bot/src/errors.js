const ERROR_CODES = [
    "VALIDATION_FAILED",
    "LOGIN_FAILED",
    "LOGIN_UNEXPECTED",
    "WRONG_GLIEDERUNG",
    "FORM_CHANGED",
    "SAVE_UNCONFIRMED",
    "UPLOAD_FAILED",
    "PUBLISH_FAILED",
    "SEMINAR_NOT_ALLOWED",
    "STATE_CHANGED",
    "TIMEOUT",
    "BUSY",
    "INTERNAL",
];
export const HTTP_STATUS_BY_CODE = {
    VALIDATION_FAILED: 400,
    LOGIN_FAILED: 502,
    LOGIN_UNEXPECTED: 502,
    WRONG_GLIEDERUNG: 502,
    FORM_CHANGED: 502,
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
    code;
    step;
    details;
    newsId;
    constructor(code, message, options = {}) {
        super(message);
        this.name = "IscBotError";
        this.code = code;
        this.step = options.step;
        this.details = options.details ?? [];
        this.newsId = options.newsId;
    }
}
export class ConfigError extends Error {
    constructor(message) {
        super(message);
        this.name = "ConfigError";
    }
}
export class ValidationError extends IscBotError {
    constructor(message, details = []) {
        super("VALIDATION_FAILED", message, { details });
        this.name = "ValidationError";
    }
}
