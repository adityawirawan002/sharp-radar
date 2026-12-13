#!/usr/bin/env node
/**
 * Local preview server for the built Worker. Not part of the production bundle.
 *   SIGNING_SECRET=dev node scripts/serve.mjs
 */
import http from "node:http";
import worker from "../dist/worker.mjs";

const port = Number(process.env.PORT || 8787);
const env = {
  SIGNING_SECRET: process.env.SIGNING_SECRET || "dev-only-sharp-secret-change-me",
  PUBLIC_BASE_URL: `http://localhost:${port}`,
  TRADE_PAGES: process.env.TRADE_PAGES || "3",
  MARKET_PAGES: process.env.MARKET_PAGES || "1",
  SNAPSHOT_TTL_SECONDS: process.env.SNAPSHOT_TTL_SECONDS || "25"
};

const server = http.createServer(async (req, res) => {
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const request = new Request(`http://localhost:${port}${req.url}`, {
      method: req.method,
      headers: req.headers,
      body: body && body.length ? body : undefined
    });
    const response = await worker.fetch(request, env, { waitUntil() {} });
    const headers = Object.fromEntries(response.headers.entries());
    res.writeHead(response.status, headers);
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    res.end(`local preview error: ${error?.message || error}`);
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Sharp preview: http://127.0.0.1:${port}`);
});
