import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { TestingGateway } from '../websocket/testing.gateway';
import { CreateSessionDto } from './dto/create-session.dto';
import { AddActionDto } from './dto/add-action.dto';

@Injectable()
export class RecorderService {
  private readonly logger = new Logger(RecorderService.name);
  private activeSessions = new Set<string>();

  constructor(
    private prisma: PrismaService,
    private gateway: TestingGateway,
  ) {}

  async createSession(dto: CreateSessionDto, userId: string) {
    const workflow = await this.prisma.workflow.findUnique({ where: { id: dto.workflowId } });
    if (!workflow) throw new NotFoundException('Workflow not found');

    const session = await this.prisma.recordedSession.create({
      data: {
        name: dto.name,
        startUrl: dto.startUrl,
        workflowId: dto.workflowId,
        userId,
        status: 'recording',
        metadata: JSON.stringify({ userAgent: dto.userAgent || '', viewport: dto.viewport || {} }),
      },
      include: { workflow: true },
    });

    this.activeSessions.add(session.id);
    this.logger.log(`Recording session started: ${session.id}`);
    return session;
  }

  async addAction(sessionId: string, dto: AddActionDto) {
    const session = await this.prisma.recordedSession.findUnique({ where: { id: sessionId } });
    if (!session) throw new NotFoundException('Session not found');

    const count = await this.prisma.recordedAction.count({ where: { sessionId } });

    const SENSITIVE_FIELDS = ['password', 'pwd', 'secret', 'token', 'credit', 'card', 'cvv', 'ssn'];
    const isSensitive = dto.elementData
      ? SENSITIVE_FIELDS.some(f =>
          JSON.stringify(dto.elementData).toLowerCase().includes(f),
        )
      : false;

    const action = await this.prisma.recordedAction.create({
      data: {
        sessionId,
        sequence: count + 1,
        type: dto.type,
        timestamp: new Date(dto.timestamp),
        url: dto.url,
        pageTitle: dto.pageTitle,
        coordinates: dto.coordinates ? JSON.stringify(dto.coordinates) : null,
        inputValue: isSensitive ? '***MASKED***' : dto.inputValue,
        isSensitive,
        elementData: JSON.stringify(dto.elementData || {}),
        screenshot: dto.screenshot,
      },
    });

    this.gateway.emitRecordingAction(sessionId, action);
    return action;
  }

  async addNetworkLog(sessionId: string, log: any) {
    return this.prisma.networkLog.create({
      data: {
        sessionId,
        url: log.url,
        method: log.method,
        status: log.status,
        requestBody: log.requestBody ? JSON.stringify(log.requestBody) : null,
        responseBody: log.responseBody ? JSON.stringify(log.responseBody) : null,
        headers: JSON.stringify(log.headers || {}),
        duration: log.duration,
        timestamp: new Date(log.timestamp),
      },
    });
  }

  async addConsoleLog(sessionId: string, log: any) {
    return this.prisma.consoleLog.create({
      data: {
        sessionId,
        level: log.level,
        message: log.message,
        timestamp: new Date(log.timestamp),
      },
    });
  }

  async stopSession(sessionId: string) {
    const actions = await this.prisma.recordedAction.count({ where: { sessionId } });
    const firstAction = await this.prisma.recordedAction.findFirst({
      where: { sessionId },
      orderBy: { sequence: 'asc' },
    });
    const lastAction = await this.prisma.recordedAction.findFirst({
      where: { sessionId },
      orderBy: { sequence: 'desc' },
    });

    const duration = firstAction && lastAction
      ? Math.round((lastAction.timestamp.getTime() - firstAction.timestamp.getTime()) / 1000)
      : 0;

    const session = await this.prisma.recordedSession.update({
      where: { id: sessionId },
      data: { status: 'completed', duration },
      include: {
        actions: { orderBy: { sequence: 'asc' } },
        networkLogs: true,
        consoleLogs: true,
        workflow: true,
      },
    });

    this.activeSessions.delete(sessionId);
    this.logger.log(`Session completed: ${sessionId} (${actions} actions, ${duration}s)`);
    return session;
  }

  async getSession(sessionId: string) {
    const session = await this.prisma.recordedSession.findUnique({
      where: { id: sessionId },
      include: {
        actions: { orderBy: { sequence: 'asc' } },
        networkLogs: { orderBy: { timestamp: 'asc' } },
        consoleLogs: { orderBy: { timestamp: 'asc' } },
        workflow: true,
      },
    });
    if (!session) throw new NotFoundException('Session not found');
    return session;
  }

  async getSessions(workflowId: string) {
    return this.prisma.recordedSession.findMany({
      where: { workflowId },
      include: {
        _count: { select: { actions: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async deleteSession(sessionId: string) {
    await this.prisma.recordedSession.delete({ where: { id: sessionId } });
    return { message: 'Session deleted' };
  }
}
