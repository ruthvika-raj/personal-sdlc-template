import { Module } from '@nestjs/common';
import { ApplicationsController } from './applications.controller';
import { ApplicationsService } from './applications.service';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [ApplicationsController],
  providers: [ApplicationsService],
  // AiModule reuses findScorableApplication() so the cross-entity tenancy rule
  // lives in exactly one place.
  exports: [ApplicationsService],
})
export class ApplicationsModule {}
