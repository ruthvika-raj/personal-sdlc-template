import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';

// Request body for public self-service signup.
export class SignupDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;

  @IsEmail()
  email!: string;
}
