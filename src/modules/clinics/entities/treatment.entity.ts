import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    OneToMany,
    ManyToOne,
    JoinColumn,
} from 'typeorm';
import { Service } from './service.entity';
import { TreatmentCategory } from './treatment-category.entity';
import { TreatmentStatus } from '../enums/treatment-status.enum';

@Entity('treatments')
export class Treatment {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column()
    name: string;

    @Column('text', { nullable: true })
    shortDescription: string;

    @Column('text', { nullable: true })
    fullDescription: string;

    @Column({ nullable: true })
    category: string; // Legacy / Fallback

    @Column({ nullable: true })
    categoryId: string;

    @ManyToOne(() => TreatmentCategory, (cat) => cat.treatments, { onDelete: 'SET NULL', nullable: true })
    @JoinColumn({ name: 'categoryId' })
    categoryRef: TreatmentCategory;

    @Column({
        type: 'enum',
        enum: TreatmentStatus,
        default: TreatmentStatus.APPROVED,
    })
    status: TreatmentStatus;

    @Column({ nullable: true })
    imageUrl: string;

    // Optional text shown next to the price instead of the default "Starts from" (e.g. "Ιατρική Επίσκεψη").
    @Column({ type: 'varchar', length: 60, nullable: true })
    priceLabel: string | null;

    // English version of priceLabel (e.g. "Medical Consultation").
    @Column({ type: 'varchar', length: 60, nullable: true })
    priceLabelEn: string | null;

    // When set, the public "Book" button of this therapy books the clinic's service of that
    // other therapy instead (e.g. a surgical procedure books "Medical Consultation").
    @Column({ type: 'uuid', nullable: true })
    bookAsTreatmentId: string | null;

    // Manually curated by super admin to surface in the public "Top Treatments" section.
    @Column({ default: false })
    isFeatured: boolean;

    @Column({ default: 0 })
    sortOrder: number;

    @Column({ default: true })
    isActive: boolean;

    @Column({ default: false })
    giftCardEligible: boolean;

    @CreateDateColumn()
    createdAt: Date;

    @UpdateDateColumn()
    updatedAt: Date;

    @OneToMany(() => Service, (service) => service.treatment)
    offerings: Service[];
}
