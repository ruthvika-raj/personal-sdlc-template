import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { HealthModule } from './health/health.module';
import { AccountsModule } from './accounts/accounts.module';

@Module({
  imports: [HealthModule, AccountsModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
