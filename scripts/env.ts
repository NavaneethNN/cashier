import { config } from "dotenv";

// .env.local (developer overrides) wins over .env; real env vars win over both.
config({ path: [".env.local", ".env"], quiet: true });

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}
