import { IsString, IsOptional, IsObject } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateSessionDto {
  @ApiProperty({ example: 'Login Flow Recording' })
  @IsString()
  name: string;

  @ApiProperty({ example: 'https://myapp.com/login' })
  @IsString()
  startUrl: string;

  @ApiProperty({ example: 'workflow_id_here' })
  @IsString()
  workflowId: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  userAgent?: string;

  @ApiPropertyOptional()
  @IsObject()
  @IsOptional()
  viewport?: { width: number; height: number };
}
