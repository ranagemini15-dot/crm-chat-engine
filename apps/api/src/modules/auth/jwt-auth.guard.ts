import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { RequestWithTenant } from '../../common/tenant-context.middleware';

export interface JwtUserPayload {
  sub: string;
  tenantId: string;
  email: string;
  role: string;
}

export interface AuthenticatedRequest extends RequestWithTenant {
  user?: JwtUserPayload;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authHeader = req.header('authorization');

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Sesi Anda telah berakhir. Silakan masuk kembali.');
    }

    const token = authHeader.slice(7).trim();
    try {
      const payload = await this.jwtService.verifyAsync<JwtUserPayload>(token, {
        secret: this.configService.get<string>('JWT_SECRET', 'change_me_jwt_secret_dev_only'),
      });

      req.user = payload;
      req.tenantId = payload.tenantId;
      return true;
    } catch {
      throw new UnauthorizedException('Token autentikasi tidak valid atau kedaluwarsa.');
    }
  }
}
