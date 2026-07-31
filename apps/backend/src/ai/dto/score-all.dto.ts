import { Transform } from 'class-transformer';
import { IsIn, IsOptional } from 'class-validator';

export class ScoreAllDto {
  // Same explicit mapping as the pipeline query DTO: @Type(() => Boolean) is
  // wrong here because Boolean("false") is true.
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  })
  @IsIn([true, false])
  rescore?: boolean;
}
