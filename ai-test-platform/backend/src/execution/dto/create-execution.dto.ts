import { IsString, IsOptional } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateExecutionDto {
  @ApiProperty()
  @IsString()
  suiteId: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  environmentId?: string;

  @ApiPropertyOptional({ enum: ['chromium', 'firefox', 'webkit'], default: 'chromium' })
  @IsString()
  @IsOptional()
  browser?: string;
}
