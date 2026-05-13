import { IsString, IsOptional, IsObject, IsNumber, IsBoolean } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class AddActionDto {
  @ApiProperty({ example: 'click' })
  @IsString()
  type: string;

  @ApiProperty({ example: 1703123456789 })
  @IsNumber()
  timestamp: number;

  @ApiProperty({ example: 'https://myapp.com/login' })
  @IsString()
  url: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  pageTitle?: string;

  @ApiPropertyOptional()
  @IsObject()
  @IsOptional()
  coordinates?: { x: number; y: number };

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  inputValue?: string;

  @ApiPropertyOptional()
  @IsObject()
  @IsOptional()
  elementData?: {
    tagName?: string;
    id?: string;
    name?: string;
    type?: string;
    placeholder?: string;
    text?: string;
    value?: string;
    className?: string;
    xpath?: string;
    cssSelector?: string;
    attributes?: Record<string, string>;
    labelText?: string;
    parentInfo?: any;
    role?: string;
    ariaLabel?: string;
  };

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  screenshot?: string;
}
