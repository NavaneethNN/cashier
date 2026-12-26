// Web Push without a library: payload encryption (RFC 8291, aes128gcm) and VAPID auth (RFC 8292).
// Copied from Qros (packages/core/web-push.ts) for QR order alerts to staff browsers.
import { createECDH, createHmac, createPrivateKey, createCipheriv, randomBytes, sign } from "node:crypto";

export interface PushTarget {
  endpoint: string;
  p256dh: string; // browser's public key, base64url
  auth: string; // browser's auth secret, base64url
}

export interface Vapid {
  publicKey: string; // base64url, uncompressed P-256 point
  privateKey: string; // base64url, 32 bytes
  subject: string; // mailto: or https: contact for the push service
}

const b64 = (s: string) => Buffer.from(s, "base64url");
const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const hmac = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();
// HKDF with a single output block (all lengths here are <= 32 bytes).
const hkdf = (salt: Buffer, ikm: Buffer, info: Buffer, len: number) => hmac(hmac(salt, ikm), Buffer.concat([info, Buffer.from([1])])).subarray(0, len);

/** Encrypts a payload for one browser. `serverKey` and `salt` are only passed by tests. */
export function encryptPayload(target: Pick<PushTarget, "p256dh" | "auth">, payload: string, serverKey?: Buffer, salt = randomBytes(16)) {
  const ecdh = createECDH("prime256v1");
  if (serverKey) ecdh.setPrivateKey(serverKey);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const uaPublic = b64(target.p256dh);
  const shared = ecdh.computeSecret(uaPublic);

  const ikm = hkdf(b64(target.auth), shared, Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]), 32);
  const cek = hkdf(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdf(salt, ikm, Buffer.from("Content-Encoding: nonce\0"), 12);

  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  // One record: the payload, then the 0x02 "last record" delimiter.
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

/** `Authorization` header value for a push service, valid for 12 hours. */
export function vapidAuth(endpoint: string, vapid: Vapid, now = Date.now()) {
  const pub = b64(vapid.publicKey);
  const key = createPrivateKey({
    format: "jwk",
    key: { kty: "EC", crv: "P-256", d: vapid.privateKey, x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33).toString("base64url") },
  });
  const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: vapid.subject })}`;
  const signature = sign("sha256", Buffer.from(unsigned), { key, dsaEncoding: "ieee-p1363" }).toString("base64url");
  return `vapid t=${unsigned}.${signature}, k=${vapid.publicKey}`;
}

/** A new VAPID key pair, for setting up an environment. */
export function generateVapidKeys() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return { publicKey: ecdh.getPublicKey().toString("base64url"), privateKey: ecdh.getPrivateKey().toString("base64url") };
}

/** Sends one push. Returns the push service's HTTP status (201 ok, 404/410 subscription gone). */
export async function sendPush(target: PushTarget, payload: string, vapid: Vapid, ttlSeconds = 3600) {
  const res = await fetch(target.endpoint, {
    method: "POST",
    headers: {
      authorization: vapidAuth(target.endpoint, vapid),
      "content-encoding": "aes128gcm",
      "content-type": "application/octet-stream",
      ttl: String(ttlSeconds),
      urgency: "high",
    },
    body: encryptPayload(target, payload),
    signal: AbortSignal.timeout(10_000),
  });
  return res.status;
}
