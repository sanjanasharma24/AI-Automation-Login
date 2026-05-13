import { Module } from '@nestjs/common';
import { ExecutionController } from './execution.controller';
import { ExecutionService } from './execution.service';
import { ScriptFromRecordingService } from './script-from-recording.service';
import { WebsocketModule } from '../websocket/websocket.module';

@Module({
  imports: [WebsocketModule],
  controllers: [ExecutionController],
  providers: [ExecutionService, ScriptFromRecordingService],
  exports: [ExecutionService, ScriptFromRecordingService],
})
export class ExecutionModule {}
