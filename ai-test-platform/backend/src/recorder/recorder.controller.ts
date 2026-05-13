import { Controller, Post, Get, Patch, Delete, Body, Param, Query, Logger } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { RecorderService } from './recorder.service';
import { BrowserRecorderService } from './browser-recorder.service';
import { ExecutionService } from '../execution/execution.service';
import { CreateSessionDto } from './dto/create-session.dto';
import { AddActionDto } from './dto/add-action.dto';

const DEFAULT_USER_ID = 'default-user';
const API_URL = process.env.API_URL || 'http://localhost:3001/api/v1';

@ApiTags('Recorder')
@Controller('recorder')
export class RecorderController {
  private readonly logger = new Logger(RecorderController.name);

  constructor(
    private recorderService: RecorderService,
    private browserRecorder: BrowserRecorderService,
    private executionService: ExecutionService,
  ) {}

  @Post('sessions')
  @ApiOperation({ summary: 'Start a new recording session — auto-launches Chromium' })
  async createSession(@Body() dto: CreateSessionDto) {
    const session = await this.recorderService.createSession(dto, DEFAULT_USER_ID);

    // Fire-and-forget: launch browser in background so HTTP response returns immediately
    this.browserRecorder
      .launchBrowser(session.id, dto.startUrl, API_URL)
      .catch(err => this.logger.error(`Failed to launch browser for ${session.id}: ${err.message}`));

    return { ...session, browserLaunching: true };
  }

  @Get('sessions/:sessionId')
  @ApiOperation({ summary: 'Get session details' })
  getSession(@Param('sessionId') sessionId: string) {
    return this.recorderService.getSession(sessionId);
  }

  @Get('workflows/:workflowId/sessions')
  @ApiOperation({ summary: 'Get sessions for a workflow' })
  getSessions(@Param('workflowId') workflowId: string) {
    return this.recorderService.getSessions(workflowId);
  }

  @Post('sessions/:sessionId/actions')
  @ApiOperation({ summary: 'Add a recorded action to a session' })
  addAction(@Param('sessionId') sessionId: string, @Body() dto: AddActionDto) {
    return this.recorderService.addAction(sessionId, dto);
  }

  @Post('sessions/:sessionId/network-logs')
  @ApiOperation({ summary: 'Add network log' })
  addNetworkLog(@Param('sessionId') sessionId: string, @Body() log: any) {
    return this.recorderService.addNetworkLog(sessionId, log);
  }

  @Post('sessions/:sessionId/console-logs')
  @ApiOperation({ summary: 'Add console log' })
  addConsoleLog(@Param('sessionId') sessionId: string, @Body() log: any) {
    return this.recorderService.addConsoleLog(sessionId, log);
  }

  @Patch('sessions/:sessionId/stop')
  @ApiOperation({ summary: 'Stop recording, close browser, auto-execute' })
  async stopSession(
    @Param('sessionId') sessionId: string,
    @Query('autoExecute') autoExecute: string,
  ) {
    // 1. Close the Playwright browser (flushes final recorder actions)
    await this.browserRecorder.stopBrowser(sessionId);

    // 2. Mark session completed in DB
    const session = await this.recorderService.stopSession(sessionId);

    // 3. Auto-execute unless caller opts out
    if (autoExecute !== 'false') {
      try {
        const result = await this.executionService.executeFromSession(sessionId, 'chromium');
        return { session, execution: result, autoExecuted: true };
      } catch (err: any) {
        this.logger.warn(`Auto-execute failed for ${sessionId}: ${err.message}`);
        return { session, autoExecuted: false, error: err.message };
      }
    }

    return { session, autoExecuted: false };
  }

  @Delete('sessions/:sessionId')
  @ApiOperation({ summary: 'Delete a recording session' })
  deleteSession(@Param('sessionId') sessionId: string) {
    return this.recorderService.deleteSession(sessionId);
  }

  @Get('sessions/:sessionId/status')
  @ApiOperation({ summary: 'Check if browser is still open for a session' })
  getBrowserStatus(@Param('sessionId') sessionId: string) {
    return { recording: this.browserRecorder.isRecording(sessionId) };
  }
}
