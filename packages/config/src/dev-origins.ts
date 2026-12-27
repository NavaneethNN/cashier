import { networkInterfaces } from "node:os";

/**
 * This computer's own network addresses, for Next's `allowedDevOrigins`: lets a phone on the same
 * Wi-Fi use the development servers (http://<address>:3000 and :3001). Not used by production builds.
 */
export function devOrigins(): string[] {
  return Object.values(networkInterfaces()).flatMap((list) => (list ?? []).filter((a) => a.family === "IPv4" && !a.internal).map((a) => a.address));
}
