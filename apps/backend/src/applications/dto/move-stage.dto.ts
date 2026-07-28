import { IsIn } from 'class-validator';

export const APPLICATION_STAGES = [
  'APPLIED',
  'SCREENING',
  'SHORTLISTED',
  'INTERVIEW',
  'OFFER',
  'HIRED',
  'REJECTED',
] as const;

export type ApplicationStageValue = (typeof APPLICATION_STAGES)[number];

export class MoveStageDto {
  @IsIn(APPLICATION_STAGES)
  stage!: ApplicationStageValue;
}
