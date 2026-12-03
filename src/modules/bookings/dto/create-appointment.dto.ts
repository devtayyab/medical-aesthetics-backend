import {
  IsString,
  IsDateString,
  IsEnum,
  IsOptional,
  IsNumber,
  IsUUID,
  IsObject,
  IsBoolean,
  Min,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { AppointmentStatus } from '../../../common/enums/appointment-status.enum';

export class CreateAppointmentDto {
  @ApiProperty()
  @IsUUID()
  clinicId: string;

  @ApiProperty()
  @IsUUID()
  serviceId: string;

  @ApiProperty({ required: false, type: [String] })
  @IsOptional()
  @IsUUID('4', { each: true })
  additionalServiceIds?: string[];

  @ApiProperty()
  @IsOptional()
  @IsUUID()
  providerId?: string | null;

  @ApiProperty()
  @IsUUID()
  clientId: string;

  @ApiProperty({ example: '2025-01-20T10:00:00Z' })
  @IsDateString()
  startTime: string;

  @ApiProperty({ example: '2025-01-20T11:00:00Z', required: false })
  @IsOptional()
  @IsDateString()
  endTime?: string;

  @ApiProperty({ enum: AppointmentStatus, required: false })
  @IsOptional()
  @IsEnum(AppointmentStatus)
  @Transform(({ value }) => typeof value === 'string' ? value.toUpperCase() : value)
  status?: AppointmentStatus;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiProperty({ required: false, default: false })
  @IsOptional()
  @IsBoolean()
  disableNotifications?: boolean;

  @ApiProperty({ required: false, default: false })
  @IsOptional()
  @IsBoolean()
  sendInvitation?: boolean;

  @ApiProperty({ example: 'cash', required: false })
  @IsOptional()
  @IsString()
  paymentMethod?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  giftCardCode?: string;

  @ApiProperty({ example: 50, required: false })
  @IsOptional()
  @IsNumber()
  advancePaymentAmount?: number;

  @ApiProperty({ example: 120, required: false, description: 'Staff-only custom total price for manual bookings' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  totalAmount?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  holdId?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsObject()
  treatmentDetails?: any;

  @ApiProperty({ enum: ['clinic_own', 'platform_broker'], required: false, default: 'platform_broker' })
  @IsOptional()
  @IsEnum(['clinic_own', 'platform_broker'])
  appointmentSource?: 'clinic_own' | 'platform_broker';

  @ApiProperty({ required: false })
  @IsOptional()
  @IsUUID()
  bookedById?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsUUID()
  representativeId?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsObject()
  clientDetails?: {
    fullName: string;
    email: string;
    phone: string;
  };
}