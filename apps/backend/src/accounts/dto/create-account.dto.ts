import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';

// The shape + rules for the request body when creating an account.
// The global ValidationPipe enforces these before the controller runs.
export class CreateAccountDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;

  @IsEmail()
  email!: string;
}
