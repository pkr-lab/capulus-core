import http from "node:http";
import type { AddressInfo } from "node:net";

export const HIORG_USER = "hiorg-testuser";
export const HIORG_PASS = "hiorg-testpass-platzhalter";

export type MockHiorg = { baseUrl: string; logouts: () => number; close: () => Promise<void> };

const login = `<form method="post" action="/login.php"><input id="username" name="username"><input id="password" name="password" type="password"><button type="submit" name="submit">Login</button></form>`;

export async function startMockHiorg(persons: [string, string][], shown = persons.length): Promise<MockHiorg> {
  let logouts = 0;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://mock");
    const send = (body: string, headers: Record<string, string> = {}) => {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", ...headers });
      res.end(`<!doctype html><body>${body}</body>`);
    };
    if (url.pathname === "/logout.php") {
      logouts += 1;
      return send("abgemeldet", { "set-cookie": "hiorg=; Max-Age=0" });
    }
    if (url.pathname === "/adrliste.php") {
      if (!req.headers.cookie?.includes("hiorg=ok")) return send(login);
      const rows = persons.map(([last, first]) => `<tr><td></td><td>${last}</td><td>${first}</td></tr>`).join("");
      return send(`<table><tr><th></th><th>Name</th><th>Vorname</th></tr><tr><td></td><td></td><td></td></tr>${rows}</table><p>${shown} Einträge angezeigt</p>`);
    }
    if (req.method !== "POST") return send(login);
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const form = new URLSearchParams(raw);
      if (form.get("username") === HIORG_USER && form.get("password") === HIORG_PASS) return send("willkommen", { "set-cookie": "hiorg=ok" });
      return send(login);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    logouts: () => logouts,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
