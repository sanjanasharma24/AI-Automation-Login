import { Module } from '@nestjs/common';
import { RecorderController } from './recorder.controller';
import { RecorderService } from './recorder.service';
import { BrowserRecorderService } from './browser-recorder.service';
import { WebsocketModule } from '../websocket/websocket.module';
import { ExecutionModule } from '../execution/execution.module';

@Module({
  imports: [WebsocketModule, ExecutionModule],
  controllers: [RecorderController],
  providers: [RecorderService, BrowserRecorderService],
  exports: [RecorderService, BrowserRecorderService],
})
export class RecorderModule {}
