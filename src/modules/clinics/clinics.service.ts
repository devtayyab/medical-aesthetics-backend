import { Injectable, NotFoundException, BadRequestException, ForbiddenException, ConflictException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  CreateClinicProfileDto,
  UpdateClinicProfileDto,
  AvailabilitySettingsDto,
  CreateServiceDto,
  UpdateServiceDto,
} from './dto/clinic.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Clinic } from './entities/clinic.entity';
import { Service } from './entities/service.entity';
import { Treatment } from './entities/treatment.entity';
import { TreatmentCategory } from './entities/treatment-category.entity';
import { Review } from './entities/review.entity';
import { ClinicOwnership } from '../crm/entities/clinic-ownership.entity';
import { TreatmentStatus } from './enums/treatment-status.enum';
import { Repository, DeepPartial, In, IsNull, ILike } from 'typeorm';
import { getPaidRevenueTotal } from '../payments/revenue.util';
import { User } from '../users/entities/user.entity';
import { UserRole } from '../../common/enums/user-role.enum';
import { Appointment } from '../bookings/entities/appointment.entity';
import { ReviewStatus } from './enums/review-status.enum';
import { AppointmentStatus } from '../../common/enums/appointment-status.enum';

import { AgentClinicAccess } from '../crm/entities/agent-clinic-access.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { CLINIC_BANK_FIELDS, stripUserPersonalData, publicDisplayName } from '../../common/utils/privacy.util';
import { AccountLinksService } from '../users/account-links.service';
import { foldSql, foldText } from '../../common/utils/name-search.util';
import { assertPasswordPolicy } from '../../common/utils/password-policy.util';

@Injectable()
export class ClinicsService {
  constructor(
    @InjectRepository(Clinic)
    private clinicsRepository: Repository<Clinic>,
    @InjectRepository(ClinicOwnership)
    private readonly clinicOwnershipRepository: Repository<ClinicOwnership>,
    @InjectRepository(Service)
    private servicesRepository: Repository<Service>,
    @InjectRepository(Treatment)
    private treatmentsRepository: Repository<Treatment>,
    @InjectRepository(TreatmentCategory)
    private categoryRepository: Repository<TreatmentCategory>,
    @InjectRepository(Review)
    private reviewsRepository: Repository<Review>,
    @InjectRepository(User)
    private usersRepository: Repository<User>,
    @InjectRepository(Appointment)
    private appointmentsRepository: Repository<Appointment>,
    @InjectRepository(AgentClinicAccess)
    private agentAccessRepository: Repository<AgentClinicAccess>,
    private eventEmitter: EventEmitter2,
    private notificationsService: NotificationsService,
    private accountLinks: AccountLinksService,
  ) { }

  /** Admin, or the clinic owner of this clinic (primary owner, co-owner or assigned owner). */
  private isClinicOwnerOrAdmin(user: any, clinic: Clinic): boolean {
    if (!user || !clinic) return false;
    const r = (user.role || '').toLowerCase();
    if (r === 'admin' || r === 'super_admin') return true;
    if (r !== 'clinic_owner') return false;
    return (
      clinic.ownerId === user.id ||
      user.assignedClinicId === clinic.id ||
      (Array.isArray(clinic.owners) && clinic.owners.some((o) => o?.id === user.id))
    );
  }

  /** BD staff and clinic-side staff may see staff contact details; clients and anonymous callers may not. */
  private isStaffUser(user: any): boolean {
    const r = (user?.role || '').toLowerCase();
    return ['admin', 'super_admin', 'manager', 'salesperson', 'clinic_owner', 'doctor', 'secretariat'].includes(r);
  }

  sanitizeClinic(clinic: Clinic, user?: any): Clinic {
    if (!clinic) return clinic;

    // 1. Bank details: only the clinic owner and admins. (Columns are select: false, this is a second guard.)
    if (!this.isClinicOwnerOrAdmin(user, clinic)) {
      CLINIC_BANK_FIELDS.forEach((f) => delete (clinic as any)[f]);
    }

    // 2. Doctor/Owner personal email, phone and lastLoginAt NEVER go to clients or anonymous callers
    if (!this.isStaffUser(user)) {
      if (clinic.owner) clinic.owner = stripUserPersonalData(clinic.owner);
      if (Array.isArray(clinic.owners)) clinic.owners = clinic.owners.map((o) => stripUserPersonalData(o));
    }

    // 3. Treatment prices: if not logged in, strip all treatment prices
    if (!user && Array.isArray(clinic.services)) {
      clinic.services.forEach((s) => {
        (s as any).price = null;
        (s as any).depositAmount = null;
      });
    }

    return clinic;
  }

  async search(params: {
    location?: string;
    category?: string;
    search?: string;
    lat?: number;
    lng?: number;
    limit?: number;
    offset?: number;
    search_date?: string;
    search_time_window?: string;
    sortBy?: string;
  }, user?: any): Promise<{ clinics: Clinic[]; treatments: any[]; total: number; totalClinics: number; totalTreatments: number; offset: number }> {
    // 1. Search for Clinics
    const clinicQb = this.clinicsRepository.createQueryBuilder('clinic')
      .innerJoinAndSelect('clinic.services', 'services', "services.isActive = :sActive AND services.price > 0 AND (services.metadata->>'approvalStatus' IS NULL OR services.metadata->>'approvalStatus' = 'APPROVED')", { sActive: true })
      .leftJoinAndSelect('services.treatment', 'treatment')
      .where('clinic.isActive = :isActive', { isActive: true })
      .andWhere("(clinic.address->>'country' != :cyprus OR clinic.address->>'country' IS NULL)", { cyprus: 'Cyprus' });

    if (params.location) {
      clinicQb.andWhere(
        '(clinic.address->>\'city\' ILIKE :location OR clinic.address->>\'state\' ILIKE :location)',
        { location: `%${params.location}%` }
      );
    }

    if (params.search || params.category) {
      clinicQb.leftJoinAndSelect('treatment.categoryRef', 'categoryRef');
      clinicQb.leftJoin('categoryRef.parent', 'categoryParent');
    }

    // Accents and case never decide a match: «αποτρίχωση» finds «ΑΠΟΤΡΙΧΩΣΗ» and the reverse.
    // Both sides go through the same folding (lower case, no accents, final sigma as sigma).
    const normalizeGreek = (str: string) => foldText(str).trim();

    const sqlTranslate = (field: string) => foldSql(field);

    // Category filter. A category ID (home page tiles) matches that category and its
    // subcategories exactly; a name keeps the older "contains" match on the category names.
    const categoryId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(params.category || '').trim())
      ? String(params.category).trim()
      : null;
    const applyCategoryFilter = (qb: any) => {
      if (!params.category) return;
      if (categoryId) {
        qb.andWhere('(treatment.categoryId = :categoryId OR categoryRef.parentId = :categoryId)', { categoryId });
        return;
      }
      const normalizedCategory = normalizeGreek(params.category);
      const categoryParam = `%${normalizedCategory}%`;
      const categoryParamDash = `%${normalizedCategory.replace(/\s+/g, '-')}%`;
      qb.andWhere(
        `(${sqlTranslate('treatment.category')} ILIKE :categoryParam OR ${sqlTranslate('categoryRef.name')} ILIKE :categoryParam OR ${sqlTranslate('categoryParent.name')} ILIKE :categoryParam OR REPLACE(${sqlTranslate('treatment.category')}, ' ', '-') ILIKE :categoryParamDash OR REPLACE(${sqlTranslate('categoryRef.name')}, ' ', '-') ILIKE :categoryParamDash OR REPLACE(${sqlTranslate('categoryParent.name')}, ' ', '-') ILIKE :categoryParamDash)`,
        { categoryParam, categoryParamDash },
      );
    };

    if (params.search) {
      const normalizedSearch = normalizeGreek(params.search);
      const searchTerm = `%${normalizedSearch}%`;
      const searchNoSpace = `%${normalizedSearch.replace(/\s+/g, '')}%`;
      clinicQb.andWhere(
        `(${sqlTranslate('clinic.name')} ILIKE :searchTerm OR ${sqlTranslate('treatment.name')} ILIKE :searchTerm OR ${sqlTranslate('treatment.category')} ILIKE :searchTerm OR ${sqlTranslate('categoryRef.name')} ILIKE :searchTerm OR REPLACE(${sqlTranslate('treatment.name')}, ' ', '') ILIKE :searchNoSpace OR REPLACE(${sqlTranslate('treatment.category')}, ' ', '') ILIKE :searchNoSpace OR REPLACE(${sqlTranslate('categoryRef.name')}, ' ', '') ILIKE :searchNoSpace)`,
        { searchTerm, searchNoSpace }
      );
    }

    applyCategoryFilter(clinicQb);

    // --- Availability Filtering (Rule 2) ---
    if (params.search_date) {
      const searchDate = new Date(params.search_date);
      const dayName = searchDate.toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();
      
      // SQL to check if clinic is open on that day (JSON businessHours)
      clinicQb.andWhere(
        `CAST(clinic.businessHours->:dayName->>'isOpen' AS BOOLEAN) = true`,
        { dayName }
      );

      if (params.search_time_window) {
        // Simple logic: If they search morning/afternoon, we can optionally prioritize or strictly filter
        // For now, let's just ensure they are open during that window's likely hours
        let startLimit = '00:00';
        let endLimit = '23:59';
        
        if (params.search_time_window === 'morning') { startLimit = '08:00'; endLimit = '12:00'; }
        else if (params.search_time_window === 'afternoon') { startLimit = '12:00'; endLimit = '17:00'; }
        else if (params.search_time_window === 'evening') { startLimit = '17:00'; endLimit = '22:00'; }

        // Ensure clinic hours overlap with the requested window
        clinicQb.andWhere(
          `clinic.businessHours->:dayName->>'open' <= :endLimit AND clinic.businessHours->:dayName->>'close' >= :startLimit`,
          { dayName, startLimit, endLimit }
        );
      }
    }

    const lat = params.lat ? parseFloat(params.lat as any) : null;
    const lng = params.lng ? parseFloat(params.lng as any) : null;

    const serviceQb = this.servicesRepository.createQueryBuilder('service')
      .leftJoinAndSelect('service.treatment', 'treatment')
      .leftJoinAndSelect('treatment.categoryRef', 'categoryRef')
      .leftJoin('categoryRef.parent', 'categoryParent')
      .leftJoinAndSelect('service.clinic', 'clinic')
      .where("service.isActive = :sActive AND service.price > 0 AND clinic.isActive = :cActive AND (service.metadata->>'approvalStatus' IS NULL OR service.metadata->>'approvalStatus' = 'APPROVED')", {
        sActive: true,
        cActive: true
      })
      .andWhere('treatment.isActive = :tActive', { tActive: true })
      .andWhere("LOWER(CAST(treatment.status AS text)) = 'approved'")
      .andWhere("(clinic.address->>'country' != :cyprus OR clinic.address->>'country' IS NULL)", { cyprus: 'Cyprus' });

    if (params.search) {
      const normalizedSearch = normalizeGreek(params.search);
      const searchTerm = `%${normalizedSearch}%`;
      const searchNoSpace = `%${normalizedSearch.replace(/\s+/g, '')}%`;
      serviceQb.andWhere(
        `(${sqlTranslate('treatment.name')} ILIKE :searchTerm OR ${sqlTranslate('treatment.category')} ILIKE :searchTerm OR ${sqlTranslate('categoryRef.name')} ILIKE :searchTerm OR ${sqlTranslate('treatment.shortDescription')} ILIKE :searchTerm OR REPLACE(${sqlTranslate('treatment.name')}, ' ', '') ILIKE :searchNoSpace OR REPLACE(${sqlTranslate('treatment.category')}, ' ', '') ILIKE :searchNoSpace OR REPLACE(${sqlTranslate('categoryRef.name')}, ' ', '') ILIKE :searchNoSpace)`,
        { searchTerm, searchNoSpace }
      );
    }

    applyCategoryFilter(serviceQb);

    if (params.location) {
      serviceQb.andWhere(
        '(clinic.address->>\'city\' ILIKE :location OR clinic.address->>\'state\' ILIKE :location)',
        { location: `%${params.location}%` }
      );
    }

    if (params.search_date) {
      const searchDate = new Date(params.search_date);
      const dayName = searchDate.toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();
      serviceQb.andWhere(
        `CAST(clinic.businessHours->:dayName->>'isOpen' AS BOOLEAN) = true`,
        { dayName }
      );
    }

    if ((params as any).rating) {
      const minRating = parseFloat((params as any).rating.replace('-plus', ''));
      if (!isNaN(minRating)) {
        clinicQb.andWhere('clinic.rating >= :minRating', { minRating });
        serviceQb.andWhere('clinic.rating >= :minRating', { minRating });
      }
    }

    if (lat && lng) {
      const distanceSql = `(6371 * acos(cos(radians(:lat)) * cos(radians(clinic.latitude)) * cos(radians(clinic.longitude) - radians(:lng)) + sin(radians(:lat)) * sin(radians(clinic.latitude))))`;
      clinicQb.addSelect(distanceSql, 'clinic_distance');
      serviceQb.addSelect(distanceSql, 'clinic_distance');
      clinicQb.setParameter('lat', lat).setParameter('lng', lng);
      serviceQb.setParameter('lat', lat).setParameter('lng', lng);
    }

    // --- New Filters Logic ---
    if ((params as any).brand) {
      clinicQb.andWhere('clinic.description ILIKE :brand', { brand: `%${(params as any).brand}%` });
      serviceQb.andWhere('clinic.description ILIKE :brand', { brand: `%${(params as any).brand}%` });
    }

