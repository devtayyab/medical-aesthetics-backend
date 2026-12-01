import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThanOrEqual } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { LoyaltyLedger } from './entities/loyalty-ledger.entity';
import { ClinicsService } from '../clinics/clinics.service';
import { Reward } from '../admin/entities/reward.entity';

@Injectable()
export class LoyaltyService {
  constructor(
    @InjectRepository(LoyaltyLedger)
    private ledgerRepository: Repository<LoyaltyLedger>,
    private eventEmitter: EventEmitter2,
    private clinicsService: ClinicsService,
  ) { }

  /** True when the clinic account works for a clinic (the given one, if any) where this customer has an appointment. */
  async clinicAccountServesClient(accountId: string, clientId: string, clinicId?: string): Promise<boolean> {
    const isUuid = (v: any) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''));
    if (!isUuid(accountId) || !isUuid(clientId) || (clinicId && !isUuid(clinicId))) return false;
    const rows = await this.ledgerRepository.manager.query(
      `SELECT 1
         FROM appointments a
        WHERE a."clientId"::text = $1::text
          AND ($3::text IS NULL OR a."clinicId"::text = $3::text)
          AND a."clinicId"::text IN (
            SELECT c.id::text FROM clinics c WHERE c."ownerId"::text = $2::text
            UNION SELECT u."assignedClinicId"::text FROM users u WHERE u.id::text = $2::text AND u."assignedClinicId" IS NOT NULL
            UNION SELECT o."clinicId"::text FROM clinic_ownership o WHERE o."ownerUserId"::text = $2::text
            UNION SELECT g."clinicId"::text FROM agent_clinic_access g WHERE g."agentUserId"::text = $2::text
          )
        LIMIT 1`,
      [clientId, accountId, clinicId || null],
    );
    return rows.length > 0;
  }

  async getClientBalance(clientId: string, clinicId?: string): Promise<any> {
    let queryBuilder = this.ledgerRepository
      .createQueryBuilder('ledger')
      .select('SUM(ledger.points)', 'totalPoints')
      .where('ledger.clientId = :clientId', { clientId })
      .andWhere('(ledger.expiresAt IS NULL OR ledger.expiresAt > NOW())');

    if (clinicId) {
      queryBuilder = queryBuilder.andWhere('ledger.clinicId = :clinicId', { clinicId });
    }

    const result = await queryBuilder.getRawOne();
    const totalPoints = parseInt(result.totalPoints) || 0;

    // Calculate tier based on points
    const tier = this.calculateTier(totalPoints);

    return {
      clientId,
      clinicId,
      totalPoints,
      tier,
    };
  }

  async awardPoints(
    clientId: string,
    clinicId: string,
    points: number,
    description: string,
    appointmentId?: string,
    expirationMonths: number = 12,
  ): Promise<LoyaltyLedger> {
    const ledgerEntry = this.ledgerRepository.create({
      clientId,
      clinicId,
      points,
      transactionType: 'earned',
      description,
      appointmentId,
      expiresAt: new Date(Date.now() + expirationMonths * 30 * 24 * 60 * 60 * 1000),
    });

    const savedEntry = await this.ledgerRepository.save(ledgerEntry);

    // Check for tier changes
    const balance = await this.getClientBalance(clientId, clinicId);
    this.eventEmitter.emit('loyalty.points.awarded', {
      clientId,
      clinicId,
      points,
      balance,
    });

    return savedEntry;
  }

  async redeemPoints(
    clientId: string,
    clinicId: string,
    points: number,
    description: string,
    recordedById?: string,
  ): Promise<LoyaltyLedger> {
    // Reject non-positive/non-integer redemptions — otherwise a negative value passes the
    // balance check and writes a positive "redeemed" credit, granting free points.
    if (!Number.isInteger(points) || points <= 0) {
      throw new BadRequestException('Points to redeem must be a positive whole number');
    }

    // Serialise redemptions per client inside one DB transaction (transaction-scoped advisory
    // lock), so two parallel requests cannot both pass the balance check and overspend.
    const { balance, savedEntry } = await this.ledgerRepository.manager.transaction(async (em) => {
      await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`loyalty:${clientId}`]);

      let balanceQuery = em
        .getRepository(LoyaltyLedger)
        .createQueryBuilder('ledger')
        .select('SUM(ledger.points)', 'totalPoints')
        .where('ledger.clientId = :clientId', { clientId })
        .andWhere('(ledger.expiresAt IS NULL OR ledger.expiresAt > NOW())');
      if (clinicId) {
        balanceQuery = balanceQuery.andWhere('ledger.clinicId = :clinicId', { clinicId });
      }
      const totalPoints = parseInt((await balanceQuery.getRawOne())?.totalPoints) || 0;

      if (totalPoints < points) {
        throw new BadRequestException('Insufficient points balance');
      }

      const ledgerEntry = em.getRepository(LoyaltyLedger).create({
        clientId,
        clinicId,
        points: -points, // Negative for redemption
        transactionType: 'redeemed',
        description,
      });

      return { balance: { totalPoints }, savedEntry: await em.getRepository(LoyaltyLedger).save(ledgerEntry) };
    });

    this.eventEmitter.emit('audit.log', {
      userId: recordedById,
      action: 'POINTS_REDEEM',
      resource: 'loyalty',
      resourceId: savedEntry.id,
      changes: { before: { balance: balance.totalPoints }, after: { balance: balance.totalPoints - points, pointsRedeemed: points } },
      data: { clientId, clinicId, points, description },
    });

    this.eventEmitter.emit('loyalty.points.redeemed', {
      clientId,
      clinicId,
      points,
      balance: await this.getClientBalance(clientId, clinicId),
    });

    return savedEntry;
  }

  async getTransactionHistory(clientId: string, clinicId?: string): Promise<LoyaltyLedger[]> {
    const queryBuilder = this.ledgerRepository
      .createQueryBuilder('ledger')
      .where('ledger.clientId = :clientId', { clientId });

    if (clinicId) {
      queryBuilder.andWhere('ledger.clinicId = :clinicId', { clinicId });
    }

    return queryBuilder
      .orderBy('ledger.createdAt', 'DESC')
      .limit(50)
      .getMany();
  }

  async getRewardsCatalog(): Promise<Reward[]> {
    return this.ledgerRepository.manager.getRepository(Reward).find({
      where: { isActive: true },
      order: { pointsCost: 'ASC' },
    });
  }

  private calculateTier(points: number): string {
    if (points >= 1000) return 'platinum';
    if (points >= 500) return 'gold';
    if (points >= 200) return 'silver';
    return 'bronze';
  }

  async calculatePointsForAppointment(appointmentAmount: number): Promise<number> {
    // 1 point per $1 spent, with bonus multipliers for higher tiers
    return Math.floor(appointmentAmount);
  }

  async expireOldPoints(): Promise<void> {
    // Match every earned entry whose expiry is in the past (the old `expiresAt: new Date()`
    // equality check matched the exact current instant, i.e. never).
    const expiredEntries = await this.ledgerRepository.find({
      where: {
        expiresAt: LessThanOrEqual(new Date()),
        transactionType: 'earned',
      },
    });

    for (const entry of expiredEntries) {
      await this.ledgerRepository.save({
        ...entry,
        id: undefined, // Create new offsetting entry
        points: -entry.points,
        transactionType: 'expired',
        description: `Points expired from ${entry.description}`,
        expiresAt: null,
      });
      // Consume the source entry so it is never expired again on the next run (idempotent).
      await this.ledgerRepository.update(entry.id, { expiresAt: null });
    }
  }

  async getClinicLoyaltyAnalytics(
    userId: string,
    userRole: string,
    query: { startDate?: string; endDate?: string; clinicId?: string },
  ): Promise<any> {
    const qb = this.ledgerRepository.createQueryBuilder('ledger');

    // 1. Determine Scope
    if (userRole === 'admin' || userRole === 'SUPER_ADMIN') {
       if (query.clinicId) qb.where('ledger.clinicId = :clinicId', { clinicId: query.clinicId });
    } else if (userRole === 'clinic_owner' || userRole === 'secretariat' || userRole === 'doctor') {
      const user = await this.ledgerRepository.manager.getRepository('User').findOne({ 
        where: { id: userId }, 
        relations: ['ownedClinics'] 
      });
      const clinicIds = ((user as any)?.ownedClinics || []).map(c => c.id);
      if ((user as any)?.assignedClinicId) clinicIds.push((user as any).assignedClinicId);
      
      if (clinicIds.length > 0) {
        qb.where('ledger.clinicId IN (:...clinicIds)', { clinicIds });
      } else {
        // Fallback to empty if no associated clinic
        qb.where('1=0');
      }
    } else if (userRole === 'manager' && query.clinicId) {
      qb.where('ledger.clinicId = :clinicId', { clinicId: query.clinicId });
    } else {
      qb.where('1=0');
    }

    if (query.startDate && query.endDate) {
      qb.andWhere('ledger.createdAt BETWEEN :startDate AND :endDate', {
        startDate: new Date(query.startDate),
        endDate: new Date(query.endDate),
      });
    }

    // 2. Aggregate Stats
    const statsQuery = qb.clone().select([
      'SUM(ledger.points) as totalPoints',
      'COUNT(DISTINCT ledger.clientId) as uniqueClients',
      'AVG(ledger.points) as avgPointsPerTransaction',
    ]);
    
    const stats = await statsQuery.getRawOne();

    // 3. Top Clients
    const topClients = await qb.clone()
      .select([
        'ledger.clientId',
        'SUM(ledger.points) as totalPoints',
        'COUNT(ledger.id) as transactions',
      ])
      .andWhere('(ledger.expiresAt IS NULL OR ledger.expiresAt > NOW())')
      .groupBy('ledger.clientId')
      .orderBy('totalPoints', 'DESC')
      .limit(10)
      .getRawMany();

    return {
      totalPoints: parseInt(stats.totalPoints) || 0,
      uniqueClients: parseInt(stats.uniqueClients) || 0,
      avgPointsPerTransaction: parseFloat(stats.avgPointsPerTransaction) || 0,
      topClients,
      period: { startDate: query.startDate, endDate: query.endDate }
    };
  }
  async handleReferral(newClientId: string, referralCode: string): Promise<void> {
    const referrer = await this.ledgerRepository.manager.getRepository('User').findOne({
      where: { referralCode },
    });

    if (!referrer) return;

    // Link the new client to the referrer
    await this.ledgerRepository.manager.getRepository('User').update(newClientId, {
      referredById: (referrer as any).id,
    });

    // Award points to referrer (e.g., 50 points = $5)
    await this.awardPoints(
      (referrer as any).id,
      null as any, // General loyalty, not specific to a clinic if not known
      50,
      `Referral bonus for inviting a new friend`,
    );

    // Award points to the new client
    await this.awardPoints(
      newClientId,
      null as any,
      50,
      `Welcome bonus for using a referral code`,
    );
  }
}