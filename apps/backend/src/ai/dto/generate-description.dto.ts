import { IsOptional, IsString, MaxLength } from 'class-validator';

export class GenerateDescriptionDto {
  // What the caller wants the rewrite to achieve, e.g. "Make it more concise".
  // Capped so a caller cannot smuggle a huge payload into the prompt.
  @IsOptional()
  @IsString()
  @MaxLength(200)
  goal?: string;
}
