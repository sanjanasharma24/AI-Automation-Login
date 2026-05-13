import { IsString, IsOptional } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ExecuteLoginDto {
  @ApiProperty({ example: 'https://myapp.com/login' })
  @IsString()
  url: string;

  @ApiProperty({ example: 'test@example.com' })
  @IsString()
  username: string;

  @ApiProperty({ example: 'TestPassword123!' })
  @IsString()
  password: string;

  @ApiPropertyOptional({ description: 'Override auto-detected username field selector' })
  @IsString()
  @IsOptional()
  usernameLocator?: string;

  @ApiPropertyOptional({ description: 'Override auto-detected password field selector' })
  @IsString()
  @IsOptional()
  passwordLocator?: string;

  @ApiPropertyOptional({ description: 'Override auto-detected submit button selector' })
  @IsString()
  @IsOptional()
  submitLocator?: string;

  @ApiPropertyOptional({ enum: ['chromium', 'firefox', 'webkit'], default: 'chromium' })
  @IsString()
  @IsOptional()
  browser?: string;
}
