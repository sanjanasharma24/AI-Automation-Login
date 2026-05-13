import { Controller, Post, Body, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBody } from '@nestjs/swagger';
import { LoginAutomationService } from './login-automation.service';
import { AnalyzeUrlDto } from './dto/analyze-url.dto';
import { ExecuteLoginDto } from './dto/execute-login.dto';

@ApiTags('Login Automation')
@Controller('login-automation')
export class LoginAutomationController {
  constructor(private service: LoginAutomationService) {}

  @Post('analyze')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Analyze a login page URL',
    description: 'Launches a headless browser, navigates to the URL, auto-detects login form fields and returns locators, confidence scores, framework detection, and a ready-to-use Playwright script.',
  })
  analyze(@Body() dto: AnalyzeUrlDto) {
    return this.service.analyzeUrl(dto);
  }

  @Post('execute')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Execute login with provided credentials',
    description: 'Auto-fills the login form (or uses provided selectors), submits, and returns login status (success/failed), before/after screenshots, network summary, timing breakdown, and detailed logs.',
  })
  execute(@Body() dto: ExecuteLoginDto) {
    return this.service.executeLogin(dto);
  }

  @Post('generate-script')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Analyze URL and return only the generated Playwright script',
    description: 'Quick endpoint to get a Playwright TypeScript script without executing login.',
  })
  async generateScript(@Body() dto: AnalyzeUrlDto) {
    const result = await this.service.analyzeUrl(dto);
    return {
      script: result.generatedScript,
      detectedFields: result.detectedFields,
      warnings: result.warnings,
      framework: result.framework,
    };
  }
}
