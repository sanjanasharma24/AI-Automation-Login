import { Controller, Post, Get, Put, Body, Param } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AiService } from './ai.service';
import { CurrentUser } from '../common/decorators';

@ApiTags('AI')
@ApiBearerAuth()
@Controller('ai')
export class AiController {
  constructor(private aiService: AiService) {}

  @Post('analyze/:sessionId')
  @ApiOperation({ summary: 'Trigger AI analysis of a recorded session' })
  analyzeSession(@Param('sessionId') sessionId: string) {
    return this.aiService.analyzeSession(sessionId);
  }

  @Get('suites/:suiteId')
  @ApiOperation({ summary: 'Get a generated test suite' })
  getTestSuite(@Param('suiteId') suiteId: string) {
    return this.aiService.getTestSuite(suiteId);
  }

  @Get('sessions/:sessionId/suites')
  @ApiOperation({ summary: 'Get all test suites for a session' })
  getSuitesBySession(@Param('sessionId') sessionId: string) {
    return this.aiService.getSuitesBySession(sessionId);
  }

  @Put('scripts/:scriptId/approve')
  @ApiOperation({ summary: 'Approve an automation script' })
  approveScript(@Param('scriptId') scriptId: string) {
    return this.aiService.approveScript(scriptId);
  }

  @Put('scripts/:scriptId')
  @ApiOperation({ summary: 'Update script content' })
  updateScript(@Param('scriptId') scriptId: string, @Body() body: { content: string }) {
    return this.aiService.updateScript(scriptId, body.content);
  }
}
