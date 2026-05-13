import { IsString, IsOptional, IsUrl, MinLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateProjectDto {
  @ApiProperty({ example: 'E-Commerce QA' })
  @IsString()
  @MinLength(2)
  name: string;

  @ApiPropertyOptional({ example: 'Full QA suite for e-commerce platform' })
  @IsString()
  @IsOptional()
  description?: string;

  @ApiProperty({ example: 'https://myapp.com' })
  @IsString()
  baseUrl: string;
}
