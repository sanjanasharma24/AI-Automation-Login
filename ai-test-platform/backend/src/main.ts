import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import helmet from 'helmet';
import * as path from 'path';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  app.use(helmet({ crossOriginEmbedderPolicy: false }));
  app.enableCors({ origin: '*' });

  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));

  app.setGlobalPrefix('api/v1');

  // Serve recorder script at /recorder-script/recorder.js
  app.useStaticAssets(path.join(process.cwd(), '..', 'recorder-script'), {
    prefix: '/recorder-script',
  });

  const config = new DocumentBuilder()
    .setTitle('AI Test Platform API')
    .setDescription('AI-Powered Autonomous Testing Platform')
    .setVersion('1.0')
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, config));

  const port = process.env.PORT || 3001;
  await app.listen(port);
  console.log(`Backend running  → http://localhost:${port}`);
  console.log(`API docs         → http://localhost:${port}/api/docs`);
  console.log(`Recorder script  → http://localhost:${port}/recorder-script/recorder.js`);
}

bootstrap();
