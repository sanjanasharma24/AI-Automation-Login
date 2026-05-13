import { IsString, IsOptional, IsUrl } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class AnalyzeUrlDto {
  @ApiProperty({ example: 'https://myapp.com/login' })
  @IsString()
  url: string;

  @ApiPropertyOptional({ enum: ['chromium', 'firefox', 'webkit'], default: 'chromium' })
  @IsString()
  @IsOptional()
  browser?: string;

  @ApiPropertyOptional({ description: 'Optional: pre-fill username in generated script' })
  @IsString()
  @IsOptional()
  username?: string;

  @ApiPropertyOptional({ description: 'Optional: used only for script generation placeholder' })
  @IsString()
  @IsOptional()
  password?: string;
}
