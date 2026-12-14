const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 3000;
const CHECK_INTERVAL_MS = 60_000; // One uptime check per site per minute
const TIMEOUT_MS = 15_000;
const MAX_SITES = 5;

const sites = new Map();
let timer = null;
let running = false;
const logs = [];

function log(message) {
  logs.unshift(`${new Date().toISOString()} ${message}`);
  logs.splice(50);
  console.log(message);
}

function validPublicUrl(value) {
  try {
    const u = new URL(value);
    if (!["http:", "https:"].includes(u.protocol)) return false;
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return false;
    if (h === "::1" || h === "::" || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80:")) return false;
    if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) return false;
    return true;
  } catch {
    return false;
  }
}

function snapshot() {
  return {
    running,
    intervalSeconds: CHECK_INTERVAL_MS / 1000,
    sites: [...sites.values()],
    logs
  };
}

async function checkSite(site) {
  const started = Date.now();
  try {
    const response = await fetch(site.url, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "user-agent": "Personal-Uptime-Monitor/1.0" }
    });
    const elapsed = Date.now() - started;
    site.checks++;
    site.lastCheckedAt = new Date().toISOString();
    site.lastResponseMs = elapsed;
    site.httpStatus = response.status;
    if (response.ok) {
      site.up++;
      site.lastStatus = `UP — HTTP ${response.status}`;
      log(`UP ${site.url} — HTTP ${response.status}, ${elapsed} ms`);
    } else {
      site.down++;
      site.lastStatus = `DOWN — HTTP ${response.status}`;
      log(`DOWN ${site.url} — HTTP ${response.status}, ${elapsed} ms`);
    }
    if (response.body) await response.body.cancel().catch(() => {});
  } catch (error) {
    site.checks++;
    site.down++;
    site.lastCheckedAt = new Date().toISOString();
    site.lastResponseMs = Date.now() - started;
    site.httpStatus = null;
    site.lastStatus = `DOWN — ${error.name === "TimeoutError" ? "timeout" : "request failed"}`;
    log(`DOWN ${site.url} — ${site.lastStatus}`);
  }
}

async function checkAll() {
  if (!running) return;
  // At most five explicitly supplied sites are checked; no clicks or page interactions.
  await Promise.all([...sites.values()].map(checkSite));
}

function start(urls) {
  stop();
  sites.clear();
  urls.forEach((url, index) => {
    // Use a unique slot ID rather than the URL as the key so duplicate URLs
    // are monitored as independent entries with their own counters.
    const id = `slot-${index + 1}`;
    sites.set(id, {
      id, slot: index + 1, url, checks: 0, up: 0, down: 0,
      lastStatus: "Waiting for first check",
      lastCheckedAt: null, lastResponseMs: null, httpStatus: null
    });
  });
  running = true;
  log(`Monitoring started for ${sites.size} website(s); interval ${CHECK_INTERVAL_MS / 1000}s`);
  checkAll();
  timer = setInterval(checkAll, CHECK_INTERVAL_MS);
}

function stop() {
  running = false;
  if (timer) clearInterval(timer);
  timer = null;
}

function sendJson(res, status, data) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(data));
}

function readJson(req) {
  return new Promise(resolve => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 10000) req.destroy();
    });
    req.on("end", () => {
      try { resolve(JSON.parse(body || "{}")); }
      catch { resolve({}); }
    });
    req.on("error", () => resolve({}));
  });
}

http.createServer(async (req, res) => {
  const pathname = new URL(req.url, "http://localhost").pathname;

  if (req.method === "GET" && pathname === "/healthz") {
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    return res.end("ok");
  }

  if (req.method === "GET" && (pathname === "/" || pathname === "/index.html")) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(fs.readFileSync(path.join(__dirname, "public", "index.html")));
  }

  if (req.method === "GET" && pathname === "/api/status") {
    return sendJson(res, 200, snapshot());
  }

  if (req.method === "POST" && pathname === "/api/start") {
    const body = await readJson(req);
    const urls = Array.isArray(body.urls) ? body.urls : [];
    // Keep duplicate URLs: each input box represents an independent monitor.
    const cleaned = urls.map(v => String(v).trim()).filter(Boolean);

    if (cleaned.length < 1 || cleaned.length > MAX_SITES) {
      return sendJson(res, 400, { error: "Enter between 1 and 5 website URLs." });
    }
    const invalid = cleaned.find(url => !validPublicUrl(url));
    if (invalid) {
      return sendJson(res, 400, { error: `Invalid or non-public URL: ${invalid}` });
    }
    start(cleaned);
    return sendJson(res, 200, { ok: true, state: snapshot() });
  }

  if (req.method === "POST" && pathname === "/api/stop") {
    stop();
    for (const site of sites.values()) site.lastStatus = "Monitoring stopped";
    log("Monitoring stopped");
    return sendJson(res, 200, { ok: true, state: snapshot() });
  }

  res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
  res.end("Not found");
}).listen(PORT, () => log(`Uptime monitor listening on port ${PORT}`));
