import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { PrismaService } from './prisma.service';

@Injectable()
export class DefaultUserService implements OnModuleInit {
  private readonly logger = new Logger(DefaultUserService.name);

  constructor(private prisma: PrismaService) {}

  async onModuleInit() {
    await this.prisma.user.upsert({
      where: { id: 'default-user' },
      update: {},
      create: {
        id: 'default-user',
        email: 'admin@aitest.local',
        name: 'Admin',
        passwordHash: 'no-auth',
        role: 'admin',
      },
    });
    this.logger.log('Default user ready');
  }
}
