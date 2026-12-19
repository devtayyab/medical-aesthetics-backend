import { Strategy } from 'passport-local';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthService } from '../auth.service';

@Injectable()
export class LocalStrategy extends PassportStrategy(Strategy) {
  constructor(private authService: AuthService) {
    super({
      usernameField: 'email',
    });
  }

  async validate(email: string, password: string): Promise<any> {
    const user = await this.authService.validateUser(email, password);
    if (!user) {
      // One message for an unknown email and for a wrong password (never reveals which).
      throw new UnauthorizedException({ statusCode: 401, code: 'INVALID_CREDENTIALS', message: 'Wrong email or password.' });
    }
    return user;
  }
}