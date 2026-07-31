import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Per-account AI usage quota.
 *
 * The interesting part is `reserve()`. The obvious implementation — read the
 * account, compare used against limit, then increment — is a race: two requests
 * arriving together both read 99 of 100, both pass the check, and both
 * increment, leaving 101. The check and the increment have to be a single
 * statement, which is what the conditional UPDATE below does.
 */
@Injectable()
export class AiCreditsService {
  private readonly logger = new Logger(AiCreditsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async balance(accountId: string) {
    const account = await this.prisma.account.findUnique({
      where: { id: accountId },
      select: { aiCreditsUsed: true, aiCreditLimit: true },
    });
    if (!account) {
      throw new NotFoundException('Account not found');
    }
    return {
      used: account.aiCreditsUsed,
      limit: account.aiCreditLimit,
      remaining: Math.max(0, account.aiCreditLimit - account.aiCreditsUsed),
    };
  }

  /**
   * Atomically claim one credit. Throws 402 if the quota is already full.
   *
   * Raw SQL because Prisma's `where` compares a column to a *value*, not to
   * another column, so `aiCreditsUsed < aiCreditLimit` cannot be expressed
   * through the query builder. The account id is parameterised by the tagged
   * template — never interpolated.
   */
  async reserve(accountId: string): Promise<void> {
    const rowsAffected = await this.prisma.$executeRaw`
      UPDATE "Account"
         SET "aiCreditsUsed" = "aiCreditsUsed" + 1
       WHERE "id" = ${accountId}
         AND "aiCreditsUsed" < "aiCreditLimit"
    `;

    // 0 rows means the guard in the WHERE clause failed: the quota is full.
    // There is no separate read, so no window for a concurrent request.
    if (rowsAffected === 0) {
      // 402, not 429: 429 means "slow down and retry", but retrying an
      // exhausted quota will never succeed. NestJS has no
      // PaymentRequiredException, so raise HttpException directly.
      throw new HttpException(
        'AI credit limit reached for this account',
        HttpStatus.PAYMENT_REQUIRED,
      );
    }
  }

  /**
   * Give a reserved credit back after a failed call. Best-effort and silent:
   * if the refund itself fails the caller must still see the original provider
   * error, not a confusing secondary one.
   */
  async refund(accountId: string): Promise<void> {
    try {
      await this.prisma.$executeRaw`
        UPDATE "Account"
           SET "aiCreditsUsed" = "aiCreditsUsed" - 1
         WHERE "id" = ${accountId}
           AND "aiCreditsUsed" > 0
      `;
    } catch (err) {
      this.logger.error(
        `Failed to refund an AI credit for account ${accountId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }
}
