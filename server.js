const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const CHECK_INTERVAL_MS = 60_000; // Minimum interval: once per minute
const TIMEOUT_MS = 15_000;

const state = {
  running: false,
  url: "",
  checks: 0,
  up: 0,
  down: 0,
  lastStatus: "Not started",
  lastCheckedAt: null,
  lastResponseMs: null,
  logs: []
};
let timer = null;

function log(message) {
  state.logs.unshift(`${new Date().toISOString()} ${message}`);
  state.logs = state.logs.slice(0, 50);
  console.log(message);
}

function validPublicUrl(value) {
  try {
    const u = new URL(value);
    if (!["http:", "https:"].includes(u.protocol)) return false;
    const h = u.hostname.toLowerCase();
    if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return false;
    if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) return false;
    return true;
  } catch {
    return false;
  }
}

async function checkSite() {
  if (!state.running) return;
  const started = Date.now();
  try {
    const response = await fetch(state.url, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "user-agent": "Personal-Uptime-Monitor/1.0" }
    });
    const elapsed = Date.now() - started;
    state.checks++;
    state.lastResponseMs = elapsed;
    state.lastCheckedAt = new Date().toISOString();
    if (response.ok) {
      state.up++;
      state.lastStatus = `UP — HTTP ${response.status}`;
      log(`UP ${response.status} — ${elapsed} ms`);
    } else {
      state.down++;
      state.lastStatus = `DOWN — HTTP ${response.status}`;
      log(`DOWN HTTP ${response.status} — ${elapsed} ms`);
    }
    // Do not download the full page body.
    if (response.body) await response.body.cancel().catch(() => {});
  } catch (error) {
    state.checks++;
    state.down++;
    state.lastResponseMs = Date.now() - started;
    state.lastCheckedAt = new Date().toISOString();
    state.lastStatus = `DOWN — ${error.name === "TimeoutError" ? "timeout" : error.message}`;
    log(state.lastStatus);
  }
}

function start(url) {
  stop();
  state.url = url;
  state.checks = 0;
  state.up = 0;
  state.down = 0;
  state.lastStatus = "Checking…";
  state.lastCheckedAt = null;
  state.lastResponseMs = null;
  state.running = true;
  log(`Monitoring started: ${url}`);
  checkSite();
  timer = setInterval(checkSite, CHECK_INTERVAL_MS);
}

function stop() {
  state.running = false;
  if (timer) clearInterval(timer);
  timer = null;
}

function authorized(req) {
  if (!ADMIN_PASSWORD) return false;
  const header = req.headers.authorization || "";
  if (!header.startsWith("Basic ")) return false;
  const decoded = Buffer.from(header.slice(6), "base64").toString();
  const separator = decoded.indexOf(":");
  return separator >= 0 && decoded.slice(separator + 1) === ADMIN_PASSWORD;
}

function sendJson(res, status, data) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

function readJson(req) {
  return new Promise(resolve => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 5000) req.destroy();
    });
    req.on("end", () => {
      try { resolve(JSON.parse(body || "{}")); }
      catch { resolve({}); }
    });
  });
}

http.createServer(async (req, res) => {
  if (req.url === "/healthz") {
    res.writeHead(200);
    return res.end("ok");
  }

  if (!ADMIN_PASSWORD) {
    res.writeHead(503);
    return res.end("Set ADMIN_PASSWORD in Render environment variables.");
  }

  if (!authorized(req)) {
    res.writeHead(401, { "www-authenticate": 'Basic realm="Uptime Monitor"' });
    return res.end("Authentication required");
  }

  if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(fs.readFileSync(path.join(__dirname, "public", "index.html")));
  }

  if (req.method === "GET" && req.url === "/api/status") {
    return sendJson(res, 200, { ...state });
  }

  if (req.method === "POST" && req.url === "/api/start") {
    const body = await readJson(req);
    if (!validPublicUrl(body.url)) {
      return sendJson(res, 400, { error: "Enter a valid public website URL that you own or are authorized to monitor." });
    }
    start(body.url);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "POST" && req.url === "/api/stop") {
    stop();
    state.lastStatus = "Monitoring stopped";
    log("Monitoring stopped");
    return sendJson(res, 200, { ok: true });
  }

  res.writeHead(404);
  res.end("Not found");
}).listen(PORT, () => log(`Uptime monitor listening on port ${PORT}`));
