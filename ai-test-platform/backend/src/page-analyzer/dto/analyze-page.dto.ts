import { IsBoolean, IsNumber, IsOptional, IsString, IsUrl, Max, Min } from 'class-validator';
import { Transform } from 'class-transformer';

export class AnalyzePageDto {
  @IsUrl({ require_tld: false })
  url: string;

  @IsOptional()
  @IsString()
  browser?: string;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => value === true || value === 'true')
  includeIframes?: boolean;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => value === true || value === 'true')
  scrollToLoad?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(10000)
  waitTime?: number;
}
