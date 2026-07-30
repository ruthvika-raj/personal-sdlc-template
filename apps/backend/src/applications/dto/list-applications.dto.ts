import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { APPLICATION_STAGES } from './move-stage.dto';
// Type-only: decorated property signatures need this under isolatedModules +
// emitDecoratorMetadata.
import type { ApplicationStageValue } from './move-stage.dto';

// Sortable fields are an ALLOW-LIST, never a caller-supplied column name:
// interpolating one into an ORDER BY invites injection and leaks internal
// column names as public API.
export const SORT_FIELDS = ['aiScore', 'createdAt', 'stage'] as const;
export type SortField = (typeof SORT_FIELDS)[number];

export const SORT_ORDERS = ['asc', 'desc'] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

export class ListApplicationsDto {
  @IsOptional()
  @IsIn(SORT_FIELDS)
  sortBy: SortField = 'createdAt';

  @IsOptional()
  @IsIn(SORT_ORDERS)
  order: SortOrder = 'desc';

  @IsOptional()
  @IsIn(APPLICATION_STAGES)
  stage?: ApplicationStageValue;

  // Query strings arrive as strings, so `?minScore=50` is "50" and @IsInt
  // would reject it. @Type coerces before validation runs.
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  minScore?: number;

  // Deliberately NOT @Type(() => Boolean): Boolean("false") is true, so the
  // obvious spelling silently turns ?scored=false into "only scored". Map the
  // two accepted strings explicitly and leave anything else invalid.
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value; // anything else falls through to @IsIn and 400s
  })
  @IsIn([true, false])
  scored?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_LIMIT)
  limit: number = DEFAULT_LIMIT;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset: number = 0;
}
