import { Injectable, NotFoundException, ForbiddenException, Logger } from '@nestjs/common';
import { PrismaService } from '../common/prisma.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { CreateEnvironmentDto } from './dto/create-environment.dto';

@Injectable()
export class ProjectsService {
  private readonly logger = new Logger(ProjectsService.name);

  constructor(private prisma: PrismaService) {}

  async create(dto: CreateProjectDto, userId: string) {
    const project = await this.prisma.project.create({
      data: { ...dto, ownerId: userId },
      include: { owner: { select: { id: true, name: true, email: true } } },
    });
    this.logger.log(`Project created: ${project.name} by user ${userId}`);
    return project;
  }

  async findAll(userId: string) {
    return this.prisma.project.findMany({
      where: { ownerId: userId },
      include: {
        _count: { select: { workflows: true } },
        environments: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: string, userId: string) {
    const project = await this.prisma.project.findUnique({
      where: { id },
      include: {
        owner: { select: { id: true, name: true, email: true } },
        workflows: {
          include: { _count: { select: { sessions: true, testSuites: true } } },
          orderBy: { createdAt: 'desc' },
        },
        environments: true,
      },
    });
    if (!project) throw new NotFoundException('Project not found');
    if (project.ownerId !== userId) throw new ForbiddenException();
    return project;
  }

  async update(id: string, dto: UpdateProjectDto, userId: string) {
    await this.findOne(id, userId);
    return this.prisma.project.update({
      where: { id },
      data: dto,
    });
  }

  async remove(id: string, userId: string) {
    await this.findOne(id, userId);
    await this.prisma.project.delete({ where: { id } });
    return { message: 'Project deleted' };
  }

  async createWorkflow(projectId: string, data: any, userId: string) {
    await this.findOne(projectId, userId);
    return this.prisma.workflow.create({
      data: { ...data, projectId },
    });
  }

  async getWorkflows(projectId: string, userId: string) {
    await this.findOne(projectId, userId);
    return this.prisma.workflow.findMany({
      where: { projectId },
      include: {
        _count: { select: { sessions: true, testSuites: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createEnvironment(projectId: string, dto: CreateEnvironmentDto, userId: string) {
    await this.findOne(projectId, userId);
    return this.prisma.environment.create({
      data: { ...dto, projectId, variables: JSON.stringify(dto.variables || {}) },
    });
  }

  async getEnvironments(projectId: string, userId: string) {
    await this.findOne(projectId, userId);
    return this.prisma.environment.findMany({
      where: { projectId },
    });
  }
}
