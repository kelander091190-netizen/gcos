import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { loadConfig } from './config';

async function bootstrap(): Promise<void> {
  const config = loadConfig();
  const app = await NestFactory.create(AppModule, { bufferLogs: false });
  const logger = new Logger('Bootstrap');

  app.use(cookieParser());
  app.setGlobalPrefix(config.prefix);
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());

  const swagger = new DocumentBuilder()
    .setTitle('GCOS Core API (M1-A.1 engineering base)')
    .setDescription('Only health endpoints are enabled in M1-A.1. No business APIs.')
    .setVersion(config.version)
    // A3 history credential: Authorization: Bearer (S1-B security remediation).
    // Only the history endpoint opts in via @ApiBearerAuth('bearer'); all other
    // endpoints keep the sessionCookie scheme. No client secret is ever stored.
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'opaque', description: 'Quote history access credential (single-use, never persisted)' },
      'bearer',
    )
    .build();
  SwaggerModule.setup(`${config.prefix}/docs`, app, SwaggerModule.createDocument(app, swagger));

  await app.listen(config.port);
  logger.log(`API listening on port ${config.port} under /${config.prefix}`);
}

void bootstrap();
