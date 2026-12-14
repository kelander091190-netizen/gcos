import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { trustProxySetting } from './common/rate-limit/rate-limit-rule';
import { securityHeaders } from './common/security-headers';
import { loadConfig } from './config';

async function bootstrap(): Promise<void> {
  const config = loadConfig();
  // rawBody is required for Provider webhook signature verification. The
  // Provider adapter still fails closed until an explicit signing mode and
  // sandbox secret are configured; no payload is trusted as authority.
  const app = await NestFactory.create(AppModule, { bufferLogs: false, rawBody: true });
  const logger = new Logger('Bootstrap');

  app.use(securityHeaders);
  app.use(cookieParser());
  // IP-based rate limits trust proxy headers only when explicitly configured.
  app.getHttpAdapter().getInstance().set('trust proxy', trustProxySetting());
  app.setGlobalPrefix(config.prefix);
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());

  const swagger = new DocumentBuilder()
    .setTitle('GCOS Core API')
    .setDescription(
      'GCOS v2.2 core API: platform operations, internal ops outbox, identity, ' +
        'orders, payments intake and financial observation. No real provider funds ' +
        'flow or external notification delivery is enabled by this specification.',
    )
    .setVersion(config.version)
    // A3 history credential: Authorization: Bearer (S1-B security remediation).
    // Only the history endpoint opts in via @ApiBearerAuth('bearer'); all other
    // endpoints keep the sessionCookie scheme. No client secret is ever stored.
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'opaque',
        description: 'Quote history access credential (single-use, never persisted)',
      },
      'bearer',
    )
    .build();
  SwaggerModule.setup(`${config.prefix}/docs`, app, SwaggerModule.createDocument(app, swagger));

  await app.listen(config.port);
  logger.log(`API listening on port ${config.port} under /${config.prefix}`);
}

void bootstrap();
