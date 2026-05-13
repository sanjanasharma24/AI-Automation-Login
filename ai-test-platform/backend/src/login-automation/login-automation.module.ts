import { Module } from '@nestjs/common';
import { LoginAutomationController } from './login-automation.controller';
import { LoginAutomationService } from './login-automation.service';
import { WebsocketModule } from '../websocket/websocket.module';

@Module({
  imports: [WebsocketModule],
  controllers: [LoginAutomationController],
  providers: [LoginAutomationService],
  exports: [LoginAutomationService],
})
export class LoginAutomationModule {}