    if ((params as any).salon_type) {
      clinicQb.andWhere('clinic.type ILIKE :salonType', { salonType: `%${(params as any).salon_type}%` });
      serviceQb.andWhere('clinic.type ILIKE :salonType', { salonType: `%${(params as any).salon_type}%` });
    }

    if ((params as any).instant_offer) {
      clinicQb.andWhere('clinic.hasInstantOffer = :instantOffer', { instantOffer: true });
      serviceQb.andWhere('clinic.hasInstantOffer = :instantOffer', { instantOffer: true });
    }

    // Apply Sorting logic
    if (params.sortBy === 'distance' && lat && lng) {
      clinicQb.orderBy('clinic_distance', 'ASC');
      serviceQb.orderBy('clinic_distance', 'ASC');
    } else if (params.sortBy === 'price-asc') {
      serviceQb.orderBy('service.price', 'ASC');
    } else if (params.sortBy === 'price-desc') {
      serviceQb.orderBy('service.price', 'DESC');
    } else if (params.sortBy === 'rating') {
      clinicQb.orderBy('clinic.rating', 'DESC');
      serviceQb.orderBy('clinic.rating', 'DESC');
    } else if (params.sortBy === 'alphabetical') {
      clinicQb.orderBy('clinic.name', 'ASC');
      serviceQb.orderBy('clinic.name', 'ASC');
    } else {
      // Default per lawyer terms: alphabetical order with no paid placement
      clinicQb.orderBy('clinic.name', 'ASC');
      serviceQb.orderBy('clinic.name', 'ASC');
    }

