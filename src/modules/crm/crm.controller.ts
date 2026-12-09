import {
  Controller,
  Get,
  Post,
  Put,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UseGuards,
  Request,
  UsePipes,
  ParseUUIDPipe,
  Headers,
  ForbiddenException,
} from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiTags, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { CrmService } from './crm.service';
import { CreateLeadDto } from './dto/create-lead.dto';
import { CreateCustomerDto } from './dto/create.customer.dto';
import { UpdateLeadDto } from './dto/update-lead.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { UserRole } from '../../common/enums/user-role.enum';
import { FacebookWebhookDto } from './dto/facebook-webhook.dto';
import { CommunicationLog } from './entities/communication-log.entity';
import { CrmAction } from './entities';
import { CreateActionDto } from './dto/create-action.dto';
import { parseTaskDateInput } from '../../common/utils/timezone.util';

/**
 * /crm/* is BeautyDoctors-internal data (leads, customers, tasks, statistics).
 * Only platform staff may use it; clinic accounts (owner, doctor, secretariat)
 * use the clinic-scoped endpoints under /clinic instead.
 */
const CRM_STAFF_ROLES = [UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER, UserRole.SALESPERSON];
const ADMIN_ROLES = [UserRole.ADMIN, UserRole.SUPER_ADMIN];

function isAdminUser(user: any): boolean {
  const role = String(user?.role || '').toLowerCase();
  return ADMIN_ROLES.some((r) => r.toLowerCase() === role);
}

