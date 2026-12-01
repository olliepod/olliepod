// Phase 0 probe: send one Whatnot Seller API request and log it.
//
//   npx tsx scripts/whatnot-probe.mts GET /users/me
//   npx tsx scripts/whatnot-probe.mts POST /products path/to/body.json
//
// Token: WHATNOT_API_TOKEN if set. In the "OlliePod" cloud environment the
// network proxy injects the real token for api.whatnot.com, so a placeholder
// is sent instead and the real value never touches this process.
// Each call is appended as JSON to $PROBE_LOG (default .probe-logs/probe.jsonl,
// git-ignored). The Authorization header is never logged.
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { WhatnotClient, type HttpMethod } from "../src/lib/whatnot/client";

const [methodArg, path, bodyFile] = process.argv.slice(2);
const method = (methodArg ?? "").toUpperCase() as HttpMethod;
if (!["GET", "POST", "PATCH", "DELETE"].includes(method) || !path) {
  console.error("usage: whatnot-probe.ts <GET|POST|PATCH|DELETE> <path> [body.json]");
  process.exit(2);
}

const token = process.env.WHATNOT_API_TOKEN || "wn_pat_tk_placeholder_replaced_by_proxy";
const client = new WhatnotClient({ token, maxRetries: 2 });
const body = bodyFile ? JSON.parse(readFileSync(bodyFile, "utf8")) : undefined;

const started = new Date().toISOString();
const res = await client.raw(method, path, body);
const entry = { at: started, request: { method, path, body }, response: res };

const logPath = process.env.PROBE_LOG ?? ".probe-logs/probe.jsonl";
mkdirSync(dirname(logPath), { recursive: true });
appendFileSync(logPath, JSON.stringify(entry) + "\n");
console.log(JSON.stringify(entry, null, 2));
process.exit(res.ok ? 0 : 1);
