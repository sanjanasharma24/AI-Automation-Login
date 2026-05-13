import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { DefaultUserService } from './default-user.service';

@Global()
@Module({
  providers: [PrismaService, DefaultUserService],
  exports: [PrismaService],
})
export class PrismaModule {}
