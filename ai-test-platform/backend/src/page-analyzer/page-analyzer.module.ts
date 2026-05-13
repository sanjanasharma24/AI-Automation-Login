import { Module } from '@nestjs/common';
import { PageAnalyzerController } from './page-analyzer.controller';
import { PageAnalyzerService } from './page-analyzer.service';
import { WebsocketModule } from '../websocket/websocket.module';

@Module({
  imports: [WebsocketModule],
  controllers: [PageAnalyzerController],
  providers: [PageAnalyzerService],
  exports: [PageAnalyzerService],
})
export class PageAnalyzerModule {}
