import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { isSystemSuspended } from './common/system-lock';

@ApiTags('Health')
@Controller()
export class AppController {
  @Get()
  @ApiOperation({ summary: 'Health check endpoint' })
  getHealth(): object {
    return {
      status: 'ok',
      message: 'Medical Aesthetics Platform API is running',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('health')
  @ApiOperation({ summary: 'Health check endpoint' })
  checkHealth(): object {
    return this.getHealth();
  }

  @Get('system/status')
  @ApiOperation({ summary: 'Public system availability status (for the client app)' })
  getSystemStatus(): object {
    const suspended = isSystemSuspended();
    return {
      active: !suspended,
      message: suspended
        ? 'Please contact support to restore access to your account.'
        : null,
    };
  }

  @Get('version')
  @ApiOperation({ summary: 'Get API version' })
  getVersion(): object {
    return {
      version: '1.0.0',
      name: 'Medical Aesthetics Platform API',
    };
  }
}