# Multi-Website Uptime Monitor

A small Node.js dashboard that checks up to five public websites you own or are authorized to monitor.

- Checks each supplied URL once every 60 seconds.
- Reports HTTP status, response time, successful checks, and failed checks.
- Does not click links, simulate visitors, or generate ad/affiliate traffic.
- Includes `/healthz` for Render health checks.
- Dashboard is unauthenticated; anyone with the public URL can start or stop monitoring. Do not use it for private URLs.

## Deploy on Render

The repository includes `render.yaml`. Commit `server.js` and `public/index.html` to your GitHub repository. Render should auto-deploy after the commit.
