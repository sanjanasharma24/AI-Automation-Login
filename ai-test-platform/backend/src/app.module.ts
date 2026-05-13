import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ProjectsModule } from './projects/projects.module';
import { RecorderModule } from './recorder/recorder.module';
import { AiModule } from './ai/ai.module';
import { ExecutionModule } from './execution/execution.module';
import { ReportingModule } from './reporting/reporting.module';
import { QueueModule } from './queue/queue.module';
import { WebsocketModule } from './websocket/websocket.module';
import { PrismaModule } from './common/prisma.module';
import { LoginAutomationModule } from './login-automation/login-automation.module';
import { PageAnalyzerModule } from './page-analyzer/page-analyzer.module';
import appConfig from './common/config';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [appConfig],
      envFilePath: '.env',
    }),
    PrismaModule,
    WebsocketModule,
    QueueModule,
    ProjectsModule,
    RecorderModule,
    AiModule,
    ExecutionModule,
    ReportingModule,
    LoginAutomationModule,
    PageAnalyzerModule,
  ],
})
export class AppModule {}
