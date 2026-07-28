import { IsUUID } from 'class-validator';

export class AddCandidateDto {
  @IsUUID()
  candidateId!: string;
}
