import { Controller, Get, Post, Param, Res, Header } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { Response } from 'express';
import { ReportingService } from './reporting.service';

const DEFAULT_USER_ID = 'default-user';

@ApiTags('Reporting')
@Controller('reports')
export class ReportingController {
  constructor(private reportingService: ReportingService) {}

  @Post(':executionId/generate')
  @ApiOperation({ summary: 'Generate reports for an execution' })
  generateReport(@Param('executionId') executionId: string) {
    return this.reportingService.triggerReport(executionId);
  }

  @Get(':executionId')
  @ApiOperation({ summary: 'Get report metadata and summary' })
  getReport(@Param('executionId') executionId: string) {
    return this.reportingService.getReport(executionId);
  }

  @Get(':executionId/html')
  @Header('Content-Type', 'text/html')
  @ApiOperation({ summary: 'Get HTML report' })
  async getHtmlReport(@Param('executionId') executionId: string, @Res() res: Response) {
    const html = await this.reportingService.getReportHtml(executionId);
    res.send(html);
  }

  @Get('dashboard/stats')
  @ApiOperation({ summary: 'Get dashboard statistics' })
  getDashboardStats() {
    return this.reportingService.getDashboardStats(DEFAULT_USER_ID);
  }
}
