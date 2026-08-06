import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

export const MAX_RECOMMENDATIONS = 50;

export class ListRecommendationsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_RECOMMENDATIONS)
  limit: number = 10;

  // Recommendations exist to surface people you have NOT already added, so
  // linked candidates are excluded unless explicitly asked for.
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  })
  @IsIn([true, false])
  includeLinked?: boolean;
}
