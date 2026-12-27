/**
 * Encrypts the secrets QR ordering must keep (the Razorpay key secret and webhook secret, the
 * Web Push private key) with AES-256-GCM. Copied from Qros (packages/core/secret-box.ts).
 *
 * The key is QR_SECRET_KEY (32 random bytes, base64) when set, otherwise derived from AUTH_SECRET,
 * so no new setting is needed. Changing the key that was used means re-entering the Razorpay keys.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/** 32 bytes only this installation knows. */
export function secretKey(): Buffer {
  const own = process.env.QR_SECRET_KEY;
  if (own) {
    const k = Buffer.from(own, "base64");
    if (k.length !== 32) throw new Error("QR_SECRET_KEY must be 32 bytes, base64 encoded.");
    return k;
  }
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET must be set to at least 32 characters");
  return Buffer.from(hkdfSync("sha256", secret, "kg-cinemas-qr", "qr-secret-box", 32));
}

export function seal(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretKey(), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), body.toString("base64")].join(":");
}

export function open(sealed: string): string {
  const [version, iv, tag, body] = sealed.split(":");
  if (version !== "v1" || !iv || !tag || !body) throw new Error("Not a sealed secret.");
  const decipher = createDecipheriv("aes-256-gcm", secretKey(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(body, "base64")), decipher.final()]).toString("utf8");
}
