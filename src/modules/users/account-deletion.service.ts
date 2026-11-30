import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Cron } from '@nestjs/schedule';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { UsersService } from './users.service';
import { MailService } from '../notifications/services/mail.service';
import { athensDate, isPlaceholderEmail } from '../notifications/utils/notification-format.util';

const DEFAULT_GRACE_DAYS = 30;

/**
 * A customer deleting their own account:
 *  - "request": the account stays usable for the grace period and can be restored; after that
 *    it is deleted automatically.
 *  - "delete now": deleted (personal data anonymised) at once.
 * Both steps are confirmed by email and written to the activity log.
 */
@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(
    private readonly usersService: UsersService,
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
    private readonly mailService: MailService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  /** Days between the request and the automatic deletion (ACCOUNT_DELETION_GRACE_DAYS, default 30). */
  get graceDays(): number {
    const days = Number(process.env.ACCOUNT_DELETION_GRACE_DAYS);
    return Number.isInteger(days) && days >= 1 && days <= 365 ? days : DEFAULT_GRACE_DAYS;
  }

  async request(userId: string) {
    const user = await this.usersService.findById(userId);
    const result = await this.usersService.deactivateUserData(userId);
    const scheduledFor = new Date(Date.now() + this.graceDays * 24 * 60 * 60 * 1000);
    const fresh = await this.usersService.findById(userId);
    await this.usersRepository.update(userId, {
      profile: { ...(fresh.profile || {}), deletionScheduledFor: scheduledFor.toISOString() },
    } as any);

    await this.send(
      user.email,
      'Αίτημα διαγραφής λογαριασμού - Beauty Doctors',
      `Γεια σας ${this.firstName(user)},\n\n` +
        `Λάβαμε το αίτημά σας για διαγραφή του λογαριασμού σας στο Beauty Doctors.\n\n` +
        `Ο λογαριασμός σας θα διαγραφεί οριστικά στις ${athensDate(scheduledFor)} (σε ${this.graceDays} ημέρες). ` +
        `Μέχρι τότε μπορείτε να συνδεθείτε και να ακυρώσετε το αίτημα από τις Ρυθμίσεις του λογαριασμού σας.\n\n` +
        `Αν δεν κάνατε εσείς το αίτημα, συνδεθείτε, ακυρώστε το και αλλάξτε τον κωδικό σας.\n\n` +
        `Με εκτίμηση,\nΗ ομάδα Beauty Doctors`,
    );
    this.audit(userId, 'ACCOUNT_DELETION_REQUESTED', user, { scheduledFor: scheduledFor.toISOString(), graceDays: this.graceDays });

    return {
      ...result,
      graceDays: this.graceDays,
      deletionScheduledFor: scheduledFor.toISOString(),
      message: `Account deletion requested. The account will be deleted in ${this.graceDays} days; you can cancel the request until then.`,
    };
  }

  async cancel(userId: string) {
    const user = await this.usersService.findById(userId);
    const result = await this.usersService.cancelAccountDeletion(userId);
    const fresh = await this.usersService.findById(userId);
    await this.usersRepository.update(userId, {
      profile: { ...(fresh.profile || {}), deletionScheduledFor: null },
    } as any);
    this.audit(userId, 'ACCOUNT_DELETION_CANCELLED', user, {});
    return result;
  }

  async deleteNow(userId: string, by: 'client' | 'system' = 'client') {
    const user = await this.usersService.findById(userId);
    // The address is gone after anonymisation: keep what the confirmation email needs.
    const email = user.email;
    const name = this.firstName(user);

    const result = await this.usersService.executePermanentDeletion(userId);
    try {
      // Every device is logged out, not only the one that asked.
      await this.usersRepository.manager.query('DELETE FROM "user_sessions" WHERE "userId" = $1', [userId]);
    } catch (err: any) {
      this.logger.warn(`Sessions of deleted account ${userId} not removed: ${err?.message || err}`);
    }

    await this.send(
      email,
      'Ο λογαριασμός σας διαγράφηκε - Beauty Doctors',
      `Γεια σας ${name},\n\n` +
        `Ο λογαριασμός σας στο Beauty Doctors διαγράφηκε και τα προσωπικά σας στοιχεία αφαιρέθηκαν.\n\n` +
        `Αν θελήσετε να χρησιμοποιήσετε ξανά την πλατφόρμα, μπορείτε να δημιουργήσετε νέο λογαριασμό οποιαδήποτε στιγμή.\n\n` +
        `Αν δεν ζητήσατε εσείς τη διαγραφή, επικοινωνήστε μαζί μας στο info@beautydoctors.gr.\n\n` +
        `Με εκτίμηση,\nΗ ομάδα Beauty Doctors`,
    );
    // No name or address in the log entry: the point of the deletion is that they are gone.
    this.audit(userId, 'ACCOUNT_DELETED', null, { by, role: user.role });
    return result;
  }

  /** Deletes the accounts whose grace period has ended. */
  @Cron('30 3 * * *', { timeZone: 'Europe/Athens' })
  async executeDue(): Promise<void> {
    let due: Array<{ id: string }> = [];
    try {
      due = await this.usersRepository.query(
        `SELECT u.id FROM "users" u
          WHERE u."isActive" = true
            AND u.profile::jsonb ->> 'deletionStatus' = 'pending'
            AND u.profile::jsonb ->> 'deletionScheduledFor' IS NOT NULL
            AND (u.profile::jsonb ->> 'deletionScheduledFor')::timestamptz <= NOW()`,
      );
    } catch (err: any) {
      this.logger.error(`Could not look up accounts due for deletion: ${err?.message || err}`);
      return;
    }
    for (const row of due) {
      try {
        await this.deleteNow(row.id, 'system');
        this.logger.log(`Account ${row.id} deleted at the end of its grace period`);
      } catch (err: any) {
        this.logger.error(`Scheduled deletion of account ${row.id} failed: ${err?.message || err}`);
      }
    }
  }

  private firstName(user: User): string {
    return `${user.firstName || ''}`.trim() || 'σας';
  }

  private async send(to: string, subject: string, text: string): Promise<void> {
    if (!to || isPlaceholderEmail(to)) return;
    try {
      await this.mailService.sendMail(to, subject, text);
    } catch (err: any) {
      // The deletion itself must not fail because an email could not be sent.
      this.logger.error(`Account deletion email not sent: ${err?.message || err}`);
    }
  }

  private audit(userId: string, action: string, user: User | null, data: Record<string, any>) {
    this.eventEmitter.emit('audit.log', {
      userId,
      action,
      resource: 'users',
      resourceId: userId,
      data: user ? { ...data, name: `${user.firstName || ''} ${user.lastName || ''}`.trim(), role: user.role } : data,
    });
  }
}