    try {
      const totalClinics = await clinicQb.getCount();
      const { entities: clinics, raw: rawResults } = await clinicQb
        .take(params.limit || 50)
        .skip(params.offset || 0)
        .getRawAndEntities();

      clinics.forEach((clinic) => {
        // Calculate minPrice from active services
        if (clinic.services && clinic.services.length > 0) {
          const prices = clinic.services
            .filter(s => s.isActive)
            .map(s => Number(s.price))
            .filter(p => !isNaN(p));

          if (prices.length > 0) {
            (clinic as any).minPrice = Math.min(...prices);
          }
        }

        // Find the corresponding raw result by ID for distance
        const raw = rawResults.find(r => r.clinic_id === clinic.id || r.id === clinic.id || r.clinic_id_id === clinic.id);

        if (raw) {
          const distAttr = Object.keys(raw).find(k => k.toLowerCase().includes('distance'));
          if (distAttr && raw[distAttr] !== null) {
            (clinic as any).distance = parseFloat(raw[distAttr]);
          }
        }
      });

      // Fetch all matching active services BEFORE deduplicating by master treatment ID.
      // Applying take(50) here previously cut off services beyond row 50 (out of 400+ active services),
      // hiding treatments like Hydrafacial, Tummy Tuck, Gynecomastia, and Facial Spider Veins on /search.
      const services = await serviceQb.getMany();

      // Transform services to Treatment Master records and DEDUPLICATE by master treatment ID.
      // Each unique treatment appears once, showing the lowest price across all clinics.
      const treatmentMap = new Map<string, any>();
      for (const s of services) {
        const masterId = s.treatment?.id || s.id;
        const existing = treatmentMap.get(masterId);
        const thisPrice = Number(s.price) || 0;

        if (!existing) {
          treatmentMap.set(masterId, {
            ...s.treatment,
            id: masterId,
            serviceId: s.id,
            masterTreatmentId: masterId,
            category: s.treatment?.categoryRef?.name || s.treatment?.category || 'Γενική Αισθητική',
            fromPrice: thisPrice,
            durationMinutes: s.durationMinutes,
            clinicId: s.clinicId,
            availableAt: [s.clinic?.name].filter(Boolean),
            clinicsCount: 1,
            singleClinicId: s.clinicId,
            singleServiceId: s.id,
            imageUrl: s.imageUrl || s.treatment?.imageUrl,
          });
        } else {
          // Merge: keep lowest price, accumulate clinic names & count
          if (thisPrice > 0 && (existing.fromPrice === 0 || thisPrice < existing.fromPrice)) {
            existing.fromPrice = thisPrice;
            existing.durationMinutes = s.durationMinutes;
            existing.clinicId = s.clinicId;
            existing.singleClinicId = s.clinicId;
            existing.singleServiceId = s.id;
          }
          const clinicName = s.clinic?.name;
          if (clinicName && !existing.availableAt.includes(clinicName)) {
            existing.availableAt.push(clinicName);
          }
          existing.clinicsCount = (existing.clinicsCount || 1) + 1;
        }
      }

      // Also query active, approved master catalog treatments so newly created treatments
      // always appear in Search and Category views even before a clinic adds an active service for them
      // (skip when clinic-only filters like location/date/rating are active so results match those clinics).
      const hasClinicOnlyFilter = Boolean(
        params.location ||
        params.search_date ||
        (params as any).rating ||
        (params as any).brand ||
        (params as any).salon_type ||
        (params as any).instant_offer,
      );

      if (!hasClinicOnlyFilter) {
        const masterTreatmentQb = this.treatmentsRepository.createQueryBuilder('treatment')
          .leftJoinAndSelect('treatment.categoryRef', 'categoryRef')
          .leftJoin('categoryRef.parent', 'categoryParent')
          .where('treatment.isActive = :tActive', { tActive: true })
          .andWhere("LOWER(CAST(treatment.status AS text)) = 'approved'");

        if (params.search) {
          const normalizedSearch = normalizeGreek(params.search);
          const searchTerm = `%${normalizedSearch}%`;
          const searchNoSpace = `%${normalizedSearch.replace(/\s+/g, '')}%`;
          masterTreatmentQb.andWhere(
            `(${sqlTranslate('treatment.name')} ILIKE :searchTerm OR ${sqlTranslate('treatment.category')} ILIKE :searchTerm OR ${sqlTranslate('categoryRef.name')} ILIKE :searchTerm OR ${sqlTranslate('treatment.shortDescription')} ILIKE :searchTerm OR REPLACE(${sqlTranslate('treatment.name')}, ' ', '') ILIKE :searchNoSpace OR REPLACE(${sqlTranslate('treatment.category')}, ' ', '') ILIKE :searchNoSpace OR REPLACE(${sqlTranslate('categoryRef.name')}, ' ', '') ILIKE :searchNoSpace)`,
            { searchTerm, searchNoSpace }
          );
        }

        applyCategoryFilter(masterTreatmentQb);

        const masterTreatments = await masterTreatmentQb
          .orderBy('treatment.sortOrder', 'ASC')
          .addOrderBy('treatment.name', 'ASC')
          .getMany();
        for (const mt of masterTreatments) {
          if (!treatmentMap.has(mt.id)) {
            treatmentMap.set(mt.id, {
              ...mt,
              id: mt.id,
              masterTreatmentId: mt.id,
              category: mt.categoryRef?.name || mt.category || 'Γενική Αισθητική',
              fromPrice: 0,
              durationMinutes: 30,
              availableAt: [],
              clinicsCount: 0,
              imageUrl: mt.imageUrl,
            });
          }
        }
      }

      let processedTreatments = Array.from(treatmentMap.values());

      // Sort deduplicated treatments consistently (default alphabetical A-Z with no paid placement)
      if (params.sortBy === 'price-asc') {
        processedTreatments.sort((a, b) => {
          const pa = a.fromPrice > 0 ? a.fromPrice : Number.POSITIVE_INFINITY;
          const pb = b.fromPrice > 0 ? b.fromPrice : Number.POSITIVE_INFINITY;
          return pa !== pb ? pa - pb : String(a.name || '').localeCompare(String(b.name || ''), 'el', { sensitivity: 'base' });
        });
      } else if (params.sortBy === 'price-desc') {
        processedTreatments.sort((a, b) => {
          const pa = a.fromPrice || 0;
          const pb = b.fromPrice || 0;
          return pa !== pb ? pb - pa : String(a.name || '').localeCompare(String(b.name || ''), 'el', { sensitivity: 'base' });
        });
      } else if (params.sortBy === 'alphabetical' || !params.sortBy) {
        processedTreatments.sort((a, b) =>
          String(a.name || '').localeCompare(String(b.name || ''), 'el', { sensitivity: 'base' }),
        );
      }

      // Category order set in the admin panel: main categories by their order, each followed by
      // its subcategories. The page groups the results by category in this order, whatever the
      // sort inside a group is.
      const orderedCategories = this.orderCategoriesFlat(await this.categoryRepository.find());
      const categoryRank = new Map<string, number>();
      orderedCategories.forEach((c, i) => categoryRank.set(c.id, i));
      const rankByName = new Map<string, number>();
      orderedCategories.forEach((c, i) => rankByName.set(foldText(c.name).trim(), i));
      for (const t of processedTreatments) {
        const byId = t.categoryId ? categoryRank.get(t.categoryId) : undefined;
        const byName = rankByName.get(foldText(t.category).trim());
        t.categoryOrder = byId ?? byName ?? 100000;
      }
      if (params.sortBy === 'alphabetical' || !params.sortBy) {
        // Array.sort is stable, so names stay alphabetical inside each category.
        processedTreatments.sort((a, b) => a.categoryOrder - b.categoryOrder);
      }

      const totalDeduplicatedTreatments = processedTreatments.length;
      const explicitLimit =
        params.limit !== undefined && params.limit !== null && String(params.limit) !== ''
          ? Number(params.limit)
          : undefined;
      const parsedOffset = Number(params.offset) || 0;

      if (explicitLimit && Number.isFinite(explicitLimit) && explicitLimit > 0) {
        processedTreatments = processedTreatments.slice(parsedOffset, parsedOffset + explicitLimit);
      } else if (parsedOffset > 0) {
        processedTreatments = processedTreatments.slice(parsedOffset);
      }

      // If user is NOT logged in:
      // "NOT logged in → only treatments, NO prices, NO doctor or clinic names."
      // "Logged in → doctors, clinics, prices."
      if (!user) {
        const sanitizedTreatments = processedTreatments.map((t) => ({
          ...t,
          fromPrice: null,
          availableAt: [],
          clinicsCount: 0,
          clinicId: null,
          singleClinicId: null,
          singleServiceId: null,
        }));

        return {
          clinics: [],
          treatments: sanitizedTreatments,
          total: totalDeduplicatedTreatments,
          totalClinics: 0,
          totalTreatments: totalDeduplicatedTreatments,
          offset: parsedOffset,
        };
      }

      // Logged in: sanitize clinic entities (no bank IBAN for clients, no doctor personal phone/email)
      const sanitizedClinics = clinics.map((c) => this.sanitizeClinic(c, user));

      return {
        clinics: sanitizedClinics,
        treatments: processedTreatments,
        total: totalClinics + totalDeduplicatedTreatments,
        totalClinics,
        totalTreatments: totalDeduplicatedTreatments,
        offset: parsedOffset,
      };
    } catch (error) {
      console.error('Error in ClinicsService.search:', error);
      throw error;
    }
  }

  async getTreatmentDetails(id: string, user?: any): Promise<any> {
    // Basic UUID format check to avoid 500 errors from DB
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(id)) {
      throw new BadRequestException('Invalid treatment ID format');
    }

    const treatment = await this.treatmentsRepository.findOne({
      where: { id },
      relations: ['offerings', 'offerings.clinic'],
    });

    if (!treatment) {
      throw new NotFoundException('Treatment not found');
    }

    // If NOT logged in: only treatments, NO prices, NO doctor or clinic names
    const offerings = user
      ? treatment.offerings
          .filter(o => o.isActive && o.clinic?.isActive)
          .map(o => {
            const addr: any = o.clinic.address || {};
            const fullAddress = [addr.street, addr.city, addr.zipCode].filter(Boolean).join(', ');
            const lat = Number(o.clinic.latitude);
            const lng = Number(o.clinic.longitude);
            const hasCoords = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
            const mapQuery = encodeURIComponent(
              [o.clinic.name, addr.street, addr.city, addr.zipCode].filter(Boolean).join(', ') ||
              (hasCoords ? `${lat},${lng}` : 'Athens, Greece'),
            );
            const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${mapQuery}`;
            return {
              id: o.id,
              clinicId: o.clinic.id,
              clinicName: o.clinic.name,
              location: fullAddress || addr.city || 'Location not specified',
              address: o.clinic.address,
              googleMapsUrl,
              price: o.price,
              durationMinutes: o.durationMinutes,
              latitude: o.clinic.latitude,
              longitude: o.clinic.longitude,
              rating: o.clinic.rating,
            };
          })
      : [];

    // "Book" button target: the clinic's service of the linked therapy (e.g. a consultation)
    // when bookAsTreatmentId is set and the clinic offers it, otherwise the offering itself.
    const bookingServiceByClinic = new Map<string, string>();
    let bookingServiceName: string | null = null;
    if (treatment.bookAsTreatmentId && offerings.length > 0) {
      const bookAsTreatment = await this.treatmentsRepository.findOne({ where: { id: treatment.bookAsTreatmentId } });
      if (bookAsTreatment) {
        bookingServiceName = bookAsTreatment.name;
        const bookingServices = await this.servicesRepository.find({
          where: {
            treatmentId: treatment.bookAsTreatmentId,
            clinicId: In(offerings.map(o => o.clinicId)),
            isActive: true,
          },
        });
        for (const s of bookingServices) {
          if (Number(s.price) > 0 && !bookingServiceByClinic.has(s.clinicId)) {
            bookingServiceByClinic.set(s.clinicId, s.id);
          }
        }
      }
    }

    return {
      ...treatment,
      offerings: offerings.map(o => ({
        ...o,
        bookingServiceId: bookingServiceByClinic.get(o.clinicId) || o.id,
        bookingServiceName: bookingServiceByClinic.has(o.clinicId) ? bookingServiceName : null,
      })),
    };
  }

  async getFeatured(user?: any): Promise<Clinic[]> {
    if (!user) {
      return [];
    }
    const clinics = await this.clinicsRepository.createQueryBuilder('clinic')
      .leftJoinAndSelect('clinic.services', 'services')
      .where('clinic.isActive = :isActive', { isActive: true })
      .andWhere("(clinic.address->>'country' != :cyprus OR clinic.address->>'country' IS NULL)", { cyprus: 'Cyprus' })
      .orderBy('clinic.createdAt', 'DESC')
      .take(6)
      .getMany();

    return clinics.map((c) => this.sanitizeClinic(c, user));
  }

  async getPublicCities(): Promise<string[]> {
    const clinics = await this.clinicsRepository.createQueryBuilder('clinic')
      .select('clinic.address')
      .where('clinic.isActive = :isActive', { isActive: true })
      .andWhere("(clinic.address->>'country' != :cyprus OR clinic.address->>'country' IS NULL)", { cyprus: 'Cyprus' })
      .getMany();
    const citySet = new Set<string>();
    for (const clinic of clinics) {
      const city = clinic.address?.city?.trim();
      if (city) citySet.add(city);
    }
    return Array.from(citySet).sort();
  }

  async findById(id: string, user?: any): Promise<Clinic> {
    const clinic = await this.clinicsRepository.findOne({
      where: { id, isActive: true },
      relations: ['services', 'owner', 'owners'],
    });
    if (!clinic) {
      throw new NotFoundException('Clinic not found');
    }
    return this.sanitizeClinic(clinic, user);
  }

  async findServices(clinicId: string, user?: any): Promise<any[]> {
    const services = await this.servicesRepository.createQueryBuilder('service')
      .leftJoinAndSelect('service.treatment', 'treatment')
      .where('service.clinicId = :clinicId', { clinicId })
      .andWhere('service.isActive = :isActive', { isActive: true })
      .andWhere('service.price > 0')
      .andWhere('treatment.isActive = :tIsActive', { tIsActive: true })
      .andWhere("(service.metadata->>'approvalStatus' IS NULL OR service.metadata->>'approvalStatus' = 'APPROVED')")
      .getMany();
    console.log(`[ClinicsService] Found ${services.length} active services for clinicId: ${clinicId}`);
    
    // Explicitly map name from treatment to service for UI consistency
    // If not logged in, NO prices should be exposed
    return services.map(s => {
      const item: any = {
        ...s,
        name: s.treatment?.name || 'Unnamed Service'
      };
      if (!user) {
        item.price = null;
        item.depositAmount = null;
      }
      return item;
    });
  }

  // New clinic management methods
  async createClinic(createClinicDto: CreateClinicProfileDto & { ownerId?: string; ownerIds?: string[] }): Promise<Clinic> {
    const { ownerIds, ...baseData } = createClinicDto;
    
    // Determine the primary owner
    const allOwnerIds = ownerIds || [];
    const primaryOwnerId = createClinicDto.ownerId || allOwnerIds[0];
    
    if (!primaryOwnerId) {
      throw new BadRequestException('At least one owner is required');
    }

    const clinic = this.clinicsRepository.create({
      ...baseData,
      ownerId: primaryOwnerId,
    });
    const savedClinic = await this.clinicsRepository.save(clinic);
    
    // Automatically assign the owner as staff to their own clinic for better visibility
    await this.usersRepository.update(primaryOwnerId, {
      assignedClinicId: savedClinic.id
    });

    // Populate all owners in clinic_ownership mapping table
    const uniqueOwnerIds = Array.from(new Set([primaryOwnerId, ...allOwnerIds]));
    for (const oId of uniqueOwnerIds) {
      await this.clinicOwnershipRepository.save(
        this.clinicOwnershipRepository.create({
          clinicId: savedClinic.id,
          ownerUserId: oId,
          visibilityScope: 'shared',
        })
      );
    }
    
    const finalClinic = await this.clinicsRepository.findOne({
      where: { id: savedClinic.id },
      relations: ['services', 'owner', 'owners'],
    });
    return finalClinic;
  }

  async updateClinicById(
    clinicId: string,
    updateClinicDto: UpdateClinicProfileDto & { ownerIds?: string[] },
    actorId?: string,
  ): Promise<Clinic> {
    const clinic = await this.clinicsRepository.findOne({ where: { id: clinicId } });
    if (!clinic) throw new NotFoundException('Clinic not found');

    const { ownerIds, ...baseData } = updateClinicDto;

    if (ownerIds !== undefined) {
      if (ownerIds.length === 0) {
        throw new BadRequestException('At least one owner is required');
      }
      const primaryOwnerId = ownerIds[0];
      clinic.ownerId = primaryOwnerId;

      // Update mapping table
      await this.clinicOwnershipRepository.delete({ clinicId });
      for (const oId of ownerIds) {
        await this.clinicOwnershipRepository.save(
          this.clinicOwnershipRepository.create({
            clinicId,
            ownerUserId: oId,
            visibilityScope: 'shared',
          })
        );
      }

      // Automatically assign the primary owner as staff
      await this.usersRepository.update(primaryOwnerId, {
        assignedClinicId: clinicId
      });
    }

    // Strip relation fields so TypeORM save() does NOT overwrite
    // the clinic_ownership join table with stale frontend data
    const {
      owners,
      owner,
      services,
      appointments,
      staff,
      ...safeData
    } = baseData as any;

    const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...loggedFields } = safeData;
    const beforeEdit = this.clinicDetailsSnapshot(clinic, loggedFields);
    Object.assign(clinic, safeData);
    // Ensure owners relation is NOT set on the entity before save
    // (prevents TypeORM @ManyToMany sync from reverting our inserts)
    delete (clinic as any).owners;

    const saved = await this.clinicsRepository.save(clinic);
    this.auditClinicEdit(actorId, saved, beforeEdit, loggedFields);

    const finalClinic = await this.clinicsRepository.findOne({
      where: { id: saved.id },
      relations: ['services', 'owner', 'owners'],
    });
    return this.withBankFields(finalClinic);
  }

  /** Adds the select:false bank columns to a clinic. Only for admin responses (admin edit form needs them). */
  async withBankFields(clinic: Clinic): Promise<Clinic> {
    if (!clinic) return clinic;
    const bank = await this.clinicsRepository
      .createQueryBuilder('clinic')
      .select('clinic.id')
      .addSelect(CLINIC_BANK_FIELDS.map((f) => `clinic.${f}`))
      .where('clinic.id = :id', { id: clinic.id })
      .getOne();
    CLINIC_BANK_FIELDS.forEach((f) => ((clinic as any)[f] = (bank as any)?.[f] ?? null));
    return clinic;
  }

  async updateClinicOwnershipForOwner(ownerUserId: string, clinicIds: string[]): Promise<void> {
    await this.clinicOwnershipRepository.delete({ ownerUserId });
    for (const clinicId of clinicIds) {
      await this.clinicOwnershipRepository.save(
        this.clinicOwnershipRepository.create({
          clinicId,
          ownerUserId,
          visibilityScope: 'shared',
        })
      );
    }
  }

  async findByOwnerId(ownerId: string): Promise<Clinic> {
    // 1. Check if user owns a clinic (prefer active clinics first, fall back to inactive onboarding clinics)
    const activeOwned = await this.clinicsRepository.findOne({
      where: { ownerId, isActive: true },
      relations: ['services', 'owner', 'owners'],
    });

    if (activeOwned) {
      return activeOwned;
    }

    const anyOwned = await this.clinicsRepository.findOne({
      where: { ownerId },
      relations: ['services', 'owner', 'owners'],
    });

    if (anyOwned) {
      return anyOwned;
    }

    // 2. Check if user is staff for a clinic (assignedClinicId takes priority over agent grants)
    const user = await this.usersRepository.findOne({ where: { id: ownerId } });
    if (user && user.assignedClinicId) {
      const assigned = await this.clinicsRepository.findOne({
        where: { id: user.assignedClinicId },
        relations: ['services', 'owner', 'owners'],
      });
      if (assigned) return assigned;
    }

    // 3. Check mapping table (co-ownership)
    const ownership = await this.clinicOwnershipRepository.findOne({
      where: { ownerUserId: ownerId },
    });

    if (ownership) {
      const coOwned = await this.clinicsRepository.findOne({
        where: { id: ownership.clinicId },
        relations: ['services', 'owner', 'owners'],
      });
      if (coOwned) return coOwned;
    }

    // 4. Check agent access grants (secretariat / salespeople / managers)
    const normalizedRole = String(user?.role || '').toLowerCase();
    if (normalizedRole !== UserRole.CLINIC_OWNER && normalizedRole !== UserRole.DOCTOR) {
      const agentAccess = await this.agentAccessRepository.findOne({
        where: { agentUserId: ownerId },
        relations: ['clinic'],
      });

      if (agentAccess && agentAccess.clinic) {
        const granted = await this.clinicsRepository.findOne({
          where: { id: agentAccess.clinic.id },
          relations: ['services', 'owner', 'owners'],
        });
        if (granted) return granted;
      }
    }

    throw new NotFoundException('Clinic not found for this user');
  }

  async findAllByOwner(ownerId: string): Promise<Clinic[]> {
    const user = await this.usersRepository.findOne({ where: { id: ownerId } });
    const normalizedRole = String(user?.role || '').toLowerCase();

    // 1. Get clinics directly owned (include inactive clinics so owners can configure prices during onboarding)
    const ownedClinics = await this.clinicsRepository.find({
      where: { ownerId },
      order: { isActive: 'DESC', name: 'ASC' },
    });

    const all = [...ownedClinics];

    // 2. Check if user is staff for a clinic (assignedClinicId first for secretariat/doctor)
    if (user && user.assignedClinicId && !all.find(c => c.id === user.assignedClinicId)) {
      const staffClinic = await this.clinicsRepository.findOne({ where: { id: user.assignedClinicId } });
      if (staffClinic) all.push(staffClinic);
    }

    // 3. Mapping table (co-ownership)
    const ownerships = await this.clinicOwnershipRepository.find({
      where: { ownerUserId: ownerId },
    });

    for (const o of ownerships) {
      if (!all.find(c => c.id === o.clinicId)) {
        const c = await this.clinicsRepository.findOne({ where: { id: o.clinicId } });
        if (c) all.push(c);
      }
    }

    // 4. Get clinics given explicit agent access (secretariat / salespeople / managers; not clinic_owner/doctor)
    if (normalizedRole !== UserRole.CLINIC_OWNER && normalizedRole !== UserRole.DOCTOR) {
      const agentClinics = await this.agentAccessRepository.find({
        where: { agentUserId: ownerId },
        relations: ['clinic']
      });
      agentClinics.forEach(ac => {
        if (ac.clinic && !all.find(c => c.id === ac.clinic.id)) {
          all.push(ac.clinic);
        }
      });
    }

    return all;
  }

  /**
   * Resolves a single clinic for a clinic-portal request:
   * - If `clinicId` is given: admins/managers may target any clinic; clinic accounts
   *   (clinic_owner, secretariat, doctor) may target any clinic returned by `findAllByOwner`.
   * - Otherwise falls back to the user's primary clinic via `findByOwnerId`.
   */
  async resolveClinicForUser(ownerId: string, role?: string, clinicId?: string): Promise<Clinic> {
    const normalizedRole = String(role || '').toLowerCase();
    if (clinicId) {
      // Compare case-insensitively: UserRole.SUPER_ADMIN is 'SUPER_ADMIN' (upper case), so a
      // lower-cased role never matched it and super admins were refused with 403.
      if (
        normalizedRole === String(UserRole.ADMIN).toLowerCase() ||
        normalizedRole === String(UserRole.SUPER_ADMIN).toLowerCase() ||
        normalizedRole === String(UserRole.MANAGER).toLowerCase()
      ) {
        // Admins manage any clinic, including a deactivated one (findById only returns active clinics).
        const anyClinic = await this.clinicsRepository.findOne({ where: { id: clinicId } });
        if (!anyClinic) throw new NotFoundException('Clinic not found');
        return anyClinic;
      }
      const accessible = await this.findAllByOwner(ownerId);
      const match = accessible.find((c) => c.id === clinicId);
      if (!match) {
        throw new ForbiddenException('Access denied to this clinic');
      }
      const fullClinic = await this.clinicsRepository.findOne({
        where: { id: match.id },
        relations: ['services', 'owner', 'owners'],
      });
      if (!fullClinic) throw new NotFoundException('Clinic not found');
      return fullClinic;
    }
    return this.findByOwnerId(ownerId);
  }

  async updateClinicProfile(
    ownerId: string,
    updateClinicDto: UpdateClinicProfileDto & { clinicId?: string },
    role?: string,
    clinicId?: string,
  ): Promise<Clinic> {
    const targetClinicId = clinicId || (updateClinicDto as any)?.clinicId;
    const clinic = await this.resolveClinicForUser(ownerId, role, targetClinicId);

    const { clinicId: _ignored, ...cleanDto } = updateClinicDto as any;
    const before = this.clinicDetailsSnapshot(clinic, cleanDto);
    Object.assign(clinic, cleanDto);
    const saved = await this.clinicsRepository.save(clinic);
    this.auditClinicEdit(ownerId, saved, before, cleanDto);
    return saved;
  }

  /** The current values of the clinic fields an edit is about to touch. */
  private clinicDetailsSnapshot(clinic: Clinic, incoming: Record<string, any>): Record<string, any> {
    const snapshot: Record<string, any> = {};
    for (const key of Object.keys(incoming || {})) snapshot[key] = (clinic as any)[key] ?? null;
    return snapshot;
  }

  /** Activity log entry for a change of clinic details (phone, address, hours...), changed fields only. */
  private auditClinicEdit(actorId: string | null | undefined, clinic: Clinic, before: Record<string, any>, incoming: Record<string, any>) {
    const HIDDEN = ['bankIban', 'bankBic', 'bankAccountHolder', 'bankName'];
    const was: Record<string, any> = {};
    const now: Record<string, any> = {};
    for (const key of Object.keys(incoming || {})) {
      const a = before[key] ?? null;
      const b = (clinic as any)[key] ?? null;
      if (JSON.stringify(a) === JSON.stringify(b)) continue;
      // Bank details are logged as "changed" without the numbers themselves.
      was[key] = HIDDEN.includes(key) ? '(hidden)' : a;
      now[key] = HIDDEN.includes(key) ? '(changed)' : b;
    }
    if (Object.keys(now).length === 0) return;
    this.eventEmitter.emit('audit.log', {
      userId: actorId || null,
      action: 'CLINIC_EDIT',
      resource: 'clinics',
      resourceId: clinic.id,
      changes: { before: was, after: now },
      data: { clinicId: clinic.id, clinicName: clinic.name },
    });
  }

  async updateClinicAvailability(
    ownerId: string,
    availabilitySettingsDto: AvailabilitySettingsDto,
  ): Promise<Clinic> {
    let clinic;
    if (availabilitySettingsDto.clinicId) {
        clinic = await this.findById(availabilitySettingsDto.clinicId);
    } else {
        clinic = await this.findByOwnerId(ownerId);
    }

    clinic.businessHours = availabilitySettingsDto.businessHours;
    clinic.timezone = availabilitySettingsDto.timezone;
    if (availabilitySettingsDto.slotIntervalMinutes !== undefined) {
      const parsed = Math.round(Number(availabilitySettingsDto.slotIntervalMinutes));
      if (Number.isFinite(parsed) && parsed >= 5 && parsed <= 120) {
        clinic.slotIntervalMinutes = parsed;
      }
    }

    return this.clinicsRepository.save(clinic);
  }

  async getClinicStaff(ownerId: string, role?: string, clinicId?: string): Promise<User[]> {
    let clinicIdToUse: string;

    if (clinicId) {
      clinicIdToUse = clinicId;
    } else if (role === UserRole.DOCTOR || role === UserRole.SECRETARIAT) {
      // Find clinic they are assigned to
      const user = await this.usersRepository.findOne({
        where: { id: ownerId },
        select: ['id', 'assignedClinicId'],
      });
      if (!user || !user.assignedClinicId) {
        throw new NotFoundException('Clinic assignment not found');
      }
      clinicIdToUse = user.assignedClinicId;
    } else {
      const clinic = await this.findByOwnerId(ownerId);
      clinicIdToUse = clinic.id;
    }

    // Every owner of the clinic (clinics.ownerId + all clinic_ownership rows) plus the assigned
    // staff. Co-owners are not always linked through users.assignedClinicId, so they were missing.
    const clinic = await this.clinicsRepository.findOne({
      where: { id: clinicIdToUse },
      select: ['id', 'ownerId'],
    });
    const ownerships = await this.clinicOwnershipRepository.find({ where: { clinicId: clinicIdToUse } });
    const ownerIds = [
      ...new Set([clinic?.ownerId, ...ownerships.map((o) => o.ownerUserId)].filter(Boolean) as string[]),
    ];

    // One query with OR conditions, so a user matching both is returned once.
    return this.usersRepository.find({
      where: ownerIds.length
        ? [{ assignedClinicId: clinicIdToUse }, { id: In(ownerIds) }]
        : { assignedClinicId: clinicIdToUse },
      order: { firstName: 'ASC' },
    });
  }

  async createClinicStaff(
    ownerId: string,
    role: string,
    staffData: any,
  ): Promise<User> {
    let clinic = null;

    const isAdminRequest = role === UserRole.ADMIN || role === UserRole.SUPER_ADMIN;
    const requestedRole = staffData.role || UserRole.DOCTOR;

    const rawAssignedIds: string[] = Array.isArray(staffData.assignedClinicIds)
      ? Array.from(new Set(staffData.assignedClinicIds.map((x: any) => String(x || '').trim()).filter(Boolean)))
      : [];

    // 1. If explicit clinicId (or first assignedClinicIds entry) provided, look it up
    const primaryRequestedClinicId = staffData.clinicId || rawAssignedIds[0] || null;
    if (primaryRequestedClinicId) {
      try {
        clinic = await this.findById(primaryRequestedClinicId);
      } catch (err) {
        console.warn(`[ClinicsService] Clinic with id ${primaryRequestedClinicId} not found`);
      }
      if (clinic && !isAdminRequest) {
        const myClinics = await this.findAllByOwner(ownerId);
        if (!myClinics.some((c) => c.id === clinic.id)) {
          throw new ForbiddenException('You do not have access to this clinic');
        }
      }
    }

    // 2. If no clinicId or not found, resolve from owner/caller context (non-admins, or admin creating clinic staff without explicit IDs)
    if (!clinic && !isAdminRequest) {
      try {
        clinic = await this.findByOwnerId(ownerId);
      } catch (err) {
        const owner = await this.usersRepository.findOne({
          where: { id: ownerId },
          relations: ['ownedClinics'],
        });
        if (owner?.assignedClinicId) {
          clinic = await this.findById(owner.assignedClinicId);
        } else if (owner?.ownedClinics && owner.ownedClinics.length > 0) {
          clinic = owner.ownedClinics[0];
        }
      }
    }

    // 3. Fallback for single-clinic environments (non-admins only)
    if (!clinic && !isAdminRequest) {
      const activeClinics = await this.clinicsRepository.find({ where: { isActive: true }, take: 2 });
      if (activeClinics.length === 1) {
        clinic = activeClinics[0];
      }
    }

    if (!clinic && !isAdminRequest) {
      throw new BadRequestException('Could not determine clinic to assign staff to. Please select or specify a clinic.');
    }

    // A clinic account may only place staff in its own clinic(s): every requested id is checked,
    // not just the first one.
    if (!isAdminRequest && rawAssignedIds.length > 0) {
      const mine = new Set((await this.findAllByOwner(ownerId)).map((c) => String(c.id)));
      if (rawAssignedIds.some((cid) => !mine.has(String(cid)))) {
        throw new ForbiddenException('You do not have access to this clinic');
      }
    }

    const effectiveClinicIds: string[] = Array.from(
      new Set([
        ...rawAssignedIds,
        ...(clinic?.id ? [clinic.id] : []),
      ]),
    );

    const email = typeof staffData.email === 'string' ? staffData.email.trim().toLowerCase() : '';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new BadRequestException('A valid email address is required.');
    }

    // Never touch an existing account (item 26): earlier this changed a doctor's own
    // account into a salesperson. The admin handles existing accounts from Users.
    const existingUser = await this.usersRepository
      .createQueryBuilder('user')
      .where('LOWER(user.email) = :email', { email })
      .getOne();
    if (existingUser) {
      throw new ConflictException('An account with this email already exists. Its role was not changed. Please contact the BeautyDoctors admin.');
    }

    if (!isAdminRequest) {
      // Clinics can only ask for clinic staff; anything else needs the admin.
      const clinicRoles = [UserRole.DOCTOR, UserRole.SECRETARIAT];
      if (!clinicRoles.includes(requestedRole)) {
        throw new ForbiddenException('Clinics can request doctor or secretariat accounts only.');
      }
    } else if (requestedRole === UserRole.SUPER_ADMIN && role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException('You are not allowed to assign the SUPER_ADMIN role.');
    }

    // A customer account is never created without a mobile number.
    if (String(requestedRole).toLowerCase() === UserRole.CLIENT && String(staffData.phone || '').replace(/[^0-9]/g, '').length < 8) {
      throw new BadRequestException(
        'Το κινητό τηλέφωνο είναι υποχρεωτικό για λογαριασμό πελάτη. / A mobile phone number is mandatory for a customer account.',
      );
    }

    const requester = await this.usersRepository.findOne({ where: { id: ownerId } });
    // Unusable random password: the person sets their own through the emailed link.
    const randomPassword = randomBytes(24).toString('hex');
    const adminPassword = isAdminRequest && typeof staffData.password === 'string' && staffData.password.length > 0
      ? staffData.password
      : null;
    if (adminPassword) {
      assertPasswordPolicy(adminPassword);
    }

    const primaryClinicId = effectiveClinicIds[0] || null;
    const newUser = this.usersRepository.create({
      email,
      firstName: staffData.firstName,
      lastName: staffData.lastName,
      phone: staffData.phone || '',
      role: requestedRole,
      assignedClinicId: primaryClinicId,
      passwordHash: adminPassword || randomPassword,
      // Clinic "Add staff" is only a REQUEST until an admin approves it.
      isActive: isAdminRequest,
      isEmailVerified: isAdminRequest,
      accountSetupPending: !adminPassword,
      profile: isAdminRequest
        ? undefined
        : {
            staffRequest: {
              status: 'pending',
              requestedById: ownerId,
              requestedByName: requester ? `${requester.firstName || ''} ${requester.lastName || ''}`.trim() : null,
              clinicId: primaryClinicId,
              requestedAt: new Date().toISOString(),
            },
          },
    } as any);

    const savedUser = (await this.usersRepository.save(newUser)) as unknown as User;

    // Persist ALL mapped clinics immediately on user creation so Staff Mapping
    // works reliably without having to edit the user afterwards.
    if (effectiveClinicIds.length > 0) {
      const validClinics = await this.clinicsRepository.find({ where: { id: In(effectiveClinicIds) } });
      const validIds = validClinics.map((c) => c.id);

      if (isAdminRequest && (requestedRole === UserRole.CLINIC_OWNER || requestedRole === 'clinic_owner')) {
        for (const cid of validIds) {
          const existingOwnership = await this.clinicOwnershipRepository.findOne({
            where: { clinicId: cid, ownerUserId: savedUser.id },
          });
          if (!existingOwnership) {
            await this.clinicOwnershipRepository.save(
              this.clinicOwnershipRepository.create({
                clinicId: cid,
                ownerUserId: savedUser.id,
                visibilityScope: 'shared',
              }),
            );
          }
        }
      } else {
        for (const cid of validIds) {
          const existingAccess = await this.agentAccessRepository.findOne({
            where: { agentUserId: savedUser.id, clinicId: cid },
          });
          if (!existingAccess) {
            await this.agentAccessRepository.save(
              this.agentAccessRepository.create({
                agentUserId: savedUser.id,
                clinicId: cid,
              }),
            );
          }
        }
      }

      (savedUser as any).assignedClinics = validClinics;
    } else {
      (savedUser as any).assignedClinics = [];
    }

    if (isAdminRequest && !adminPassword) {
      if (String(requestedRole).toLowerCase() === UserRole.CLIENT) {
        // A customer gets the customer invitation (ACCOUNT_INVITATION template), never the staff email.
        const result = await this.accountLinks.deliverClientInvitation(savedUser, { requestedBy: 'admin' });
        (savedUser as any).invitationSent = result.sent;
        (savedUser as any).invitationNotSentReason = result.reason || null;
      } else {
        await this.accountLinks.sendSetPasswordLink(savedUser, 'staff');
      }
    }

    if (!isAdminRequest) {
      (savedUser as any).pendingApproval = true;
      (savedUser as any).message = 'Request sent. The BeautyDoctors admin will review it; the new staff member gets an email to set a password once approved.';
    }
    return savedUser;
  }

  async removeStaff(ownerId: string, role: string, staffId: string): Promise<void> {
    const clinic = await this.findByOwnerId(ownerId);
    return this.removeStaffById(staffId, clinic.id);
  }

  async removeStaffById(staffId: string, clinicId?: string): Promise<void> {
    const staff = await this.usersRepository.findOne({
      where: { id: staffId },
    });

    if (!staff) {
      throw new NotFoundException('Staff member not found in this clinic');
    }

    staff.assignedClinicId = null;
    await this.usersRepository.save(staff);

    if (clinicId) {
      try {
        await this.clinicOwnershipRepository.delete({ clinicId, ownerUserId: staffId });
      } catch (err) {}
    }
  }

  async getClinicProviders(clinicId: string, user?: any): Promise<any[]> {
    const uniqueProviders = new Map();

    // 1. Get all staff assigned to this clinic (Doctor, Clinic Owner, Secretariat)
    const assignedStaff = await this.usersRepository.find({
      // Deactivated staff and pending staff requests are never offered for assignment.
      where: [
        { assignedClinicId: clinicId, role: UserRole.DOCTOR, isActive: true },
        { assignedClinicId: clinicId, role: UserRole.CLINIC_OWNER, isActive: true },
        { assignedClinicId: clinicId, role: UserRole.SECRETARIAT, isActive: true },
      ],
      order: { firstName: 'ASC' },
    });

    assignedStaff.forEach((user) => {
      uniqueProviders.set(user.id, {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        fullName: `${user.firstName} ${user.lastName}`.trim(),
        email: user.email,
        phone: user.phone,
        role: user.role,
        profilePictureUrl: user.profilePictureUrl,
      });
    });

    // 2. Get clinic owner (just in case they aren't marked as assigned to their own clinic)
    const clinic = await this.clinicsRepository.findOne({
      where: { id: clinicId },
      relations: ['owner'],
    });

    if (clinic?.owner) {
      const owner = clinic.owner;
      if (
        (owner.role === UserRole.DOCTOR || owner.role === UserRole.CLINIC_OWNER) &&
        owner.isActive !== false &&
        !uniqueProviders.has(owner.id)
      ) {
        uniqueProviders.set(owner.id, {
          id: owner.id,
          firstName: owner.firstName,
          lastName: owner.lastName,
          fullName: `${owner.firstName} ${owner.lastName}`.trim(),
          email: owner.email,
          phone: owner.phone,
          role: owner.role,
          profilePictureUrl: owner.profilePictureUrl,
        });
      }
    }

    // 2b. Co-owners from clinic_ownership for this clinic
    const clinicOwnerships = await this.clinicOwnershipRepository.find({
      where: { clinicId },
    });
    const missingOwnerUserIds = clinicOwnerships
      .map((co) => co.ownerUserId)
      .filter((id) => id && !uniqueProviders.has(id));

    if (missingOwnerUserIds.length > 0) {
      const coOwners = await this.usersRepository.findBy({
        id: In(missingOwnerUserIds),
        isActive: true,
      });
      for (const owner of coOwners) {
        if (!uniqueProviders.has(owner.id)) {
          uniqueProviders.set(owner.id, {
            id: owner.id,
            firstName: owner.firstName,
            lastName: owner.lastName,
            fullName: `${owner.firstName} ${owner.lastName}`.trim(),
            email: owner.email,
            phone: owner.phone,
            role: owner.role,
            profilePictureUrl: owner.profilePictureUrl,
          });
        }
      }
    }

    // 3. Visiting/shared doctors or secretariat with explicit multi-clinic access
    const agentAccess = await this.agentAccessRepository.find({
      where: { clinicId },
      relations: ['agent'],
    });
    const agentStaff = agentAccess
      .map((a) => a.agent)
      .filter(
        (u) =>
          u &&
          u.isActive !== false &&
          (u.role === UserRole.DOCTOR || u.role === UserRole.SECRETARIAT),
      );

    agentStaff.forEach((user) => {
      if (!uniqueProviders.has(user.id)) {
        uniqueProviders.set(user.id, {
          id: user.id,
          firstName: user.firstName,
          lastName: user.lastName,
          fullName: `${user.firstName} ${user.lastName}`.trim(),
          email: user.email,
          phone: user.phone,
          role: user.role,
          profilePictureUrl: user.profilePictureUrl,
        });
      }
    });

    // 4. Doctors who already have appointments at this clinic (legacy/fallback)
    const providersFromAppointments = await this.usersRepository
      .createQueryBuilder('user')
      .innerJoin('user.providerAppointments', 'appointment')
      .where('appointment.clinicId = :clinicId', { clinicId })
      .andWhere('user.role = :role', { role: UserRole.DOCTOR })
      .getMany();

    providersFromAppointments.forEach((user) => {
      if (!uniqueProviders.has(user.id)) {
        uniqueProviders.set(user.id, {
          id: user.id,
          firstName: user.firstName,
          lastName: user.lastName,
          fullName: `${user.firstName} ${user.lastName}`.trim(),
          email: user.email,
          phone: user.phone,
          role: user.role,
          profilePictureUrl: user.profilePictureUrl,
        });
      }
    });

    // Doctor's personal email/phone NEVER go to clients
    const isStaff = this.isStaffUser(user);

    return Array.from(uniqueProviders.values()).map((provider) => {
      const p = { ...provider };
      if (!isStaff) {
        delete p.email;
        delete p.phone;
      }
      return p;
    });
  }

  async getServiceProviders(clinicId: string, serviceId: string, user?: any): Promise<any[]> {
    // Get providers who have appointments for this specific service
    const providers = await this.usersRepository
      .createQueryBuilder('user')
      .innerJoin('user.providerAppointments', 'appointment')
      .where('appointment.clinicId = :clinicId', { clinicId })
      .andWhere('appointment.serviceId = :serviceId', { serviceId })
      .getMany();

    const isStaff = this.isStaffUser(user);

    // Map to the desired format: doctor's personal email/phone never go to clients
    return providers.map((u) => {
      const p: any = {
        id: u.id,
        firstName: u.firstName,
        lastName: u.lastName,
        fullName: `${u.firstName} ${u.lastName}`.trim(),
        role: u.role,
        profilePictureUrl: u.profilePictureUrl,
      };
      if (isStaff) {
        p.email = u.email;
        p.phone = u.phone;
      }
      return p;
    });
  }

  async getClinicAnalytics(clinicId: string, dateRange?: { startDate: Date; endDate: Date }): Promise<any> {
    const clinic = await this.findById(clinicId);

    const manager = this.clinicsRepository.manager;
    const aptQb = this.appointmentsRepository.createQueryBuilder('a')
      .where('a.clinicId = :clinicId', { clinicId })
      .andWhere('a.status != :deleted', { deleted: AppointmentStatus.DELETED });
    if (dateRange?.startDate && dateRange?.endDate) {
      aptQb.andWhere('a.startTime BETWEEN :startDate AND :endDate', dateRange);
    }
    const counts = await aptQb
      .select('COUNT(a.id)', 'total')
      .addSelect('COUNT(DISTINCT a.clientId)', 'clients')
      .getRawOne();

    // Revenue: shared definition (payments received, EUR, net of refunds, by payment date).
    const totalRevenue = await getPaidRevenueTotal(manager, {
      clinicId,
      startDate: dateRange?.startDate,
      endDate: dateRange?.endDate,
    });

    return {
      clinicId: clinic.id,
      clinicName: clinic.name,
      totalAppointments: Number(counts?.total || 0),
      totalRevenue,
      currency: 'EUR',
      activeClients: Number(counts?.clients || 0),
      period: dateRange || { startDate: new Date(), endDate: new Date() },
    };
  }

  // Service/Treatment Management
  async getClinicServices(ownerId: string, role?: string, clinicId?: string): Promise<Service[]> {
    const clinic = await this.resolveClinicForUser(ownerId, role, clinicId);

    return this.servicesRepository.find({
      where: { clinicId: clinic.id },
      relations: ['treatment'],
      order: { createdAt: 'DESC' },
    });
  }

  async createService(ownerId: string, role: string, serviceData: CreateServiceDto & { clinicId?: string }): Promise<Service> {
    const clinic = await this.resolveClinicForUser(ownerId, role, serviceData.clinicId);

    let treatment;
    if (serviceData.treatmentId) {
      treatment = await this.treatmentsRepository.findOne({ where: { id: serviceData.treatmentId } });
    }

    // If no treatmentId is given, we MUST have a name to link or create a treatment
    if (!treatment && !serviceData.name) {
      throw new BadRequestException('A service name or treatmentId is required to create a service');
    }

    if (!treatment && serviceData.name) {
      // Case-insensitive match so "botox" and "Botox" do not become two catalog therapies
      const cleanName = serviceData.name.trim().replace(/[%_\\]/g, (ch) => `\\${ch}`);
      treatment = await this.treatmentsRepository.findOne({
        where: { name: ILike(cleanName) }
      });

      if (!treatment) {
        treatment = this.treatmentsRepository.create({
          name: serviceData.name,
          category: serviceData.category,
          shortDescription: serviceData.shortDescription,
          fullDescription: serviceData.fullDescription,
          imageUrl: serviceData.imageUrl,
          status: TreatmentStatus.APPROVED,
        });
        await this.treatmentsRepository.save(treatment);
      }
    }

    if (!treatment) {
      throw new NotFoundException('Treatment master record not found');
    }

    // A service is never created at €0
    if (!(Number(serviceData.price) > 0)) {
      throw new BadRequestException('Please set a price greater than €0 for this service.');
    }

    const normalizedRole = String(role || '').toLowerCase();
    const isAdminAction =
      normalizedRole === String(UserRole.ADMIN).toLowerCase() ||
      normalizedRole === String(UserRole.SUPER_ADMIN).toLowerCase() ||
      normalizedRole === String(UserRole.MANAGER).toLowerCase();

    // One service per therapy per clinic: never create a duplicate
    const existing = await this.servicesRepository.findOne({
      where: { clinicId: clinic.id, treatmentId: treatment.id },
      relations: ['treatment'],
    });
    if (existing) {
      const isPlaceholder = !existing.isActive && !(Number(existing.price) > 0);
      if (!isPlaceholder) {
        throw new ConflictException('This therapy is already offered by this clinic. Edit the existing service instead.');
      }
      // A therapy linked by the admin waits as a hidden placeholder: fill it in instead of adding a second one
      existing.price = Number(serviceData.price);
      existing.durationMinutes = serviceData.durationMinutes ?? existing.durationMinutes;
      if (serviceData.imageUrl !== undefined) existing.imageUrl = serviceData.imageUrl;
      existing.isActive = (serviceData as any).isActive ?? true;
      if (isAdminAction) {
        existing.metadata = { ...(existing.metadata || {}), approvalStatus: 'APPROVED' };
      }
      if (existing.isActive) this.validateServiceForPublishing(existing);
      return this.servicesRepository.save(existing);
    }

    const service = this.servicesRepository.create({
      price: Number(serviceData.price),
      durationMinutes: Number(serviceData.durationMinutes) || 30,
      clinicId: clinic.id,
      treatmentId: treatment.id,
      imageUrl: serviceData.imageUrl,
      isActive: (serviceData as any).isActive ?? true,
      metadata: {
        ...(serviceData.metadata || {}),
        approvalStatus: isAdminAction ? 'APPROVED' : 'PENDING',
      },
    });

    // Validate but don't block creation if just metadata is missing
    if (service.isActive) {
      service.treatment = treatment;
      try {
        this.validateServiceForPublishing(service);
      } catch (error) {
        // Log the validation error but don't fail the request
        console.warn(`Service created with metadata warnings: ${error.message}`);
      }
    }

    const savedService = await this.servicesRepository.save(service);
    if (!isAdminAction) this.eventEmitter.emit('treatment.added', {
      treatment,
      clinicName: clinic.name,
      price: savedService.price,
    });
    return savedService;
  }

  async deleteService(ownerId: string, role: string, serviceId: string, clinicId?: string): Promise<void> {
    const existing = await this.servicesRepository.findOne({ where: { id: serviceId } });
    const clinic = await this.resolveClinicForUser(ownerId, role, clinicId || existing?.clinicId);

    const service = await this.servicesRepository.findOne({
      where: { id: serviceId, clinicId: clinic.id },
    });

    if (!service) {
      throw new NotFoundException('Service not found for this clinic');
    }

    // Check if there are ANY appointments for this service
    const appointmentCount = await this.appointmentsRepository.count({
      where: { serviceId },
    });

    if (appointmentCount > 0) {
      throw new BadRequestException('Cannot delete a service that has existing appointments. Please deactivate it (Hide) instead to maintain booking history.');
    }

    await this.servicesRepository.remove(service);

    this.eventEmitter.emit('audit.log', {
      userId: ownerId,
      action: 'SERVICE_DELETE',
      resource: 'services',
      resourceId: serviceId,
      data: { clinicId: clinic.id, serviceId },
    });
  }

  private validateServiceForPublishing(service: Service) {
    if (!service.treatment) {
      throw new BadRequestException('Service must be linked to a treatment master record to be active');
    }

    if (!(Number(service.price) > 0)) {
      throw new BadRequestException('This service cannot be published without a price greater than €0.');
    }

    const t = service.treatment;
    const errors: string[] = [];

    // if (!t.categoryId && !t.category) errors.push('category');
    // if (!t.shortDescription) errors.push('short description');
    // if (!t.fullDescription) errors.push('full description');
    // if (!t.imageUrl) errors.push('photo');

    if (errors.length > 0) {
      throw new BadRequestException(
        `This service cannot be published (made active) because the underlying therapy record is incomplete. Missing: ${errors.join(', ')}.`
      );
    }

    // if (t.status !== TreatmentStatus.APPROVED) {
    //   throw new BadRequestException('This therapy is pending admin approval and cannot be published yet.');
    // }
  }

  async updateService(
    ownerId: string,
    role: string,
    serviceId: string,
    updateData: UpdateServiceDto & { clinicId?: string },
  ): Promise<Service> {
    const existing = await this.servicesRepository.findOne({ where: { id: serviceId } });
    const clinic = await this.resolveClinicForUser(ownerId, role, updateData.clinicId || existing?.clinicId);

    const service = await this.servicesRepository.findOne({
      where: { id: serviceId, clinicId: clinic.id },
      relations: ['treatment'],
    });

    if (!service) {
      throw new NotFoundException('Service not found');
    }

    const before = {
      price: Number(service.price ?? 0),
      durationMinutes: service.durationMinutes,
      name: service.treatment?.name,
      isActive: service.isActive,
    };

    const normalizedRole = String(role || '').toLowerCase();
    const editedByAdmin =
      normalizedRole === String(UserRole.ADMIN).toLowerCase() ||
      normalizedRole === String(UserRole.SUPER_ADMIN).toLowerCase() ||
      normalizedRole === String(UserRole.MANAGER).toLowerCase();

    if (updateData.price !== undefined) {
      const parsedPrice = Number(updateData.price);
      if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
        throw new BadRequestException('Please set a valid price.');
      }
      service.price = parsedPrice;
    }
    if (updateData.durationMinutes !== undefined) {
      const parsedDuration = Number(updateData.durationMinutes);
      if (Number.isFinite(parsedDuration) && parsedDuration > 0) {
        service.durationMinutes = parsedDuration;
      }
    }
    if (updateData.treatmentId !== undefined && updateData.treatmentId) {
      service.treatmentId = updateData.treatmentId;
    }
    if (updateData.isActive !== undefined) {
      service.isActive = updateData.isActive;
    } else if (before.price <= 0 && !before.isActive && Number(service.price) > 0) {
      // Setting a real price on an unpriced €0 placeholder automatically activates the service.
      service.isActive = true;
    }
    if (updateData.imageUrl !== undefined) service.imageUrl = updateData.imageUrl;
    if (updateData.metadata !== undefined) service.metadata = updateData.metadata;

    // An admin editing a clinic service approves it if it was still waiting in PENDING.
    if (editedByAdmin && service.metadata?.approvalStatus === 'PENDING') {
      service.metadata = { ...(service.metadata || {}), approvalStatus: 'APPROVED' };
    }

    if (service.treatment) {
      // Only a value that really changed counts: saving a new price or duration must NEVER
      // overwrite the shared catalog record or send the therapy back to PENDING approval.
      let treatmentUpdated = false;
      const setIfChanged = (field: 'name' | 'shortDescription' | 'fullDescription' | 'category' | 'imageUrl', value: any) => {
        if (value === undefined) return;
        const incomingStr = String(value ?? '').trim();
        const existingStr = String((service.treatment as any)[field] ?? '').trim();
        // A clinic editing price/duration must never blank out an existing catalog text.
        if (!editedByAdmin && !incomingStr && existingStr) return;
        if (incomingStr === existingStr) return;
        (service.treatment as any)[field] = value;
        treatmentUpdated = true;
      };
      // The name belongs to this clinic's service. When other clinics offer the same therapy,
      // renaming it here would rename it for them too, so this service first gets its own copy
      // of the therapy; the other clinics keep the original untouched.
      const newName = typeof updateData.name === 'string' ? updateData.name.trim() : '';
      if (newName && newName !== String(service.treatment.name || '').trim()) {
        const usedByOtherClinics = await this.servicesRepository
          .createQueryBuilder('other')
          .where('other.treatmentId = :treatmentId', { treatmentId: service.treatment.id })
          .andWhere('other.clinicId <> :clinicId', { clinicId: clinic.id })
          .getCount();
        if (usedByOtherClinics > 0) {
          const { id: _id, createdAt: _c, updatedAt: _u, offerings: _o, categoryRef: _cat, ...copy } = service.treatment as any;
          const ownTreatment = await this.treatmentsRepository.save(
            this.treatmentsRepository.create({ ...copy, isFeatured: false } as Partial<Treatment>),
          );
          service.treatment = ownTreatment;
          service.treatmentId = ownTreatment.id;
        }
      }

      setIfChanged('name', updateData.name);
      setIfChanged('shortDescription', updateData.shortDescription);
      setIfChanged('fullDescription', updateData.fullDescription);
      setIfChanged('category', updateData.category);
      // Service-level photo stays on service.imageUrl; only admins update the master therapy photo here.
      if (editedByAdmin) {
        setIfChanged('imageUrl', updateData.imageUrl);
      }

      // An admin's own edit is already approved; only a clinic's catalog text edit waits for the admin.
      if (treatmentUpdated && editedByAdmin) {
        await this.treatmentsRepository.save(service.treatment);
      } else if (treatmentUpdated) {
        service.treatment.status = TreatmentStatus.PENDING;
        await this.treatmentsRepository.save(service.treatment);

        // Emit event for notification bell (treatment.edited handler in event-handlers.service.ts)
        this.eventEmitter.emit('treatment.edited', {
          treatment: service.treatment,
          clinicName: clinic.name,
          changes: {
            priceChanged: updateData.price !== undefined && before.price !== Number(updateData.price),
            newPrice: updateData.price,
          },
        });
      }
    }

    // Validate if service is active (published)
    if (service.isActive) {
      this.validateServiceForPublishing(service);
    }

    const saved = await this.servicesRepository.save(service);
    const after = {
      price: Number(saved.price ?? 0),
      durationMinutes: saved.durationMinutes,
      name: saved.treatment?.name,
      isActive: saved.isActive,
    };

    if (before.price !== after.price || before.durationMinutes !== after.durationMinutes || before.name !== after.name || before.isActive !== after.isActive) {
      this.eventEmitter.emit('audit.log', {
        userId: ownerId,
        action: 'SERVICE_EDIT',
        resource: 'services',
        resourceId: serviceId,
        changes: { before, after },
        data: { clinicId: clinic.id, serviceName: after.name },
      });
    }

    return saved;
  }

  async toggleServiceStatus(ownerId: string, role: string, serviceId: string, clinicId?: string): Promise<Service> {
    const existing = await this.servicesRepository.findOne({ where: { id: serviceId } });
    const clinic = await this.resolveClinicForUser(ownerId, role, clinicId || existing?.clinicId);

    const service = await this.servicesRepository.findOne({
      where: { id: serviceId, clinicId: clinic.id },
      relations: ['treatment'],
    });

    if (!service) {
      throw new NotFoundException('Service not found');
    }

    service.isActive = !service.isActive;

    // If trying to activate, validate
    if (service.isActive) {
      this.validateServiceForPublishing(service);
    }

    return this.servicesRepository.save(service);
  }

  async getPublicReviews(clinicId: string, query?: { limit?: number; offset?: number }): Promise<any> {
    const queryBuilder = this.reviewsRepository.createQueryBuilder('review')
      .leftJoinAndSelect('review.client', 'client')
      .where('review.clinicId = :clinicId AND review.status = :status', {
        clinicId,
        status: ReviewStatus.APPROVED,
      })
      .orderBy('review.createdAt', 'DESC');

    if (query?.limit) queryBuilder.limit(query.limit);
    if (query?.offset) queryBuilder.offset(query.offset);

    const [rows, total] = await queryBuilder.getManyAndCount();

    // Public endpoint: never expose the reviewer's email/phone; show "First L." only
    // Internal ids (which account, which appointment) are of no use to a visitor either.
    const reviews = rows.map(({ clientId, appointmentId, ...r }: any) => ({
      ...r,
      client: r.client
        ? {
            id: r.client.id,
            firstName: r.client.firstName,
            lastName: (r.client.lastName || '').charAt(0) ? `${r.client.lastName.charAt(0)}.` : '',
            fullName: publicDisplayName(r.client),
            profilePictureUrl: r.client.profilePictureUrl,
          }
        : null,
    }));

    return {
      reviews: reviews.map((r) => (r.responseHidden ? { ...r, response: null, respondedAt: null } : r)),
      total,
      limit: query?.limit,
      offset: query?.offset || 0,
    };
  }

  // Review Management
  async getClinicReviews(
    ownerId: string,
    query?: { limit?: number; offset?: number; clinicId?: string },
    role?: string,
  ): Promise<any> {
    const clinic = await this.resolveClinicForUser(ownerId, role, query?.clinicId);

    const queryBuilder = this.reviewsRepository.createQueryBuilder('review')
      .leftJoinAndSelect('review.client', 'client')
      .leftJoinAndSelect('review.appointment', 'appointment')
      .where('review.clinicId = :clinicId', { clinicId: clinic.id })
      .orderBy('review.createdAt', 'DESC');

    if (query?.limit) {
      queryBuilder.limit(query.limit);
    }

    if (query?.offset) {
      queryBuilder.offset(query.offset);
    }

    const reviews = await queryBuilder.getMany();
    const total = await queryBuilder.getCount();

    // Calculate average rating from approved reviews only
    const avgRating = await this.reviewsRepository
      .createQueryBuilder('review')
      .select('AVG(review.rating)', 'avgRating')
      .where('review.clinicId = :clinicId AND review.status = :status', {
        clinicId: clinic.id,
        status: ReviewStatus.APPROVED,
      })
      .getRawOne();

    return {
      reviews,
      total,
      averageRating: parseFloat(avgRating?.avgRating || '0'),
      limit: query?.limit,
      offset: query?.offset || 0,
    };
  }

  async respondToReview(
    ownerId: string,
    reviewId: string,
    response: string,
    role?: string,
  ): Promise<Review> {
    const review = await this.reviewsRepository.findOne({
      where: { id: reviewId },
    });

    if (!review) {
      throw new NotFoundException('Review not found');
    }

    const clinic = await this.resolveClinicForUser(ownerId, role, review.clinicId);

    if (!response || !response.trim()) {
      throw new BadRequestException('Response text is required');
    }
    review.response = response.trim();
    review.respondedAt = new Date();
    review.responseHidden = false;
    const saved = await this.reviewsRepository.save(review);

    // Replies are published without approval; admins are told so they can hide one if needed.
    this.eventEmitter.emit('review.responded', { review: saved, clinicName: clinic.name, responderId: ownerId });
    return saved;
  }

  /** Admin: hide or show the clinic's reply to a review. */
  async setReviewResponseVisibility(reviewId: string, hidden: boolean): Promise<Review> {
    const review = await this.reviewsRepository.findOne({ where: { id: reviewId } });
    if (!review) throw new NotFoundException('Review not found');
    review.responseHidden = !!hidden;
    return this.reviewsRepository.save(review);
  }

  async moderateReview(
    adminUserId: string,
    reviewId: string,
    status: ReviewStatus,
    rejectReason?: string,
  ): Promise<Review> {
    const review = await this.reviewsRepository.findOne({
      where: { id: reviewId },
      relations: ['clinic'],
    });

    if (!review) {
      throw new NotFoundException('Review not found');
    }

    review.status = status;
    if (status === ReviewStatus.APPROVED) {
      review.approvedById = adminUserId;
      review.approvedAt = new Date();
      review.rejectReason = null;
    } else if (status === ReviewStatus.REJECTED) {
      review.rejectReason = rejectReason;
      review.approvedById = null;
      review.approvedAt = null;
    }

    const savedReview = await this.reviewsRepository.save(review);

    // Recalculate clinic rating immediately
    await this.recalculateClinicRating(review.clinicId);

    return savedReview;
  }

  async getPendingReviews(query?: { limit?: number; offset?: number; status?: string }): Promise<any> {
    // Admin moderation list. Defaults to PENDING; `status=APPROVED|REJECTED|ALL` lets the admin
    // find published reviews to hide (REJECTED = hidden) or replies to hide.
    const requested = String(query?.status || ReviewStatus.PENDING).toUpperCase();
    const queryBuilder = this.reviewsRepository.createQueryBuilder('review')
      .leftJoinAndSelect('review.client', 'client')
      .leftJoinAndSelect('review.clinic', 'clinic')
      .leftJoinAndSelect('review.appointment', 'appointment')
      .orderBy('review.createdAt', 'DESC');
    if (requested !== 'ALL') {
      const status = (Object.values(ReviewStatus) as string[]).includes(requested) ? requested : ReviewStatus.PENDING;
      queryBuilder.where('review.status = :status', { status });
    }

    if (query?.limit) queryBuilder.limit(query.limit);
    if (query?.offset) queryBuilder.offset(query.offset);

    const [reviews, total] = await queryBuilder.getManyAndCount();

    return {
      reviews,
      total,
      limit: query?.limit,
      offset: query?.offset || 0,
    };
  }

  async recalculateClinicRating(clinicId: string): Promise<void> {
    const stats = await this.reviewsRepository
      .createQueryBuilder('review')
      .select([
        'COUNT(review.id) as count',
        'AVG(review.rating) as avg',
      ])
      .where('review.clinicId = :clinicId AND review.status = :status', {
        clinicId,
        status: ReviewStatus.APPROVED,
      })
      .getRawOne();

    await this.clinicsRepository.update(clinicId, {
      rating: parseFloat(stats.avg || '0'),
      reviewCount: parseInt(stats.count || '0'),
    });
  }


  async getReviewStatistics(ownerId: string, role?: string, clinicId?: string): Promise<any> {
    const clinic = await this.resolveClinicForUser(ownerId, role, clinicId);

    const stats = await this.reviewsRepository
      .createQueryBuilder('review')
      .select([
        'COUNT(review.id) as totalReviews',
        'AVG(review.rating) as avgRating',
        'COUNT(CASE WHEN review.rating = 5 THEN 1 END) as fiveStars',
        'COUNT(CASE WHEN review.rating = 4 THEN 1 END) as fourStars',
        'COUNT(CASE WHEN review.rating = 3 THEN 1 END) as threeStars',
        'COUNT(CASE WHEN review.rating = 2 THEN 1 END) as twoStars',
        'COUNT(CASE WHEN review.rating = 1 THEN 1 END) as oneStar',
      ])
      .where('review.clinicId = :clinicId AND review.status = :status', {
        clinicId: clinic.id,
        status: ReviewStatus.APPROVED,
      })
      .getRawOne();

    return {
      totalReviews: parseInt(stats.totalReviews || '0'),
      averageRating: parseFloat(stats.avgRating || '0'),
      distribution: {
        5: parseInt(stats.fiveStars || '0'),
        4: parseInt(stats.fourStars || '0'),
        3: parseInt(stats.threeStars || '0'),
        2: parseInt(stats.twoStars || '0'),
        1: parseInt(stats.oneStar || '0'),
      },
    };
  }

  async createReview(
    clinicId: string,
    clientId: string,
    rating: number,
    comment?: string,
    appointmentId?: string,
  ): Promise<Review> {
    try {
      if (!clientId) throw new BadRequestException('User ID is required');
      if (!clinicId) throw new BadRequestException('Clinic ID is required');

      // 1. Check if Clinic exists
      const clinic = await this.clinicsRepository.findOne({ where: { id: clinicId } });
      if (!clinic) throw new NotFoundException('Clinic not found');

      // 2. Check if Appointment exists and belongs to this client and clinic, and is COMPLETED
      if (!appointmentId) {
        throw new BadRequestException('Review must be linked to a completed appointment');
      }

      const appointment = await this.appointmentsRepository.findOne({
        where: {
          id: appointmentId,
          clientId,
          clinicId,
          // Completed visits are reviewable as soon as they are completed (COMPLETED or EXECUTED).
          status: In([AppointmentStatus.COMPLETED, AppointmentStatus.EXECUTED])
        }
      });

      if (!appointment) {
        throw new BadRequestException('You can only review clinics after a completed appointment');
      }

      // 3. Enforce one review per appointment
      const existingReview = await this.reviewsRepository.findOne({
        where: { appointmentId }
      });

      if (existingReview) {
        throw new BadRequestException('You have already reviewed this appointment');
      }

      const review = this.reviewsRepository.create({
        clinicId,
        clientId,
        rating,
        comment,
        appointmentId,
        status: ReviewStatus.PENDING,
      });

      const savedReview = await this.reviewsRepository.save(review);
      this.eventEmitter.emit('review.created', { review: savedReview, clinicName: clinic.name });
      return savedReview;
    } catch (error) {
      console.error('Error creating review:', error);
      if (error instanceof NotFoundException || error instanceof BadRequestException) {
        throw error;
      }
      throw new Error(`Failed to create review: ${error.message}`);
    }
  }

  // Treatment Predefined Management
  async getCategories(): Promise<TreatmentCategory[]> {
    return this.orderCategoriesFlat(await this.categoryRepository.find({ where: { isActive: true } }));
  }

  /**
   * One flat list in display order: main categories by their admin-set order (then name), each
   * followed by its own subcategories in the same way. Used wherever categories are listed
   * without the tree, so every list and dropdown shows the same order.
   */
  private orderCategoriesFlat<T extends { id: string; name: string; parentId?: string | null; sortOrder?: number }>(list: T[]): T[] {
    const cmp = (a: T, b: T) =>
      (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0) ||
      String(a.name || '').localeCompare(String(b.name || ''), 'el', { sensitivity: 'base' });
    const ids = new Set(list.map((c) => c.id));
    // A subcategory whose parent is not in the list is placed like a main category.
    const roots = list.filter((c) => !c.parentId || !ids.has(c.parentId)).sort(cmp);
    const out: T[] = [];
    for (const root of roots) {
      out.push(root);
      out.push(...list.filter((c) => c.parentId === root.id).sort(cmp));
    }
    return out;
  }

  async createManualCategory(data: { name: string; description?: string }): Promise<TreatmentCategory> {
    const category = this.categoryRepository.create({
      ...data,
      status: TreatmentStatus.APPROVED,
      isActive: true,
    });
    return this.categoryRepository.save(category);
  }

  async getTreatmentsByCategory(categoryId: string): Promise<Treatment[]> {
    return this.treatmentsRepository.find({
      where: { categoryId, isActive: true },
      order: { name: 'ASC' },
    });
  }

  /**
   * Public, two-level category tree. Returns top-level (parentId IS NULL)
   * approved+active categories, each with its approved+active `children`
   * (subcategories) nested under it. When `includeInactive` is true (admin),
   * status/active filters are dropped so the catalog can manage everything.
   * When `withTreatments` is true, each node also gets a `treatments` array of
   * its own approved+active treatments (one extra query, no per-node fetch).
   */
  async getCategoryTree(includeInactive = false, withTreatments = false): Promise<TreatmentCategory[]> {
    const where: any = {};
    if (!includeInactive) {
      where.isActive = true;
      where.status = TreatmentStatus.APPROVED;
    }
    const all = await this.categoryRepository.find({
      where,
      order: { sortOrder: 'ASC', name: 'ASC' },
    });

    const byId = new Map<string, TreatmentCategory & { children: TreatmentCategory[] }>();
    all.forEach((c) => byId.set(c.id, Object.assign(c, { children: [], treatments: [] })));

    if (withTreatments) {
      const tWhere: any = {};
      if (!includeInactive) {
        tWhere.isActive = true;
        tWhere.status = TreatmentStatus.APPROVED;
      }
      const treatments = await this.treatmentsRepository.find({
        where: tWhere,
        order: { sortOrder: 'ASC', name: 'ASC' },
      });
      treatments.forEach((t) => {
        if (t.categoryId && byId.has(t.categoryId)) {
          byId.get(t.categoryId)!.treatments.push(t);
        }
      });
    }

    const roots: TreatmentCategory[] = [];
    for (const cat of byId.values()) {
      if (cat.parentId) {
        // Only nest under a visible parent; drop orphans (parent hidden) rather
        // than promoting them to top-level and leaking a hidden subcategory.
        if (byId.has(cat.parentId)) byId.get(cat.parentId)!.children.push(cat);
      } else {
        roots.push(cat);
      }
    }
    return roots;
  }

  /**
   * Public: approved + active treatments for a category/subcategory node.
   * For a top-level category this also includes treatments that live in its
   * subcategories, so the parent surfaces everything beneath it.
   */
  async getPublicTreatmentsByCategory(categoryId: string): Promise<Treatment[]> {
    const children = await this.categoryRepository.find({ where: { parentId: categoryId }, select: ['id'] });
    const categoryIds = [categoryId, ...children.map((c) => c.id)];
    return this.treatmentsRepository.find({
      where: { categoryId: In(categoryIds), isActive: true, status: TreatmentStatus.APPROVED },
      order: { sortOrder: 'ASC', name: 'ASC' },
    });
  }

  /** Public: super-admin-curated "Top Treatments". */
  async getFeaturedTreatments(limit = 12): Promise<Treatment[]> {
    return this.treatmentsRepository.find({
      where: { isFeatured: true, isActive: true, status: TreatmentStatus.APPROVED },
      relations: ['categoryRef'],
      order: { sortOrder: 'ASC', name: 'ASC' },
      take: limit,
    });
  }

  async createManualTreatment(data: {
    name: string;
    categoryId: string;
    shortDescription?: string;
    fullDescription?: string;
    imageUrl?: string;
  }): Promise<Treatment> {
    const category = await this.categoryRepository.findOne({ where: { id: data.categoryId } });
    if (!category) throw new NotFoundException('Category not found');

    const treatment = this.treatmentsRepository.create({
      ...data,
      status: TreatmentStatus.PENDING,
      isActive: true,
      category: category.name, // Support legacy
    });

    // Admins are notified once, when the clinic adds the offer (therapy + price) for approval.
    return this.treatmentsRepository.save(treatment);
  }

  async setTreatmentStatus(treatmentId: string, status: TreatmentStatus): Promise<Treatment> {
    const treatment = await this.treatmentsRepository.findOne({ where: { id: treatmentId } });
    if (!treatment) throw new NotFoundException('Treatment not found');

    treatment.status = status;
    const saved = await this.treatmentsRepository.save(treatment);

    // One approval: deciding on the therapy also decides the clinic offers (therapy + price)
    // that wait for it, and each clinic is told the result.
    if (status === TreatmentStatus.APPROVED || status === TreatmentStatus.REJECTED) {
      const pendingServices = await this.servicesRepository
        .createQueryBuilder('service')
        .where('service.treatmentId = :treatmentId', { treatmentId })
        .andWhere("service.metadata->>'approvalStatus' = 'PENDING'")
        .getMany();
      for (const service of pendingServices) {
        await this.setServiceApprovalStatus(service.id, status === TreatmentStatus.APPROVED ? 'APPROVED' : 'REJECTED');
      }
    }
    return saved;
  }

  /** Therapies waiting for approval that are not already part of a pending clinic offer. */
  async getPendingTreatments(): Promise<Treatment[]> {
    return this.treatmentsRepository
      .createQueryBuilder('treatment')
      .leftJoinAndSelect('treatment.categoryRef', 'categoryRef')
      .where('treatment.status = :status', { status: TreatmentStatus.PENDING })
      .andWhere(`NOT EXISTS (SELECT 1 FROM services s WHERE s."treatmentId" = treatment.id AND s.metadata->>'approvalStatus' = 'PENDING')`)
      .orderBy('treatment.createdAt', 'DESC')
      .getMany();
  }

  async getPendingCategories(): Promise<TreatmentCategory[]> {
    return this.categoryRepository.find({
      where: { status: TreatmentStatus.PENDING },
      order: { createdAt: 'DESC' },
    });
  }

  async getAllCategories(query?: { search?: string; status?: TreatmentStatus }): Promise<TreatmentCategory[]> {
    const qb = this.categoryRepository.createQueryBuilder('category');
    if (query?.search) {
      qb.andWhere(`${foldSql('category.name')} LIKE :search`, { search: `%${foldText(query.search).trim()}%` });
    }
    if (query?.status) {
      qb.andWhere('category.status = :status', { status: query.status });
    }
    return this.orderCategoriesFlat(await qb.getMany());
  }

  /**
   * Validates a candidate parentId for a category. Enforces a strict two-level
   * tree: the parent must exist, must itself be top-level (no parentId), and a
   * category may not be its own parent. Returns the normalised parentId (null
   * clears it, making the category top-level).
   */
  private async resolveParentId(categoryId: string | null, parentId?: string | null): Promise<string | null> {
    if (parentId === undefined) return undefined as any; // caller didn't touch it
    if (!parentId) return null; // explicit clear -> top-level
    if (parentId === categoryId) {
      throw new BadRequestException('A category cannot be its own parent');
    }
    const parent = await this.categoryRepository.findOne({ where: { id: parentId } });
    if (!parent) throw new NotFoundException('Parent category not found');
    if (parent.parentId) {
      throw new BadRequestException('Categories can only be nested one level deep (a subcategory cannot have subcategories)');
    }
    return parentId;
  }

  async updateCategory(id: string, data: any): Promise<TreatmentCategory> {
    const category = await this.categoryRepository.findOne({ where: { id } });
    if (!category) throw new NotFoundException('Category not found');

    if ('parentId' in data) {
      const resolved = await this.resolveParentId(id, data.parentId);
      // If this category already has children, it cannot become a subcategory.
      if (resolved) {
        const childCount = await this.categoryRepository.count({ where: { parentId: id } });
        if (childCount > 0) {
          throw new BadRequestException('This category has subcategories and cannot be moved under another category');
        }
      }
      data.parentId = resolved;
    }

    const renamedFrom = data.name && data.name !== category.name ? category.name : null;

    Object.assign(category, data);
    const saved = await this.categoryRepository.save(category);

    // Keep the denormalised legacy `treatment.category` string in sync on rename,
    // otherwise treatments stay searchable only under the old name.
    if (renamedFrom) {
      await this.treatmentsRepository.update({ categoryId: id }, { category: saved.name });
    }

    return saved;
  }

  async deleteCategory(id: string): Promise<{ deleted: boolean; unmappedTreatments: number }> {
    const category = await this.categoryRepository.findOne({ where: { id } });
    if (!category) throw new NotFoundException('Category not found');

    // Deleting a top-level category also removes its subcategories. Across the
    // whole subtree we detach connected treatments instead of blocking deletion:
    // they become uncategorised (FK `categoryId` and legacy `category` string
    // both cleared) so an admin can re-map them to another category afterwards.
    const children = await this.categoryRepository.find({ where: { parentId: id }, select: ['id'] });
    const subtreeIds = [id, ...children.map((c) => c.id)];

    return this.categoryRepository.manager.transaction(async (manager) => {
      const result = await manager.createQueryBuilder()
        .update(Treatment)
        .set({ categoryId: null, category: null })
        .where('categoryId IN (:...subtreeIds)', { subtreeIds })
        .execute();

      // Deleting the parent cascades to children via FK ON DELETE CASCADE, but we
      // delete the explicit list to keep the count deterministic regardless of order.
      await manager.createQueryBuilder()
        .delete()
        .from(TreatmentCategory)
        .where('id IN (:...subtreeIds)', { subtreeIds })
        .execute();

      return { deleted: true, unmappedTreatments: result.affected || 0 };
    });
  }

  async getAllTreatmentsMaster(query?: { search?: string; status?: TreatmentStatus; categoryId?: string; isFeatured?: boolean }): Promise<Treatment[]> {
    const qb = this.treatmentsRepository.createQueryBuilder('treatment')
      .leftJoinAndSelect('treatment.categoryRef', 'category')
      .leftJoinAndSelect('treatment.offerings', 'offerings')
      .leftJoinAndSelect('offerings.clinic', 'clinic');

    if (query?.search) {
      qb.andWhere('(treatment.name ILIKE :search OR treatment.shortDescription ILIKE :search)', { search: `%${query.search}%` });
    }
    if (query?.status) {
      qb.andWhere('treatment.status = :status', { status: query.status });
    }
    if (query?.categoryId) {
      qb.andWhere('treatment.categoryId = :categoryId', { categoryId: query.categoryId });
    }
    if (query?.isFeatured !== undefined) {
      qb.andWhere('treatment.isFeatured = :isFeatured', { isFeatured: query.isFeatured });
    }

    qb.orderBy('treatment.sortOrder', 'ASC').addOrderBy('treatment.name', 'ASC');
    return qb.getMany();
  }

  async updateTreatment(id: string, data: any, actorId?: string): Promise<Treatment> {
    const treatment = await this.treatmentsRepository.findOne({ where: { id } });
    if (!treatment) throw new NotFoundException('Treatment not found');

    const { clinicIds, clinicPricing, ...treatmentData } = data;

    if (treatmentData.categoryId) {
      const category = await this.categoryRepository.findOne({ where: { id: treatmentData.categoryId } });
      if (!category) throw new NotFoundException('Category not found');
      treatment.category = category.name;
    }

    // A therapy cannot book as itself; empty means "books this therapy"
    if (treatmentData.bookAsTreatmentId !== undefined && (!treatmentData.bookAsTreatmentId || treatmentData.bookAsTreatmentId === id)) {
      treatmentData.bookAsTreatmentId = null;
    }

    Object.assign(treatment, treatmentData);
    const savedTreatment = await this.treatmentsRepository.save(treatment);

    const pricingMap = new Map<string, { price?: number; durationMinutes?: number; isActive?: boolean }>();
    if (Array.isArray(clinicPricing)) {
      for (const entry of clinicPricing) {
        if (entry?.clinicId) {
          pricingMap.set(String(entry.clinicId), entry);
        }
      }
    }

    if (clinicIds !== undefined || pricingMap.size > 0) {
      const existingServices = await this.servicesRepository.find({
        where: { treatmentId: id },
      });

      const targetClinicIds: string[] = Array.isArray(clinicIds)
        ? clinicIds
        : Array.from(new Set([...existingServices.map((s) => s.clinicId), ...pricingMap.keys()]));

      // 1. Create or update services for target clinicIds
      for (const clinicId of targetClinicIds) {
        const existing = existingServices.find(s => s.clinicId === clinicId);
        const pricing = pricingMap.get(String(clinicId));
        const hasValidPrice = pricing?.price !== undefined && Number.isFinite(Number(pricing.price)) && Number(pricing.price) >= 0;
        const parsedPrice = hasValidPrice ? Number(pricing!.price) : undefined;
        const parsedDuration =
          pricing?.durationMinutes !== undefined && Number.isFinite(Number(pricing.durationMinutes)) && Number(pricing.durationMinutes) > 0
            ? Number(pricing.durationMinutes)
            : undefined;

        if (!existing) {
          const initialPrice = parsedPrice !== undefined ? parsedPrice : 0;
          // Hidden until a price > 0 is set: never publish a €0 service
          const initialActive = initialPrice > 0 ? (pricing?.isActive ?? true) : false;
          const newService = this.servicesRepository.create({
            clinicId,
            treatmentId: id,
            price: initialPrice,
            durationMinutes: parsedDuration ?? 30,
            isActive: initialActive,
            metadata: { approvalStatus: 'APPROVED' },
          });
          const created = await this.servicesRepository.save(newService);
          if (initialPrice > 0) {
            this.eventEmitter.emit('audit.log', {
              userId: actorId || null,
              action: 'SERVICE_EDIT',
              resource: 'services',
              resourceId: created.id,
              changes: {
                before: { price: 0, durationMinutes: 30, isActive: false },
                after: { price: Number(created.price), durationMinutes: created.durationMinutes, isActive: created.isActive },
              },
              data: { clinicId, serviceName: savedTreatment.name },
            });
          }
        } else {
          const before = {
            price: Number(existing.price ?? 0),
            durationMinutes: existing.durationMinutes,
            isActive: existing.isActive,
          };
          let changed = false;

          if (parsedPrice !== undefined && parsedPrice !== before.price) {
            existing.price = parsedPrice;
            changed = true;
          }
          if (parsedDuration !== undefined && parsedDuration !== existing.durationMinutes) {
            existing.durationMinutes = parsedDuration;
            changed = true;
          }
          if (pricing?.isActive !== undefined) {
            const desiredActive = pricing.isActive && Number(existing.price) > 0;
            if (desiredActive !== existing.isActive) {
              existing.isActive = desiredActive;
              changed = true;
            }
          } else if (!existing.isActive && Number(existing.price) > 0 && (parsedPrice !== undefined || Array.isArray(clinicIds))) {
            existing.isActive = true;
            changed = true;
          } else if (existing.isActive && Number(existing.price) <= 0) {
            existing.isActive = false;
            changed = true;
          }

          if (changed) {
            const savedSvc = await this.servicesRepository.save(existing);
            this.eventEmitter.emit('audit.log', {
              userId: actorId || null,
              action: 'SERVICE_EDIT',
              resource: 'services',
              resourceId: savedSvc.id,
              changes: {
                before,
                after: {
                  price: Number(savedSvc.price ?? 0),
                  durationMinutes: savedSvc.durationMinutes,
                  isActive: savedSvc.isActive,
                },
              },
              data: { clinicId, serviceName: savedTreatment.name },
            });
          }
        }
      }

      // 2. Remove or deactivate services not in the new list (only when clinicIds was explicitly provided)
      if (Array.isArray(clinicIds)) {
        for (const existingService of existingServices) {
          if (!clinicIds.includes(existingService.clinicId)) {
            const appointmentCount = await this.appointmentsRepository.count({
              where: { serviceId: existingService.id },
            });

            if (appointmentCount > 0) {
              existingService.isActive = false;
              await this.servicesRepository.save(existingService);
            } else {
              await this.servicesRepository.remove(existingService);
            }
          }
        }
      }
    }

    return savedTreatment;
  }

  async deleteTreatment(id: string): Promise<void> {
    const offerings = await this.servicesRepository.find({ where: { treatmentId: id } });
    
    if (offerings.length > 0) {
      const serviceIds = offerings.map(o => o.id);
      const appointmentCount = await this.appointmentsRepository.count({
        where: { serviceId: In(serviceIds) }
      });
      
      if (appointmentCount > 0) {
        // Safe archiving/soft-deletion to preserve medical/financial historical data
        await this.treatmentsRepository.update(id, { isActive: false });
        for (const offering of offerings) {
          offering.isActive = false;
          await this.servicesRepository.save(offering);
        }
        return;
      }
      
      // Safely delete associated offerings since they have no bookings
      await this.servicesRepository.remove(offerings);
    }
    
    await this.treatmentsRepository.delete(id);
  }

  async createMasterTreatment(data: any, actorId?: string): Promise<Treatment> {
    const category = await this.categoryRepository.findOne({ where: { id: data.categoryId as any } });
    if (!category) throw new NotFoundException('Category not found');

    const { clinicIds, clinicPricing, ...treatmentData } = data;

    const treatment = this.treatmentsRepository.create({
      ...treatmentData,
      status: TreatmentStatus.APPROVED,
      category: category.name,
      isActive: true,
    } as DeepPartial<Treatment>) as unknown as Treatment;
    
    const savedTreatment = await this.treatmentsRepository.save(treatment);

    const pricingMap = new Map<string, { price?: number; durationMinutes?: number; isActive?: boolean }>();
    if (Array.isArray(clinicPricing)) {
      for (const entry of clinicPricing) {
        if (entry?.clinicId) pricingMap.set(String(entry.clinicId), entry);
      }
    }

    if (clinicIds && clinicIds.length > 0) {
      for (const clinicId of clinicIds) {
        const pricing = pricingMap.get(String(clinicId));
        const parsedPrice =
          pricing?.price !== undefined && Number.isFinite(Number(pricing.price)) && Number(pricing.price) > 0
            ? Number(pricing.price)
            : 0;
        const parsedDuration =
          pricing?.durationMinutes !== undefined && Number.isFinite(Number(pricing.durationMinutes)) && Number(pricing.durationMinutes) > 0
            ? Number(pricing.durationMinutes)
            : 30;
        // Hidden until a price > 0 is set: never publish a €0 service
        const service = this.servicesRepository.create({
          clinicId,
          treatmentId: savedTreatment.id,
          price: parsedPrice,
          durationMinutes: parsedDuration,
          isActive: parsedPrice > 0 ? (pricing?.isActive ?? true) : false,
          metadata: { approvalStatus: 'APPROVED' },
        });
        const created = await this.servicesRepository.save(service);
        if (parsedPrice > 0) {
          this.eventEmitter.emit('audit.log', {
            userId: actorId || null,
            action: 'SERVICE_EDIT',
            resource: 'services',
            resourceId: created.id,
            changes: {
              before: { price: 0, durationMinutes: 30, isActive: false },
              after: { price: Number(created.price), durationMinutes: created.durationMinutes, isActive: created.isActive },
            },
            data: { clinicId, serviceName: savedTreatment.name },
          });
        }
      }
    }

    return savedTreatment;
  }

  async createMasterCategory(data: DeepPartial<TreatmentCategory>): Promise<TreatmentCategory> {
    const parentId = await this.resolveParentId(null, (data as any).parentId);
    const category = this.categoryRepository.create({
      ...data,
      parentId: parentId ?? null,
      status: TreatmentStatus.APPROVED,
      isActive: true,
    } as DeepPartial<TreatmentCategory>) as unknown as TreatmentCategory;
    return await this.categoryRepository.save(category);
  }


  async getSuggestions(query: string): Promise<string[]> {
    if (!query || query.length < 1) return [];

    // Accent- and case-insensitive: «αποτρίχωση» must suggest «ΑΠΟΤΡΙΧΩΣΗ».
    const searchTerm = `%${foldText(query).trim()}%`;
    const suggestionMatch = `(${foldSql('t.name')} LIKE :term OR ${foldSql('t.category')} LIKE :term OR ${foldSql('c.name')} LIKE :term)`;

    try {
      // 1. Search in treatments that have active services
      const servicesWithTreatments = await this.servicesRepository
        .createQueryBuilder('s')
        .innerJoinAndSelect('s.treatment', 't')
        .leftJoinAndSelect('t.categoryRef', 'c')
        .where('s.isActive = :isActive', { isActive: true })
        .andWhere(suggestionMatch, { term: searchTerm })
        .limit(20)
        .getMany();

      const combined = new Set<string>();

      servicesWithTreatments.forEach((s) => {
        if (s.treatment?.name) combined.add(s.treatment.name);
        if (s.treatment?.category) combined.add(s.treatment.category);
        if (s.treatment?.categoryRef?.name) combined.add(s.treatment.categoryRef.name);
      });

      // 2. Fallback search directly in treatments
      const directTreatments = await this.treatmentsRepository
        .createQueryBuilder('t')
        .leftJoinAndSelect('t.categoryRef', 'c')
        .where('t.status = :status', { status: TreatmentStatus.APPROVED })
        .andWhere(suggestionMatch, { term: searchTerm })
        .limit(10)
        .getMany();

      directTreatments.forEach((t) => {
        if (t.name) combined.add(t.name);
        if (t.category) combined.add(t.category);
        if (t.categoryRef?.name) combined.add(t.categoryRef.name);
      });

      return Array.from(combined).slice(0, 15);
    } catch (error) {
      console.error('getSuggestions error:', error);
      return [];
    }
  }

  async getPendingServices(): Promise<Service[]> {
    return this.servicesRepository.createQueryBuilder('service')
      .leftJoinAndSelect('service.clinic', 'clinic')
      .leftJoinAndSelect('service.treatment', 'treatment')
      .leftJoinAndSelect('treatment.categoryRef', 'categoryRef')
      .where("service.metadata->>'approvalStatus' = 'PENDING'")
      .orderBy('service.createdAt', 'DESC')
      .getMany();
  }

  async setServiceApprovalStatus(serviceId: string, status: 'APPROVED' | 'REJECTED'): Promise<Service> {
    const service = await this.servicesRepository.findOne({ where: { id: serviceId }, relations: ['clinic', 'treatment'] });
    if (!service) throw new NotFoundException('Service not found');
    const previousStatus = service.metadata?.approvalStatus;

    service.metadata = {
      ...(service.metadata || {}),
      approvalStatus: status
    };

    if (status === 'REJECTED') {
      service.isActive = false;
    }

    const saved = await this.servicesRepository.save(service);

    // One approval covers the therapy and its price: a new therapy that came with this offer
    // is approved/rejected together with it.
    if (service.treatment && service.treatment.status === TreatmentStatus.PENDING) {
      service.treatment.status = status === 'APPROVED' ? TreatmentStatus.APPROVED : TreatmentStatus.REJECTED;
      await this.treatmentsRepository.save(service.treatment);
    }

    if (previousStatus !== status && service.clinicId) {
      const name = service.treatment?.name || 'Θεραπεία';
      const price = service.price != null ? ` (€${Number(service.price)})` : '';
      await this.notificationsService.notifyClinicStaff(
        service.clinicId,
        status === 'APPROVED' ? 'Η θεραπεία εγκρίθηκε' : 'Η θεραπεία απορρίφθηκε',
        status === 'APPROVED'
          ? `Η θεραπεία "${name}"${price} εγκρίθηκε και εμφανίζεται πλέον στις κρατήσεις.`
          : `Η θεραπεία "${name}"${price} δεν εγκρίθηκε. Επικοινωνήστε με την ομάδα BeautyDoctors για λεπτομέρειες.`,
        { serviceId: service.id, treatmentId: service.treatmentId, type: status === 'APPROVED' ? 'service_approved' : 'service_rejected' },
      );
    }

    return saved;
  }

  async autoConnectTreatmentCategories() {
    const treatments = await this.treatmentsRepository.find({ where: { categoryId: IsNull() } });
    const categories = await this.categoryRepository.find();
    let updated = 0;

    const normalize = (str: string) => {
      if (!str) return '';
      return str.toLowerCase().trim()
        .replace(/ά/g, 'α').replace(/έ/g, 'ε').replace(/ή/g, 'η').replace(/ί/g, 'ι')
        .replace(/ό/g, 'ο').replace(/ύ/g, 'υ').replace(/ώ/g, 'ω').replace(/ϊ/g, 'ι')
        .replace(/ϋ/g, 'υ').replace(/ΐ/g, 'ι').replace(/ΰ/g, 'υ');
    };

    for (const t of treatments) {
      if (!t.category) continue;
      const normCat = normalize(t.category);
      const matchedCat = categories.find(c => normalize(c.name) === normCat);
      if (matchedCat) {
        t.categoryId = matchedCat.id;
        await this.treatmentsRepository.save(t);
        updated++;
      }
    }
    return { success: true, updated };
  }
}