#!/usr/bin/env node
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { SlicerContext } from "./context.ts";
import { DEFAULT_HTTP_PORT, MCP_PATH, serveHttp } from "./http.ts";
import { PrinterialsAccount } from "./printerials/account.ts";
import { createServer } from "./server.ts";

const slicer = new SlicerContext();
const account = new PrinterialsAccount();
const factory = () => createServer(slicer, account);
const onerror = (error: Error) => console.error("[prusaslicer-mcp]", error);

const port = httpPort(process.argv.slice(2));
if (port === null) {
  serveStdio(factory, { onerror });
} else {
  const serving = await serveHttp(factory, { port, onerror });
  console.error(`[prusaslicer-mcp] serving http://127.0.0.1:${serving.port}${MCP_PATH}`);
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => void serving.close().finally(() => process.exit(0)));
  }
}

/** `--http` serves Streamable HTTP on 127.0.0.1 (port 3850, or `--port <n>`); without it, stdio. */
function httpPort(args: string[]): number | null {
  if (!args.includes("--http")) return null;
  const index = args.indexOf("--port");
  if (index === -1) return DEFAULT_HTTP_PORT;
  const port = Number(args[index + 1]);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`[prusaslicer-mcp] --port needs a port number (0-65535), got ${args[index + 1] ?? "nothing"}.`);
    process.exit(2);
  }
  return port;
}
