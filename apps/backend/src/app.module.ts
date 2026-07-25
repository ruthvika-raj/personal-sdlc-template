import { Module, ValidationPipe } from '@nestjs/common';
import { APP_PIPE } from '@nestjs/core';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { HealthModule } from './health/health.module';
import { AccountsModule } from './accounts/accounts.module';
import { UsersModule } from './users/users.module';
import { AuthModule } from './auth/auth.module';

@Module({
  imports: [HealthModule, AccountsModule, UsersModule, AuthModule],
  controllers: [AppController],
  providers: [
    AppService,
    // Global validation for every request, applied in tests AND production.
    // whitelist: strip undeclared props; forbidNonWhitelisted: reject unknown props (400);
    // transform: instantiate DTO classes from plain request bodies.
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    },
  ],
})
export class AppModule {}
