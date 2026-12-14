import {
  Controller,
  Post,
  Body,
  Request,
  Res,
  Query,
  HttpCode,
  HttpStatus,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { RateLimit, RateLimitGuard } from '../../common/guards/rate-limit.guard';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuthService, IssuedSession } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { VerifyLoginCodeDto, ResendLoginCodeDto } from './dto/login-code.dto';
import { REFRESH_COOKIE, clearAuthCookies, readCookie, setAuthCookies } from './auth-cookies';
import { assertSystemActive } from '../../common/system-lock';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  /**
   * Sets the httpOnly cookies. Browsers get only the user in the body (QA NEW-7): a token in
   * a JSON body is readable by page scripts, which defeats the httpOnly cookie.
   * Native clients that cannot keep cookies opt in with `X-Auth-Transport: bearer`.
   */
  private withCookies(req: any, res: Response, session: IssuedSession) {
    setAuthCookies(res, session.accessToken, session.refreshToken);
    const transport = String(req?.headers?.['x-auth-transport'] || '').toLowerCase();
    if (transport === 'bearer') return session;
    const { accessToken: _a, refreshToken: _r, ...rest } = session;
    return rest;
  }

  @Post('login')
  // One address trying many accounts (the per-account lockout does not stop that).
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'login', limit: 30, windowSec: 600 })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Login: check password, issue session (or email code if ENABLE_LOGIN_CODE=true)' })
  async login(@Request() req, @Body() loginDto: LoginDto, @Res({ passthrough: true }) res: Response) {
    assertSystemActive();
    const user = await this.authService.validateUser(loginDto.email, loginDto.password);
    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }
    // An address that is not verified yet is verified with the same emailed 6-digit code.
    const requireCode = process.env.ENABLE_LOGIN_CODE === 'true' || this.authService.needsEmailVerification(user);
    if (!requireCode) {
      await this.authService.markLoggedIn(user.id);
      const session = await this.authService.login(user);
      return this.withCookies(req, res, session);
    }
    return this.authService.startLogin(user);
  }

  @Post('login/verify-code')
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'login-code', limit: 30, windowSec: 600 })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Login step 2: verify the emailed code and start the session' })
  async verifyLoginCode(@Request() req, @Body() body: VerifyLoginCodeDto, @Res({ passthrough: true }) res: Response) {
    assertSystemActive();
    const session = await this.authService.verifyLoginCode(body.challengeToken, body.code);
    return this.withCookies(req, res, session);
  }

  @Post('login/resend-code')
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'login-resend', limit: 10, windowSec: 600 })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Send a new login code' })
  async resendLoginCode(@Body() body: ResendLoginCodeDto) {
    return this.authService.resendLoginCode(body.challengeToken);
  }

  @Post('register')
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'register', limit: 10, windowSec: 3600 }, { name: 'register-mail', limit: 5, windowSec: 3600, by: 'email' })
  @ApiOperation({ summary: 'User registration (sends an email verification link)' })
  async register(@Body() registerDto: RegisterDto, @Query('redirect') redirect?: string) {
    return this.authService.register(registerDto, redirect);
  }

  @Post('resend-verification')
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'resend-verify', limit: 10, windowSec: 900 }, { name: 'resend-verify-mail', limit: 3, windowSec: 900, by: 'email' })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Send a new email verification link' })
  async resendVerification(@Body() body: { email: string; redirect?: string }) {
    return this.authService.resendVerification(body?.email, body?.redirect);
  }

  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify email with the token from the emailed link' })
  async verifyEmail(@Body() body: { token: string }) {
    return this.authService.verifyEmail(body?.token);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Refresh access token (refresh cookie or body)' })
  async refresh(
    @Request() req,
    @Body('refreshToken') bodyToken: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    assertSystemActive();
    const refreshToken = bodyToken || readCookie(req, REFRESH_COOKIE);
    try {
      const session = await this.authService.refreshToken(refreshToken);
      return this.withCookies(req, res, session);
    } catch (err) {
      clearAuthCookies(res);
      throw err;
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'User logout (works with an expired access token too)' })
  async logout(@Request() req, @Body('refreshToken') bodyToken: string, @Res({ passthrough: true }) res: Response) {
    const refreshToken = bodyToken || readCookie(req, REFRESH_COOKIE);
    if (refreshToken) {
      await this.authService.logoutByRefreshToken(refreshToken);
    }
    clearAuthCookies(res);
    return { message: 'Logged out successfully' };
  }

  @Post('forget-password')
  // Per address, and per mailbox: nobody's inbox can be flooded with reset emails.
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'forgot', limit: 10, windowSec: 900 }, { name: 'forgot-mail', limit: 3, windowSec: 900, by: 'email' })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Request password reset email (alias)' })
  async forgetPassword(@Body() body: { email: string }) {
    return this.authService.forgotPassword(body.email);
  }

  @Post('forgot-password')
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'forgot', limit: 10, windowSec: 900 }, { name: 'forgot-mail', limit: 3, windowSec: 900, by: 'email' })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Request password reset email' })
  async forgotPassword(@Body() body: { email: string }) {
    return this.authService.forgotPassword(body.email);
  }

  @Post('renew-setup-link')
  @UseGuards(RateLimitGuard)
  @RateLimit({ name: 'renew-setup', limit: 10, windowSec: 900 })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Email a new "Set your password" link in place of an expired one' })
  async renewSetupLink(@Body() body: { token: string }) {
    return this.authService.renewSetupLink(body?.token);
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reset or set password using the emailed token' })
  async resetPassword(@Body() body: { password: string; resetToken?: string; token?: string }) {
    const token = body.resetToken || body.token;
    return this.authService.resetPassword(body.password, token!);
  }
}
