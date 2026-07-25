import type { Response } from "express";

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  return Object.fromEntries(
    cookieHeader
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const [name, ...rest] = part.split("=");
        return [name, decodeURIComponent(rest.join("="))];
      })
      .filter(([name]) => Boolean(name))
  );
}

export function setHttpOnlyCookie(
  response: Response,
  name: string,
  value: string,
  options: { maxAgeSeconds: number; secure: boolean }
) {
  response.cookie(name, value, {
    httpOnly: true,
    secure: options.secure,
    sameSite: "lax",
    maxAge: options.maxAgeSeconds * 1000,
    path: "/"
  });
}

export function clearCookie(response: Response, name: string, secure: boolean) {
  response.cookie(name, "", {
    httpOnly: true,
    secure,
    sameSite: "lax",
    maxAge: 0,
    path: "/"
  });
}
