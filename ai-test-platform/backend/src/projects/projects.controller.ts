import { Controller, Get, Post, Put, Delete, Body, Param } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { ProjectsService } from './projects.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { CreateEnvironmentDto } from './dto/create-environment.dto';

const DEFAULT_USER_ID = 'default-user';

@ApiTags('Projects')
@Controller('projects')
export class ProjectsController {
  constructor(private projectsService: ProjectsService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new project' })
  create(@Body() dto: CreateProjectDto) {
    return this.projectsService.create(dto, DEFAULT_USER_ID);
  }

  @Get()
  @ApiOperation({ summary: 'List all projects' })
  findAll() {
    return this.projectsService.findAll(DEFAULT_USER_ID);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get project details' })
  findOne(@Param('id') id: string) {
    return this.projectsService.findOne(id, DEFAULT_USER_ID);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update project' })
  update(@Param('id') id: string, @Body() dto: UpdateProjectDto) {
    return this.projectsService.update(id, dto, DEFAULT_USER_ID);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete project' })
  remove(@Param('id') id: string) {
    return this.projectsService.remove(id, DEFAULT_USER_ID);
  }

  @Post(':id/workflows')
  @ApiOperation({ summary: 'Create workflow in project' })
  createWorkflow(@Param('id') id: string, @Body() body: any) {
    return this.projectsService.createWorkflow(id, body, DEFAULT_USER_ID);
  }

  @Get(':id/workflows')
  @ApiOperation({ summary: 'Get project workflows' })
  getWorkflows(@Param('id') id: string) {
    return this.projectsService.getWorkflows(id, DEFAULT_USER_ID);
  }

  @Post(':id/environments')
  @ApiOperation({ summary: 'Create environment' })
  createEnvironment(@Param('id') id: string, @Body() dto: CreateEnvironmentDto) {
    return this.projectsService.createEnvironment(id, dto, DEFAULT_USER_ID);
  }

  @Get(':id/environments')
  @ApiOperation({ summary: 'Get project environments' })
  getEnvironments(@Param('id') id: string) {
    return this.projectsService.getEnvironments(id, DEFAULT_USER_ID);
  }
}
