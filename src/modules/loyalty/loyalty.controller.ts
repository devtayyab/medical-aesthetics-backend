import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  ForbiddenException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags, ApiOperation } from '@nestjs/swagger';
import { LoyaltyService } from './loyalty.service';
import { RedeemPointsDto } from './dto/redeem-points.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

@ApiTags('Loyalty')
@Controller('loyalty')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class LoyaltyController {
  constructor(private readonly loyaltyService: LoyaltyService) {}

  // A plain client may only ever act on their own loyalty account; staff may pass any clientId.
  private scopedClientId(requestedClientId: string, user: any): string {
    return String(user?.role || '').toLowerCase() === 'client' ? user.id : requestedClientId;
  }

  // BeautyDoctors staff may open any customer's points. A clinic account only those of a customer
  // who has an appointment at one of its own clinics, and only for that clinic.
  private async assertMayAct(user: any, clientId: string, clinicId?: string): Promise<void> {
    const role = String(user?.role || '').toLowerCase();
    if (['client', 'admin', 'super_admin', 'manager', 'salesperson'].includes(role)) return;
    if (!(await this.loyaltyService.clinicAccountServesClient(user.id, clientId, clinicId))) {
      throw new ForbiddenException('You do not have access to this customer.');
    }
  }

  @Get('catalog')
  @ApiOperation({ summary: 'Get active rewards catalog from DB' })
  getCatalog() {
    return this.loyaltyService.getRewardsCatalog();
  }

  @Get(':clientId')
  @ApiOperation({ summary: 'Get client loyalty balance and tier' })
  async getBalance(
    @Param('clientId') clientId: string,
    @Request() req: any,
    @Query('clinicId') clinicId?: string,
  ) {
    await this.assertMayAct(req.user, clientId, clinicId);
    return this.loyaltyService.getClientBalance(this.scopedClientId(clientId, req.user), clinicId);
  }

  @Get(':clientId/history')
  @ApiOperation({ summary: 'Get loyalty transaction history' })
  async getHistory(
    @Param('clientId') clientId: string,
    @Request() req: any,
    @Query('clinicId') clinicId?: string,
  ) {
    await this.assertMayAct(req.user, clientId, clinicId);
    return this.loyaltyService.getTransactionHistory(this.scopedClientId(clientId, req.user), clinicId);
  }

  @Post('redeem')
  @ApiOperation({ summary: 'Redeem points for discount' })
  async redeemPoints(@Body() redeemPointsDto: RedeemPointsDto, @Request() req: any) {
    await this.assertMayAct(req.user, redeemPointsDto.clientId, redeemPointsDto.clinicId);
    return this.loyaltyService.redeemPoints(
      this.scopedClientId(redeemPointsDto.clientId, req.user),
      redeemPointsDto.clinicId,
      redeemPointsDto.points,
      redeemPointsDto.description,
      req.user?.id,
    );
  }
}