/**
 * How the integration tests start the server: from source, with the runtime the tests run on, or
 * with the one PRUSASLICER_MCP_TEST_RUNTIME names (`bun`, or a path to it). Node's test runner
 * stays in charge either way; only the server process changes runtime.
 */
import { join } from "node:path";

const runtime = process.env.PRUSASLICER_MCP_TEST_RUNTIME;
const entry = join(import.meta.dirname, "..", "..", "src", "index.ts");

export function serverCommand(): { command: string; args: string[] } {
  return { command: runtime || process.execPath, args: [entry] };
}

/** What slicer_status must report as server.runtime, so a run meant for Bun cannot quietly test Node. */
export const SERVER_RUNTIME = runtime || process.versions.bun ? /^Bun \d/ : /^Node\.js \d/;
