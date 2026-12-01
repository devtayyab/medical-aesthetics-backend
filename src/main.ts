import { NestFactory, Reflector } from '@nestjs/core';
import { ValidationPipe, ClassSerializerInterceptor } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { allowedOrigins } from './common/utils/allowed-origins';
import { StripCredentialsInterceptor } from './common/interceptors/strip-credentials.interceptor';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });

  // AWS SNS delivers SES bounce/complaint notifications with Content-Type: text/plain; charset=UTF-8.
  // Collect text/plain bodies on the SNS webhook without depending on a top-level `express` import.
  app.use('/api/notifications/ses-webhook', (req: any, _res: any, next: any) => {
    const contentType = String(req.headers?.['content-type'] || '').toLowerCase();
    if (req.method === 'POST' && contentType.startsWith('text/plain') && !req.readableEnded) {
      const chunks: Buffer[] = [];
      let total = 0;
      req.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total <= 2 * 1024 * 1024) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
      });
      req.on('end', () => {
        const raw = Buffer.concat(chunks);
        req.rawBody = raw;
        req.body = raw.toString('utf8');
        next();
      });
      req.on('error', (err: any) => next(err));
      return;
    }
    next();
  });

  // The API sits behind nginx (containers on a private network): take the visitor's address from
  // X-Forwarded-For, trusting only private/loopback hops, so request limits count real visitors.
  (app.getHttpAdapter().getInstance() as any).set('trust proxy', 'loopback, linklocal, uniquelocal');

  if (process.env.NODE_ENV === 'production' && !process.env.AWS_SNS_SES_TOPIC_ARN) {
    console.warn('⚠️  AWS_SNS_SES_TOPIC_ARN is not set: bounce notifications are accepted from any SNS topic. Set it to the SES bounce topic.');
  }

  // Enforce @Exclude() on entities (passwordHash, refreshToken, etc.) in all responses.
  // StripCredentialsInterceptor is outermost, so it cleans the plain copies the serializer
  // produces, and also catches users that were spread into plain objects (lost @Exclude()).
  app.useGlobalInterceptors(
    new StripCredentialsInterceptor(),
    new ClassSerializerInterceptor(app.get(Reflector)),
  );

  // Security headers. The API serves uploaded images to the web app on another origin,
  // so resources must be loadable cross-origin; CSP is relaxed only for Swagger UI.
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https:'],
          imgSrc: ["'self'", 'data:', 'https:'],
          connectSrc: ["'self'"],
          frameAncestors: ["'none'"],
          objectSrc: ["'none'"],
        },
      },
    }),
  );

  // Enable CORS. Auth uses cookies, so origins must be an explicit allow-list
  // (reflecting any origin with credentials would let any site call the API as the user).
  const origins = allowedOrigins();
  app.enableCors({
    origin: (origin, callback) => {
      // Non-browser clients (curl, server-to-server, native apps) send no Origin header.
      if (!origin || origins.includes(origin.replace(/\/$/, ''))) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    credentials: true,
    allowedHeaders: 'Content-Type, Accept, Authorization, X-Auth-Transport',
  });

  // Set global prefix
  app.setGlobalPrefix('api', {
    exclude: ['health', '/'],
  });

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
      forbidNonWhitelisted: false, // Riverside: disabled strictly for compatibility during transition
    }),
  );

  // Swagger setup
  const config = new DocumentBuilder()
    .setTitle('Medical Aesthetics Platform API')
    .setDescription('Complete backend API for Medical Aesthetics Platform')
    .setVersion('1.0')
    .addBearerAuth()
    .addTag('Auth', 'Authentication endpoints')
    .addTag('Users', 'User management endpoints')
    .addTag('CRM', 'Lead and customer management')
    .addTag('Bookings', 'Appointment and availability management')
    .addTag('Tasks', 'Task management')
    .addTag('Loyalty', 'Loyalty program management')
    .addTag('Notifications', 'Notification system')
    .addTag('Admin', 'Administrative endpoints')
    .build();

  // The API map is a developer tool: not published on the live site unless explicitly switched on.
  if (process.env.NODE_ENV !== 'production' || process.env.SWAGGER_ENABLED === 'true') {
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = process.env.PORT || 3001;
  await app.listen(port);
  const baseUrl = process.env.API_BASE_URL || `http://localhost:${port}`;
  console.log(`🚀 Medical Aesthetics Platform API running on port ${port}`);
  console.log(`📚 API Documentation: ${baseUrl}/api/docs`);
}

bootstrap();