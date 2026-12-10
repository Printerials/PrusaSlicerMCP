/**
 * Streamable HTTP on the loopback address, so several clients share one process and with it one
 * slicer context, one set of caches and one slice queue.
 *
 * Requests need a loopback Host header and no Origin header. MCP clients send no Origin and
 * browsers always do, so web pages cannot reach the server.
 */
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { createMcpHandler, localhostAllowedHostnames, validateHostHeader, type McpServerFactory } from "@modelcontextprotocol/server";

export const DEFAULT_HTTP_PORT = 3850;
export const MCP_PATH = "/mcp";
const LOOPBACK = "127.0.0.1";

export interface HttpServing {
  /** The port listened on; differs from the requested one only when that was 0. */
  port: number;
  close(): Promise<void>;
}

export async function serveHttp(factory: McpServerFactory, options: { port: number; onerror?: (error: Error) => void }): Promise<HttpServing> {
  const report = (error: unknown) => options.onerror?.(error instanceof Error ? error : new Error(String(error)));
  const handler = createMcpHandler(factory, { onerror: options.onerror });
  const hostnames = localhostAllowedHostnames();

  async function serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const host = validateHostHeader(req.headers.host, hostnames);
    if (!host.ok) return refuse(res, 403, host.message);
    if (req.headers.origin !== undefined) return refuse(res, 403, "Requests from browsers are not served.");
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
    if (url.pathname !== MCP_PATH) return refuse(res, 404, `Not found. The MCP endpoint is ${MCP_PATH}.`);

    const aborter = new AbortController();
    res.on("close", () => {
      if (!res.writableFinished) aborter.abort();
    });
    const response = await handler.fetch(toRequest(req, url, aborter.signal));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (!response.body) {
      res.end();
      return;
    }
    // An SSE stream ends early when the client goes away; that is not an error of the server.
    await pipeline(Readable.fromWeb(response.body as unknown as NodeReadableStream), res).catch((error: { code?: string }) => {
      if (error?.code !== "ERR_STREAM_PREMATURE_CLOSE") report(error);
    });
  }

  const server = createHttpServer((req, res) => {
    serve(req, res).catch((error: unknown) => {
      report(error);
      if (!res.headersSent) res.writeHead(500).end();
      else res.destroy();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, LOOPBACK, () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address();
  return {
    port: typeof address === "object" && address ? address.port : options.port,
    close: async () => {
      await handler.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function refuse(res: ServerResponse, status: number, message: string): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }));
}

function toRequest(req: IncomingMessage, url: URL, signal: AbortSignal): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) for (const item of value) headers.append(name, item);
    else if (value !== undefined) headers.set(name, value);
  }
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : (Readable.toWeb(req) as unknown as ReadableStream<Uint8Array>);
  return new Request(url, { method: req.method, headers, body, signal, duplex: "half" });
}
