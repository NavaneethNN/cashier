import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { config } from "dotenv";

/** The repository root: the nearest folder up from where the command runs that has turbo.json. */
function repoRoot(): string {
  for (let dir = process.cwd(); ; dir = dirname(dir)) {
    if (existsSync(join(dir, "turbo.json"))) return dir;
    if (dir === dirname(dir)) return process.cwd();
  }
}

// One set of env files at the repository root serves every app and script.
// .env.local (developer overrides) wins over .env; real env vars win over both.
const root = repoRoot();
config({ path: [join(root, ".env.local"), join(root, ".env")], quiet: true });

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}
