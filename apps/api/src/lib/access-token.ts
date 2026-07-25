import { createHmac, timingSafeEqual } from "node:crypto";
import type { AuthUser } from "@rangxay/contracts";
import { env } from "../config/env.js";

type AccessPayload = AuthUser & {
  sub: string;
  iat: number;
  exp: number;
};

export function signAccessToken(user: AuthUser, ttlSeconds = 15 * 60) {
  const now = Math.floor(Date.now() / 1000);
  const header = encode({ alg: "HS256", typ: "JWT" });
  const payload = encode({ ...user, sub: user.id, iat: now, exp: now + ttlSeconds });
  const signature = sign(`${header}.${payload}`);
  return `${header}.${payload}.${signature}`;
}

export function verifyAccessToken(token: string): AuthUser | undefined {
  const [header, payload, signature] = token.split(".");
  if (!header || !payload || !signature) return undefined;

  const expected = sign(`${header}.${payload}`);
  if (!safeEqual(signature, expected)) return undefined;

  const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as AccessPayload;
  if (!decoded.sub || decoded.exp < Math.floor(Date.now() / 1000)) return undefined;

  return {
    id: decoded.sub,
    email: decoded.email,
    name: decoded.name,
    role: decoded.role
  };
}

function encode(value: unknown) {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function sign(value: string) {
  return createHmac("sha256", env.JWT_SECRET).update(value).digest("base64url");
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
