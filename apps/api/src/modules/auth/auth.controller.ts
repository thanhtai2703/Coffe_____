import { Body, Controller, Get, Post, Req, Res, UseGuards } from "@nestjs/common";
import type { Request, Response } from "express";
import type { AuthUser } from "@rangxay/contracts";
import { CurrentUser } from "../../common/decorators/current-user.js";
import { AuthGuard } from "../../common/guards/auth.guard.js";
import { AuthService } from "./auth.service.js";

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post("register")
  register(@Body() body: unknown, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return this.auth.register(body, request, response);
  }

  @Post("login")
  login(@Body() body: unknown, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return this.auth.login(body, request, response);
  }

  @Post("refresh")
  refresh(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return this.auth.refresh(request, response);
  }

  @Post("logout")
  logout(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return this.auth.logout(request, response);
  }

  @Get("me")
  @UseGuards(AuthGuard)
  me(@CurrentUser() user: AuthUser | undefined) {
    return this.auth.me(user);
  }

  @Post("forgot-password")
  forgotPassword() {
    return { accepted: true };
  }

  @Post("reset-password")
  resetPassword() {
    return { accepted: true };
  }
}
