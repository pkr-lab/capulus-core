const SENSITIVE_KEY = /pass|cookie|csrf|token|secret|base64|lastchange|authoriz|user|screenshot|html|buffer/i;
export class Logger {
    silent;
    secrets = new Set();
    constructor(silent = false) {
        this.silent = silent;
    }
    registerSecret(value) {
        if (value.length >= 4)
            this.secrets.add(value);
    }
    redact(text) {
        let out = text;
        for (const secret of this.secrets) {
            out = out.split(secret).join("***");
        }
        return out;
    }
    info(msg, fields = {}) {
        this.write("info", msg, fields);
    }
    warn(msg, fields = {}) {
        this.write("warn", msg, fields);
    }
    error(msg, fields = {}) {
        this.write("error", msg, fields);
    }
    write(level, msg, fields) {
        if (this.silent)
            return;
        const safe = {};
        for (const [key, value] of Object.entries(fields)) {
            if (SENSITIVE_KEY.test(key))
                continue;
            safe[key] = typeof value === "string" ? this.redact(value) : value;
        }
        const line = JSON.stringify({ ts: new Date().toISOString(), level, msg: this.redact(msg), ...safe });
        if (level === "error") {
            process.stderr.write(`${line}\n`);
        }
        else {
            process.stdout.write(`${line}\n`);
        }
    }
}
export const logger = new Logger();
