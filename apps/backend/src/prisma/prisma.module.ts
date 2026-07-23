import { Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';

// Makes PrismaService injectable anywhere that imports PrismaModule.
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
