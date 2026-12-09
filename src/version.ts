/** Keep in step with package.json. */
export const VERSION = "0.1.0";

/**
 * The runtime the server runs on, for slicer_status and bug reports. Bun reports a Node version
 * of its own as well (26.3.0 in Bun 1.4.5), so it is asked for first.
 */
export const RUNTIME = process.versions.bun ? `Bun ${process.versions.bun}` : `Node.js ${process.versions.node}`;
