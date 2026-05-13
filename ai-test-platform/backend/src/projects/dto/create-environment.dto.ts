import { IsString, IsObject, IsOptional } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateEnvironmentDto {
  @ApiProperty({ example: 'staging' })
  @IsString()
  name: string;

  @ApiProperty({ example: 'https://staging.myapp.com' })
  @IsString()
  baseUrl: string;

  @ApiPropertyOptional({ example: { API_KEY: 'test-key' } })
  @IsObject()
  @IsOptional()
  variables?: Record<string, string>;
}
