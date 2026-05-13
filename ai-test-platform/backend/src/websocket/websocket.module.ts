import { Module } from '@nestjs/common';
import { TestingGateway } from './testing.gateway';

@Module({
  providers: [TestingGateway],
  exports: [TestingGateway],
})
export class WebsocketModule {}
