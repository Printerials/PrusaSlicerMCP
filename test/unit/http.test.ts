import assert from "node:assert/strict";
import { request } from "node:http";
import { after, before, describe, test } from "node:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { MCP_PATH, serveHttp, type HttpServing } from "../../src/http.ts";

/** A raw request, so the test controls Host and Origin itself. */
function raw(port: number, path: string, headers: Record<string, string>): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const req = request(
      { host: "127.0.0.1", port, path, method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers } },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => (text += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: text }));
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

describe("serveHttp", () => {
  let serving: HttpServing;
  let created = 0;

  before(async () => {
    serving = await serveHttp(
      () => {
        created++;
        const server = new McpServer({ name: "test", version: "0" }, { capabilities: { tools: {} } });
        server.registerTool("echo", { description: "Echo", inputSchema: z.object({ text: z.string() }) }, async ({ text }) => ({
          content: [{ type: "text", text }],
        }));
        return server;
      },
      { port: 0 },
    );
  });
  after(() => serving.close());

  test("serves several clients at once from one process", async () => {
    const url = new URL(`http://127.0.0.1:${serving.port}${MCP_PATH}`);
    const clients = [new Client({ name: "a", version: "0" }), new Client({ name: "b", version: "0" })];
    await Promise.all(clients.map((client) => client.connect(new StreamableHTTPClientTransport(url))));
    const results = await Promise.all(clients.map((client, i) => client.callTool({ name: "echo", arguments: { text: `hi ${i}` } })));
    assert.deepEqual(
      results.map((result) => (result.content as Array<{ text: string }>)[0]!.text),
      ["hi 0", "hi 1"],
    );
    assert.deepEqual((await clients[0]!.listTools()).tools.map((tool) => tool.name), ["echo"]);
    assert.ok(created >= 2);
    await Promise.all(clients.map((client) => client.close()));
  });

  test("refuses browsers: any Origin header", async () => {
    const result = await raw(serving.port, MCP_PATH, { origin: `http://localhost:${serving.port}` });
    assert.equal(result.status, 403);
  });

  test("refuses a Host that is not loopback (DNS rebinding)", async () => {
    const result = await raw(serving.port, MCP_PATH, { host: `evil.example:${serving.port}` });
    assert.equal(result.status, 403);
  });

  test("answers 404 outside the MCP endpoint", async () => {
    const result = await raw(serving.port, "/other", {});
    assert.equal(result.status, 404);
  });
});
