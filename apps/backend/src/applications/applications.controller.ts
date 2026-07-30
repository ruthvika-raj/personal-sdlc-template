import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApplicationsService } from './applications.service';
import { AddCandidateDto } from './dto/add-candidate.dto';
import { MoveStageDto } from './dto/move-stage.dto';
import { ListApplicationsDto } from './dto/list-applications.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthPayload } from '../auth/auth.types';

@Controller('jobs/:jobId/candidates')
@UseGuards(JwtAuthGuard)
export class ApplicationsController {
  constructor(private readonly applications: ApplicationsService) {}

  @Post()
  add(
    @CurrentUser() user: AuthPayload,
    @Param('jobId') jobId: string,
    @Body() dto: AddCandidateDto,
  ) {
    return this.applications.add(user, jobId, dto);
  }

  @Get()
  list(
    @CurrentUser() user: AuthPayload,
    @Param('jobId') jobId: string,
    @Query() query: ListApplicationsDto,
  ) {
    return this.applications.list(user, jobId, query);
  }

  @Patch(':candidateId')
  move(
    @CurrentUser() user: AuthPayload,
    @Param('jobId') jobId: string,
    @Param('candidateId') candidateId: string,
    @Body() dto: MoveStageDto,
  ) {
    return this.applications.moveStage(user, jobId, candidateId, dto);
  }

  @Delete(':candidateId')
  remove(
    @CurrentUser() user: AuthPayload,
    @Param('jobId') jobId: string,
    @Param('candidateId') candidateId: string,
  ) {
    return this.applications.remove(user, jobId, candidateId);
  }
}
