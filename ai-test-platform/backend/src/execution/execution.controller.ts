import { Controller, Post, Get, Delete, Body, Param, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { ExecutionService } from './execution.service';
import { ScriptFromRecordingService } from './script-from-recording.service';

@ApiTags('Execution')
@Controller('executions')
export class ExecutionController {
  constructor(
    private executionService: ExecutionService,
    private scriptGen: ScriptFromRecordingService,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Execute a test suite' })
  createExecution(@Body() dto: any) {
    return this.executionService.createExecution(dto);
  }

  @Post('from-session/:sessionId')
  @ApiOperation({ summary: 'Execute directly from a recorded session (headed browser)' })
  @ApiQuery({ name: 'browser', required: false, enum: ['chromium', 'firefox', 'webkit'] })
  executeFromSession(
    @Param('sessionId') sessionId: string,
    @Query('browser') browser = 'chromium',
  ) {
    return this.executionService.executeFromSession(sessionId, browser);
  }

  @Get('script/:sessionId')
  @ApiOperation({ summary: 'Preview generated Playwright script for a session' })
  getScript(@Param('sessionId') sessionId: string) {
    return this.scriptGen.generateFromSession(sessionId).then(script => ({ script }));
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get execution with full results, network logs, console errors' })
  getExecution(@Param('id') id: string) {
    return this.executionService.getExecution(id);
  }

  @Get('suite/:suiteId')
  @ApiOperation({ summary: 'Get all executions for a test suite' })
  getExecutionsBySuite(@Param('suiteId') suiteId: string) {
    return this.executionService.getExecutionsBySuite(suiteId);
  }

  @Delete(':id/cancel')
  @ApiOperation({ summary: 'Cancel execution' })
  cancelExecution(@Param('id') id: string) {
    return this.executionService.cancelExecution(id);
  }
}