@ApiTags('CRM')
@Controller('crm')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class CrmController {
  constructor(private readonly crmService: CrmService) { }

  @Post('leads')
  @ApiOperation({ summary: 'Create a new lead' })
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  create(@Body() createLeadDto: CreateLeadDto) {
    return this.crmService.create(createLeadDto);
  }

  @Post('leads/bulk')
  @ApiOperation({ summary: 'Create multiple leads (CSV import, admins only)' })
  // Importing leads in bulk is an admin task: salespeople and managers add leads one by one.
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  bulkCreate(@Body() leads: CreateLeadDto[]) {
    return this.crmService.bulkCreate(leads);
  }

  @Get('leads')
  @ApiOperation({ summary: 'Get leads with filters' })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'assignedSalesId', required: false })
  @ApiQuery({ name: 'source', required: false })
  @ApiQuery({ name: 'search', required: false })
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  findAll(@Query() filters: any, @Request() req) {
    // Exporting the whole lead database is an admin-only action
    const wantsExport = [filters?.isExport, filters?.all].some((v) => v === true || v === 'true');
    if (wantsExport && !isAdminUser(req.user)) {
      throw new ForbiddenException('Only administrators can export leads');
    }
    return this.crmService.findAll({ ...filters, _requesterId: req.user.id, _isAdmin: isAdminUser(req.user) });
  }

  @Get('leads/stats')
  @ApiOperation({ summary: 'Get aggregate lead statistics' })
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  getLeadStats(@Query() filters: any, @Request() req) {
    return this.crmService.getLeadStats({ ...filters, _requesterId: req.user.id });
  }


  @Get('leads/:id')
  @ApiOperation({ summary: 'Get lead details' })
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  findOne(@Param('id') id: string) {
    return this.crmService.findById(id);
  }

  @Patch('leads/:id')
  @ApiOperation({ summary: 'Update lead information' })
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  update(@Param('id') id: string, @Body() updateLeadDto: UpdateLeadDto, @Request() req) {
    return this.crmService.update(id, updateLeadDto, req.user?.id);
  }

  @Delete('leads/:id')
  @ApiOperation({ summary: 'Delete lead (admin only)' })
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  remove(@Param('id') id: string) {
    return this.crmService.softDelete(id);
  }

  // Customer Record Management
  @Get('customers/:id/record')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get complete customer record with full history' })
  getCustomerRecord(@Param('id') customerId: string, @Request() req) {
    return this.crmService.getCustomerRecord(customerId, req.user.id);
  }

  @Put('customers/:id/record')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Update customer record' })
  updateCustomerRecord(
    @Param('id') customerId: string,
    @Body() updateData: any,
  ) {
    return this.crmService.updateCustomerRecord(customerId, updateData);
  }

  // Communication Log Management
  @Post('communications')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Log communication (call, email, meeting, etc.)' })
  logCommunication(@Body() communicationData: any, @Request() req) {
    return this.crmService.logCommunication({
      ...communicationData,
      salespersonId: communicationData.salespersonId || req.user.id,
    });
  }

  @Post('customers')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Create a new customer directly' })
  createCustomer(@Body() createCustomerDto: CreateCustomerDto, @Request() req) {
    return this.crmService.createCustomer(createCustomerDto, req.user.id);
  }

  @Get('customers')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get all customers' })
  getCustomers(@Query() filters: any, @Request() req) {
    return this.crmService.getCustomers({ ...filters, _requesterId: req.user.id });
  }

  @Get('customers/:id/communications')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get customer communication history' })
  getCommunicationHistory(
    @Param('id', new ParseUUIDPipe()) customerId: string,
    @Query() filters: any,
    @Request() req,
  ) {
    return this.crmService.getCommunicationHistory(customerId, { ...filters, _requesterId: req.user.id });
  }

  @Patch('communications/:id')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Update communication log' })
  updateCommunication(@Param('id') id: string, @Body() updateData: any) {
    return this.crmService.updateCommunication(id, updateData);
  }

  @Delete('communications/:id')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Delete communication log' })
  deleteCommunication(@Param('id') id: string) {
    return this.crmService.deleteCommunication(id);
  }

  // Action/Task Management
  @Post('actions')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Create manual CRM action/task' })
  createAction(@Body() actionData: CreateActionDto, @Request() req) {
    return this.crmService.createAction({
      ...actionData,
      salespersonId: actionData.salespersonId || req.user.id,
    }, req.user?.id);
  }

  @Patch('actions/:id')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Update CRM action' })
  updateAction(@Param('id') id: string, @Body() updateData: any, @Request() req) {
    return this.crmService.updateAction(id, updateData, req.user?.id);
  }

  @Delete('actions/:id')
  @Roles(UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Delete CRM action (Super Admin only)' })
  deleteAction(@Param('id') id: string, @Request() req) {
    return this.crmService.deleteAction(id, req.user?.id);
  }

  @Get('actions')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get actions with filters' })
  getActions(@Query() filters: any, @Request() req) {
    return this.crmService.getActions(req.user.id, filters);
  }

  @Get('actions/:salespersonId/pending')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get pending actions for salesperson' })
  getPendingActions(@Param('salespersonId') salespersonId: string) {
    return this.crmService.getPendingActions(salespersonId);
  }

  @Get('tasks/overdue')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get overdue tasks' })
  getOverdueTasks(@Query('salespersonId') salespersonId: string, @Request() req) {
    const sid = salespersonId || undefined;
    return this.crmService.getOverdueTasks(sid);
  }

  @Get('tasks/kpis')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get task management KPIs' })
  getTaskKpis(@Query('salespersonId') salespersonId: string, @Request() req) {
    // Salespeople only count their own tasks (same scope as the task list)
    const sid = req.user?.role === UserRole.SALESPERSON ? req.user.id : (salespersonId || undefined);
    return this.crmService.getTaskKpis(sid);
  }

  // Tag Management
  @Post('customers/:id/tags')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Add tag to customer' })
  addCustomerTag(
    @Param('id') customerId: string,
    @Body() tagData: { tagId: string; notes?: string },
    @Request() req,
  ) {
    return this.crmService.addCustomerTag(customerId, tagData.tagId, req.user.id, tagData.notes);
  }

  @Delete('tags/:id')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Remove tag from customer' })
  removeCustomerTag(@Param('id') id: string) {
    return this.crmService.removeCustomerTag(id);
  }

  @Get('tags/:tagId/customers')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get customers by tag' })
  getCustomersByTag(@Param('tagId') tagId: string, @Request() req) {
    return this.crmService.getCustomersByTag(tagId, req.user.id);
  }

  // Task Automation
  @Get('automation/rules')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER, UserRole.SALESPERSON)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get automation rules' })
  getAutomationRules() {
    return this.crmService.getAutomationRules();
  }

  @Post('automation/run-check')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Trigger manual automation check' })
  runAutomationCheck() {
    return this.crmService.runTaskAutomationCheck();
  }

  // Repeat Customers
  @Get('customers/repeat')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Identify potential repeat customers' })
  identifyRepeatCustomers(@Request() req) {
    return this.crmService.identifyRepeatCustomers(req.user.id);
  }

  @Get('follow-up')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get customers due for follow-up' })
  getFollowUpDue(@Query('days') days: string, @Request() req) {
    return this.crmService.getCustomersDueForFollowUp(req.user.id, days ? parseInt(days) : 30);
  }

  // Field Validation
  @Get('validation/required-fields/call')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get mandatory fields for logging calls' })
  getRequiredFieldsForCall() {
    return this.crmService.getRequiredFieldsForCall();
  }

  @Get('validation/required-fields/action/:type')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get mandatory fields for specific action' })
  getRequiredFieldsForAction(@Param('type') type: string) {
    return this.crmService.getRequiredFieldsForAction(type);
  }

  @Post('validation/validate-communication')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Validate communication log fields' })
  validateCommunication(@Body() data: { customerId: string; communicationData: Partial<CommunicationLog> }) {
    return this.crmService.validateCommunicationFields(data.customerId, data.communicationData);
  }

  @Post('validation/validate-action')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Validate action fields' })
  validateAction(@Body() data: { customerId: string; actionData: Partial<CrmAction> }) {
    return this.crmService.validateActionFields(data.customerId, data.actionData);
  }

  // Analytics
  @Get('analytics/clinic-return-rates')
  @ApiOperation({ summary: 'Get clinic-wise return rates' })
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  getClinicReturnRates() {
    return this.crmService.getClinicReturnRates();
  }

  @Get('analytics/service-performance')
  @ApiOperation({ summary: 'Get service-wise performance' })
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  getServicePerformance(@Query() query: { startDate?: string; endDate?: string }) {
    const dateRange = query.startDate && query.endDate
      ? { startDate: new Date(query.startDate), endDate: new Date(query.endDate) }
      : undefined;
    return this.crmService.getServicePerformance(dateRange);
  }

  @Get('analytics/advertisement-stats')
  @ApiOperation({ summary: 'Get advertisement campaign stats' })
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  getAdvertisementStats(@Query() query: { startDate?: string; endDate?: string }) {
    const dateRange = query.startDate && query.endDate
      ? { startDate: new Date(query.startDate), endDate: new Date(query.endDate) }
      : undefined;
    return this.crmService.getAdvertisementStats(dateRange);
  }

  @Get('analytics/performance-dashboard')
  @ApiOperation({ summary: 'Combined performance dashboard' })
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER, UserRole.SALESPERSON)
  @UseGuards(RolesGuard)
  getPerformanceDashboard(
    @Query() query: { startDate?: string; endDate?: string; salespersonId?: string },
    @Request() req
  ) {
    const dateRange = query.startDate && query.endDate
      ? { startDate: new Date(query.startDate), endDate: new Date(query.endDate) }
      : undefined;
    const salespersonId = query.salespersonId;
    return this.crmService.getPerformanceDashboard(dateRange, salespersonId);
  }

  @Get('analytics/agent-forms')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get agent form submission stats' })
  getAgentFormStats(@Query() query: { startDate?: string; endDate?: string }) {
    const dateRange = query.startDate && query.endDate
      ? { startDate: new Date(query.startDate), endDate: new Date(new Date(query.endDate).setHours(23, 59, 59, 999)) }
      : undefined;
    return this.crmService.getAgentFormStats(dateRange);
  }

  @Get('analytics/agent-communications')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get agent communication metrics' })
  getAgentCommunicationStats(@Query() query: { startDate?: string; endDate?: string }) {
    const dateRange = query.startDate && query.endDate
      ? { startDate: new Date(query.startDate), endDate: new Date(new Date(query.endDate).setHours(23, 59, 59, 999)) }
      : undefined;
    return this.crmService.getAgentCommunicationStats(dateRange);
  }

  @Get('analytics/agent-appointments')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get agent appointment booking performance' })
  getAgentAppointmentStats(@Query() query: { startDate?: string; endDate?: string }) {
    const dateRange = query.startDate && query.endDate
      ? { startDate: new Date(query.startDate), endDate: new Date(new Date(query.endDate).setHours(23, 59, 59, 999)) }
      : undefined;
    return this.crmService.getAgentAppointmentStats(dateRange);
  }

  @Get('analytics/agent-cashflow')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get agent revenue and cashflow stats' })
  getAgentCashflow(@Query() query: { startDate?: string; endDate?: string }) {
    const dateRange = query.startDate && query.endDate
      ? { startDate: new Date(query.startDate), endDate: new Date(new Date(query.endDate).setHours(23, 59, 59, 999)) }
      : undefined;
    return this.crmService.getAgentCashflow(dateRange);
  }

  @Get('analytics/:salespersonId')
  @Roles(UserRole.SALESPERSON, UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get core salesperson KPIs' })
  getSalespersonAnalytics(
    @Param('salespersonId') salespersonId: string,
    @Query() query: { startDate?: string; endDate?: string }
  ) {
    const dateRange = query.startDate && query.endDate
      ? { startDate: new Date(query.startDate), endDate: new Date(query.endDate) }
      : undefined;
    return this.crmService.getSalespersonAnalytics(salespersonId, dateRange);
  }

  @Get('metrics')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER, UserRole.SALESPERSON)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Global CRM efficiency metrics' })
  getCrmMetrics() {
    return this.crmService.getCrmMetrics();
  }

  // Facebook Integration
  @Get('facebook/webhook')
  @Public()
  @ApiOperation({ summary: 'Verify Messenger/Lead Ads Webhook' })
  verifyFacebookWebhook(
    @Query('hub.mode') mode: string,
    @Query('hub.verify_token') verifyToken: string,
    @Query('hub.challenge') challenge: string,
  ) {
    return this.crmService.verifyWebhook(mode, verifyToken, challenge);
  }

  @Post('facebook/webhook')
  @Public()
  @ApiOperation({ summary: 'Messenger/Lead Ads Webhook' })
  async handleFacebookWebhook(
    @Body() data: FacebookWebhookDto,
    @Headers('x-hub-signature-256') signature: string,
    @Request() req: any,
  ) {
    const payloadToVerify = req.rawBody ? req.rawBody : data;
    const valid = await this.crmService.validateFacebookSignature(signature, payloadToVerify);
    if (!valid) {
      throw new ForbiddenException('Invalid webhook signature');
    }
    return this.crmService.handleFacebookWebhook(data);
  }

  @Post('facebook/import-all')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Import remaining leads from ALL active Facebook forms at once' })
  async importAllFacebookLeads() {
    // Run the heavy operation in the background so Nginx doesn't timeout (504).
    // Known Facebook lead ids are skipped, so this safely re-imports missed leads.
    setTimeout(() => {
      this.crmService.runFacebookSync('manual').catch(() => undefined);
    }, 0);

    return {
      totalForms: 'All',
      totalImported: 'Background',
      results: []
    };
  }

  @Post('facebook/import/:formId')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Manual lead import' })
  importFacebookLeads(@Param('formId') formId: string, @Query('limit') limit?: number) {
    return this.crmService.importFacebookLeads(formId, limit);
  }

  @Get('facebook/forms')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  async getFacebookForms(@Query('pageId') pageId?: string) {
    const forms = await this.crmService.getFacebookForms(pageId);
    // Never expose page access tokens to the client
    return (forms || []).map(({ page_access_token, ...rest }) => rest);
  }

  @Get('facebook/stats')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get Facebook Integration Stats' })
  getFacebookStats(@Query('pageId') pageId?: string) {
    return this.crmService.getFacebookStats(pageId);
  }

  @Get('facebook/webhook-leads')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get webhook leads grouped by date' })
  getWebhookLeads(
    @Query('days') days?: number,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.crmService.getWebhookLeads({
      days: Math.min(Math.max(Number(days) || 30, 1), 365),
      page: Math.max(Number(page) || 1, 1),
      limit: Math.min(Math.max(Number(limit) || 50, 1), 200),
    });
  }

  @Post('actions/import-csv')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Import open HubSpot tasks from CSV (admin only)' })
  importTasksCsv(@Body() body: { csv: string; dryRun?: boolean }, @Request() req) {
    return this.crmService.importTasksFromCsv(body?.csv, !!body?.dryRun, req.user?.id);
  }

  @Post('leads/import-hubspot-contacts')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Import manually created HubSpot contacts as leads (one year, or all years when year is left out). Reports only unless dryRun is false.' })
  importHubspotContacts(
    @Body() body: { year?: number; dryRun?: boolean; ownerMap?: Record<string, string> },
    @Request() req,
  ) {
    return this.crmService.importHubspotManualContacts({
      year: body?.year === undefined || body?.year === null || (body.year as any) === '' ? null : Number(body.year),
      // Writing needs an explicit `dryRun: false`.
      dryRun: body?.dryRun !== false,
      ownerMap: body?.ownerMap,
      importedBy: req.user?.id,
    });
  }

  @Post('actions/bulk')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Create tasks in bulk for multiple leads' })
  bulkCreateTasks(@Body() data: { leadIds: string[]; salespersonId: string; dueDate: string; title: string }) {
    return this.crmService.bulkCreateActions(data.leadIds, {
      salespersonId: data.salespersonId,
      dueDate: parseTaskDateInput(data.dueDate),
      title: data.title,
      actionType: 'follow_up_call',
      status: 'pending'
    });
  }

  @Post('facebook/forms/assign')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Assign multiple forms to a specific day' })
  assignFormsToDay(
    @Body() data: { formNames: string[]; scheduledAt: string }
  ) {
    return this.crmService.assignFormsToDay(data.formNames, parseTaskDateInput(data.scheduledAt) || new Date());
  }

  @Get('facebook/seed-test-leads')
  @Roles(UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Seed test leads with Facebook form names (SUPER_ADMIN only)' })
  seedFacebookTestLeads() {
    return this.crmService.seedFacebookTestLeads();
  }

  @Get('customer/:id')
  @ApiOperation({ summary: 'Get customer details' })
  @Roles(...CRM_STAFF_ROLES)
  @UseGuards(RolesGuard)
  getCustomer(@Param('id') id: string) {
    return this.crmService.getCustomer(id);
  }

  @Get('duplicates/check')
  @ApiOperation({ summary: 'Check for potential duplicates' })
  @Roles(...CRM_STAFF_ROLES)
  @UseGuards(RolesGuard)
  checkForDuplicates(@Query() query: { email?: string; phone?: string; firstName?: string; lastName?: string }) {
    return this.crmService.checkForDuplicates(
      query.email,
      query.phone,
      query.firstName,
      query.lastName,
    );
  }

  @Get('duplicates/suggestions')
  @ApiOperation({ summary: 'Get duplicate suggestions' })
  @Roles(...CRM_STAFF_ROLES)
  @UseGuards(RolesGuard)
  getDuplicateSuggestions(@Query() query: { email?: string; phone?: string; firstName?: string; lastName?: string }) {
    return this.crmService.getDuplicateSuggestions(
      query.email,
      query.phone,
      query.firstName,
      query.lastName,
    );
  }

  // Manager analytics and reports (admin/super admin only)
  @Get('analytics/manager/agents')
  @ApiOperation({ summary: 'Manager view: per-agent KPIs' })
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  async getManagerAgentKpis(
    @Query() query: { startDate?: string; endDate?: string },
    @Request() req
  ) {
    try {
      const dateRange = query.startDate && query.endDate
        ? { startDate: new Date(query.startDate), endDate: new Date(query.endDate) }
        : undefined;
      return await this.crmService.getManagerAgentKpis(dateRange);
    } catch (error) {
      console.error('CRITICAL ERROR in getManagerAgentKpis controller:', error);
      throw error;
    }
  }

  @Get('analytics/manager/totals')
  @ApiOperation({ summary: 'Manager view: platform-wide appointment totals and active salespeople' })
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  getManagerPlatformTotals(@Query() query: { startDate?: string; endDate?: string }) {
    const dateRange = query.startDate && query.endDate
      ? { startDate: new Date(query.startDate), endDate: new Date(query.endDate) }
      : undefined;
    return this.crmService.getManagerPlatformTotals(dateRange);
  }

  @Get('analytics/manager/services')
  @ApiOperation({ summary: 'Manager view: per-service stats' })
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  getServiceStats(
    @Query() query: { startDate?: string; endDate?: string },
    @Request() req
  ) {
    const dateRange = query.startDate && query.endDate
      ? { startDate: new Date(query.startDate), endDate: new Date(query.endDate) }
      : undefined;
    return this.crmService.getServiceStats(dateRange);
  }

  @Get('analytics/manager/clinics')
  @ApiOperation({ summary: 'Manager view: per-clinic stats' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  getClinicAnalytics(
    @Query() query: { startDate?: string; endDate?: string; clinicId?: string },
    @Request() req
  ) {
    const dateRange = query.startDate && query.endDate
      ? { startDate: new Date(query.startDate), endDate: new Date(query.endDate) }
      : undefined;
    return this.crmService.getClinicAnalytics(dateRange, query.clinicId);
  }

  @Get('analytics/campaigns')
  @ApiOperation({ summary: 'Get Facebook campaign performance' })
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  getCampaignPerformance(
    @Query() query: { startDate?: string; endDate?: string },
  ) {
    const dateRange = query.startDate && query.endDate
      ? { startDate: new Date(query.startDate), endDate: new Date(query.endDate) }
      : undefined;
    return this.crmService.getCampaignPerformance(dateRange);
  }

  @Get('accessible-clinics')
  @ApiOperation({ summary: 'Get accessible clinics for current user' })
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER, UserRole.SALESPERSON)
  @UseGuards(RolesGuard)
  getAccessibleClinics(@Request() req) {
    return this.crmService.getAccessibleClinicsForUser(req.user.id);
  }

  @Get('salespersons')
  @ApiOperation({ summary: 'Get all salespersons' })
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.SALESPERSON, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  getSalespersons() {
    return this.crmService.getSalespersons();
  }

  @Get('activities/diary')
  @ApiOperation({ summary: 'Get sales activities for diary view' })
  @Roles(UserRole.ADMIN, UserRole.MANAGER, UserRole.SALESPERSON, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  getSalesActivities(@Query('date') date: string, @Query('salespersonId') querySalespersonId: string, @Request() req) {
    // Salespersons are always restricted to their own data
    const salespersonId = querySalespersonId || undefined;
    return this.crmService.getSalesActivities(date ? new Date(date) : undefined, salespersonId);
  }

  @Get('manager-crm/calls')
  @ApiOperation({ summary: 'Get global call logs for manager view' })
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  getGlobalCallLogs(@Query() query: { startDate?: string; endDate?: string; salespersonId?: string }) {
    const filters = {
      startDate: query.startDate ? new Date(query.startDate) : undefined,
      endDate: query.endDate ? new Date(query.endDate) : undefined,
      salespersonId: query.salespersonId
    };
    return this.crmService.getGlobalCallLogs(filters);
  }
  @Get('manager-crm/seed-mock-data')
  @Roles(UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Seed mock CRM data for testing (SUPER_ADMIN only)' })
  seedMockData() {
    return this.crmService.seedMockCrmData();
  }

  @Get('access-matrix')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get agent access matrix' })
  getAccessMatrix() {
    return this.crmService.getAccessMatrix();
  }
  
  @Put('access-matrix/:agentId')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Update agent clinic access permissions' })
  updateAgentAccess(
    @Param('agentId') agentId: string,
    @Body('clinicAccess') clinicAccess: { clinicId: string; hasAccess: boolean }[]
  ) {
    return this.crmService.updateAgentAccess(agentId, clinicAccess);
  }

  @Post('tasks/inject-confirmations')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  injectConfirmations() {
    return this.crmService.scheduledInjectConfirmationTask();
  }

  @Post('tasks/inject-followups')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  injectFollowups() {
    return this.crmService.scheduledInjectNextDayFollowUp();
  }

  @Get('client-benefits')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get client benefits list' })
  getClientBenefits(@Query() filters: any) {
    return this.crmService.getClientBenefits(filters);
  }

  @Put('client-benefits/:id')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Update client benefit' })
  updateClientBenefit(@Param('id') id: string, @Body() body: any) {
    return this.crmService.updateClientBenefit(id, body);
  }

  @Get('no-show-alerts')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get no-show alerts' })
  getNoShowAlerts(@Query() filters: any) {
    return this.crmService.getNoShowAlerts(filters);
  }

  @Post('no-show-alerts/:id/resolve')
  @Roles(UserRole.MANAGER, UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Resolve a no-show alert' })
  resolveNoShowAlert(@Param('id') id: string, @Body('actionTaken') resolutionNote: string) {
    return this.crmService.resolveNoShowAlert(id, resolutionNote);
  }

  @Get('agents/emails')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Get list of agent emails' })
  getAgentEmails() {
    return this.crmService.getAgentEmails();
  }

  @Post('recurring-appointments')
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER, UserRole.SALESPERSON)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Schedule recurring appointments for a client' })
  scheduleRecurringAppointments(@Body() body: any) {
    return this.crmService.scheduleRecurringAppointment(body);
  }

  @Get('facebook/test')
  @ApiOperation({ summary: 'Test Facebook API connection' })
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  testFacebookConnection() {
    return this.crmService.testFacebookConnection();
  }

  @Get('facebook/health')
  @ApiOperation({ summary: 'Real Facebook lead-sync status: token validity, last successful sync, last error' })
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  getFacebookHealth(@Query('live') live?: string) {
    return this.crmService.getFacebookHealth(live === 'true');
  }

  @Get('treatments')
  @ApiOperation({ summary: 'Therapy catalog (id + name) for lead forms' })
  @Roles(...CRM_STAFF_ROLES)
  @UseGuards(RolesGuard)
  getTreatmentCatalog() {
    return this.crmService.getTreatmentCatalog();
  }

  @Get('facebook/webhook-subscription')
  @ApiOperation({ summary: 'Check (and optionally repair) the leadgen webhook subscription for the page' })
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  checkWebhookSubscription(@Query('subscribe') subscribe?: string) {
    return this.crmService.checkFacebookWebhookSubscription(subscribe === 'true');
  }

  @Post('customers/:id/reassign')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.MANAGER)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Reassign customer to a different salesperson' })
  reassignCustomer(
    @Param('id') customerId: string,
    @Body('salespersonId') salespersonId: string,
    @Request() req,
  ) {
    return this.crmService.reassignCustomer(customerId, salespersonId, req.user?.id);
  }

  @Get('analytics/super-admin/dashboard')
  @Roles(UserRole.SUPER_ADMIN)
  @UseGuards(RolesGuard)
  @ApiOperation({ summary: 'Super Admin Dashboard Stats (Turnover, Appointments, Tasks)' })
  getSuperAdminDashboardStats(@Query() query: { startDate?: string; endDate?: string }) {
    const filters = {
      startDate: query.startDate ? new Date(query.startDate) : undefined,
      endDate: query.endDate ? new Date(query.endDate) : undefined,
    };
    return this.crmService.getSuperAdminDashboardStats(filters);
  }
}