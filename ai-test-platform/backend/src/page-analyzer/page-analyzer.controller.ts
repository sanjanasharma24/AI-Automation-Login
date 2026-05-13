import { Controller, Post, Body } from '@nestjs/common';
import { PageAnalyzerService } from './page-analyzer.service';
import { AnalyzePageDto } from './dto/analyze-page.dto';

@Controller('page-analyzer')
export class PageAnalyzerController {
  constructor(private readonly service: PageAnalyzerService) {}

  @Post('analyze')
  analyze(@Body() dto: AnalyzePageDto) {
    return this.service.analyzePage(dto);
  }
}
