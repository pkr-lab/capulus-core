import { IscBotError } from "./errors.js";
export class RunLock {
    waitMs;
    locked = false;
    waiters = [];
    constructor(waitMs) {
        this.waitMs = waitMs;
    }
    acquire() {
        if (!this.locked) {
            this.locked = true;
            return Promise.resolve(this.makeRelease());
        }
        return new Promise((resolve, reject) => {
            const waiter = {
                grant: () => {
                    clearTimeout(waiter.timer);
                    resolve(this.makeRelease());
                },
                timer: setTimeout(() => {
                    this.waiters = this.waiters.filter((w) => w !== waiter);
                    reject(new IscBotError("BUSY", `Ein anderer Lauf ist aktiv (Wartezeit ${this.waitMs} ms überschritten)`));
                }, this.waitMs),
            };
            this.waiters.push(waiter);
        });
    }
    makeRelease() {
        let released = false;
        return () => {
            if (released)
                return;
            released = true;
            const next = this.waiters.shift();
            if (next) {
                next.grant();
            }
            else {
                this.locked = false;
            }
        };
    }
}
