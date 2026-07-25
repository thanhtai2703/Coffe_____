import { createHash, randomBytes } from "node:crypto";
import { Injectable } from "@nestjs/common";
import type { Request, Response } from "express";
import {
  AuthResponse,
  ErrorCode,
  loginSchema,
  registerSchema,
  type AuthUser,
  type LoginInput,
  type RegisterInput
} from "@rangxay/contracts";
import { ulid } from "ulid";
import { signAccessToken } from "../../lib/access-token.js";
import { DomainError } from "../../lib/domain-error.js";
import { clearCookie, parseCookies, setHttpOnlyCookie } from "../../lib/http.js";
import { hashPassword, verifyPassword } from "../../lib/password.js";
import { classifyRefreshToken } from "../../lib/refresh-token-policy.js";
import { env } from "../../config/env.js";
import { AuthRepository } from "./auth.repository.js";

const REFRESH_COOKIE = "refresh_token";
const REFRESH_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

@Injectable()
export class AuthService {
  constructor(private readonly auth: AuthRepository) {}

  async register(body: unknown, request: Request, response: Response): Promise<AuthResponse> {
    const input = registerSchema.parse(body) satisfies RegisterInput;
    const email = input.email.toLowerCase();
    const existing = await this.auth.findUserByEmail(email);
    if (existing) {
      throw new DomainError(ErrorCode.CONFLICT, "Email is already registered", { email }, 409);
    }

    const user = await this.auth.createUser({
      id: id("usr"),
      email,
      passwordHash: await hashPassword(input.password),
      name: input.name
    });
    if (!user) throw new DomainError(ErrorCode.CONFLICT, "Could not create user", undefined, 409);
    return this.issueSession(user, request, response);
  }

  async login(body: unknown, request: Request, response: Response): Promise<AuthResponse> {
    const input = loginSchema.parse(body) satisfies LoginInput;
    const user = await this.auth.findUserByEmail(input.email.toLowerCase());
    if (!user || !(await verifyPassword(input.password, user.password_hash))) {
      throw new DomainError(ErrorCode.UNAUTHENTICATED, "Email or password is incorrect", undefined, 401);
    }

    return this.issueSession(toAuthUser(user), request, response);
  }

  async refresh(request: Request, response: Response): Promise<AuthResponse> {
    const refreshToken = parseCookies(request.headers.cookie).refresh_token;
    if (!refreshToken) {
      throw new DomainError(ErrorCode.UNAUTHENTICATED, "Refresh token is missing", undefined, 401);
    }

    const row = await this.auth.findRefreshTokenByHash(hashRefreshToken(refreshToken));
    const decision = classifyRefreshToken(
      row
        ? {
            expiresAt: row.expires_at,
            revokedAt: row.revoked_at,
            usedAt: row.used_at
          }
        : undefined
    );

    if (!row || decision === "missing" || decision === "invalid") {
      clearCookie(response, REFRESH_COOKIE, env.COOKIE_SECURE);
      throw new DomainError(ErrorCode.UNAUTHENTICATED, "Refresh token is invalid", undefined, 401);
    }

    if (decision === "reuse") {
      await this.auth.revokeRefreshFamily(row.family_id);
      clearCookie(response, REFRESH_COOKIE, env.COOKIE_SECURE);
      throw new DomainError(ErrorCode.UNAUTHENTICATED, "Refresh token reuse detected", undefined, 401);
    }

    const newRefreshToken = randomToken();
    const expiresAt = refreshExpiry();
    await this.auth.rotateRefreshToken({
      oldTokenId: row.id,
      newTokenId: id("rft"),
      userId: row.user_id,
      tokenHash: hashRefreshToken(newRefreshToken),
      familyId: row.family_id,
      userAgent: request.headers["user-agent"],
      ip: request.ip,
      expiresAt
    });
    setRefreshCookie(response, newRefreshToken);

    const user = {
      id: row.user_id,
      email: row.email,
      name: row.name,
      role: row.role
    } satisfies AuthUser;
    return { accessToken: signAccessToken(user), user };
  }

  async logout(request: Request, response: Response) {
    const refreshToken = parseCookies(request.headers.cookie).refresh_token;
    if (refreshToken) await this.auth.revokeRefreshToken(hashRefreshToken(refreshToken));
    clearCookie(response, REFRESH_COOKIE, env.COOKIE_SECURE);
    return { ok: true };
  }

  me(user: AuthUser | undefined) {
    if (!user) throw new DomainError(ErrorCode.UNAUTHENTICATED, "Authentication required", undefined, 401);
    return user;
  }

  private async issueSession(user: AuthUser, request: Request, response: Response): Promise<AuthResponse> {
    const refreshToken = randomToken();
    await this.auth.insertRefreshToken({
      id: id("rft"),
      userId: user.id,
      tokenHash: hashRefreshToken(refreshToken),
      familyId: id("rtf"),
      userAgent: request.headers["user-agent"],
      ip: request.ip,
      expiresAt: refreshExpiry()
    });
    setRefreshCookie(response, refreshToken);
    return { accessToken: signAccessToken(user), user };
  }
}

function id(prefix: string) {
  return `${prefix}_${ulid().toLowerCase()}`;
}

function randomToken() {
  return randomBytes(32).toString("base64url");
}

function hashRefreshToken(token: string) {
  return createHash("sha256").update(token).digest("base64url");
}

function refreshExpiry() {
  return new Date(Date.now() + REFRESH_MAX_AGE_SECONDS * 1000);
}

function setRefreshCookie(response: Response, token: string) {
  setHttpOnlyCookie(response, REFRESH_COOKIE, token, {
    maxAgeSeconds: REFRESH_MAX_AGE_SECONDS,
    secure: env.COOKIE_SECURE
  });
}

function toAuthUser(user: { id: string; email: string; name: string; role: "customer" | "staff" | "owner" }) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role
  } satisfies AuthUser;
}
