import { PartialType } from '@nestjs/mapped-types';
import { CreateAccountDto } from './create-account.dto';

// Same fields/rules as CreateAccountDto, but every field is optional
// (a partial update). PartialType generates that for us.
export class UpdateAccountDto extends PartialType(CreateAccountDto) {}
