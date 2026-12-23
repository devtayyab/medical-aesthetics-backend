import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { CrmService } from './crm.service';
import { Lead } from './entities/lead.entity';
import { LeadStatus } from '../../common/enums/lead-status.enum';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../../common/enums/notification-type.enum';
import { TaskAutomationService } from './task-automation.service';
import { APPOINTMENT_NOTIFY_EVENT, AppointmentNotifyPayload } from '../events/appointment-notify.event';

@Injectable()
export class CrmListener {
    private readonly logger = new Logger(CrmListener.name);

    constructor(
        private readonly crmService: CrmService,
        private readonly notificationsService: NotificationsService,
        private readonly taskAutomationService: TaskAutomationService,
    ) { }

    // The one automatic task per booking (confirmation call) follows the appointment:
    // created on booking, moved on reschedule, closed on cancel/no-show/complete/delete.
    @OnEvent('appointment.created', { async: true })
    async syncConfirmationOnCreated(appointment: any) {
        try {
            await this.taskAutomationService.syncConfirmationTask(appointment?.id);
        } catch (err: any) {
            this.logger.error(`syncConfirmationOnCreated failed: ${err?.message || err}`);
        }
    }

    @OnEvent('appointment.rescheduled', { async: true })
    async syncConfirmationOnRescheduled(payload: any) {
        try {
            // Two emit shapes exist: the bare appointment and { appointment, oldStartTime, ... }
            await this.taskAutomationService.syncConfirmationTask(payload?.appointment?.id ?? payload?.id);
        } catch (err: any) {
            this.logger.error(`syncConfirmationOnRescheduled failed: ${err?.message || err}`);
        }
    }

    // Edits that move no time (e.g. a new person responsible) still decide who owns the task
    @OnEvent('appointment.updated', { async: true })
    async syncConfirmationOnUpdated(payload: any) {
        try {
            await this.taskAutomationService.syncConfirmationTask(payload?.appointment?.id ?? payload?.id);
        } catch (err: any) {
            this.logger.error(`syncConfirmationOnUpdated failed: ${err?.message || err}`);
        }
    }

    @OnEvent('appointment.status.changed', { async: true })
    async syncConfirmationOnStatusChanged(payload: any) {
        try {
            // Confirming an appointment does NOT close its confirmation-call task: only the
            // salesperson does, or a cancellation. The sync just keeps the task in step.
            await this.taskAutomationService.syncConfirmationTask(payload?.appointment?.id);
        } catch (err: any) {
            this.logger.error(`syncConfirmationOnStatusChanged failed: ${err?.message || err}`);
        }
    }

    // The customer cancelled / rescheduled through the app: task + email for the person
    // responsible and the Super Admin (changes made by staff create no task).
    @OnEvent(APPOINTMENT_NOTIFY_EVENT, { async: true })
    async createTasksOnClientChange(payload: AppointmentNotifyPayload) {
        try {
            if (payload?.kind === 'cancelled') {
                await this.taskAutomationService.createClientChangeTasks(payload.appointmentId, 'cancelled', { actorId: payload.actorId });
            } else if (payload?.kind === 'changed' && payload.isClientReschedule) {
                await this.taskAutomationService.createClientChangeTasks(payload.appointmentId, 'rescheduled', {
                    actorId: payload.actorId,
                    previousStart: payload.previous?.startTime,
                });
            }
        } catch (err: any) {
            this.logger.error(`createTasksOnClientChange failed: ${err?.message || err}`);
        }
    }

    @OnEvent('appointment.calendar.dirty', { async: true })
    async syncConfirmationOnCalendarDirty(payload: any) {
        try {
            await this.taskAutomationService.syncConfirmationTask(payload?.appointmentId);
        } catch (err: any) {
            this.logger.error(`syncConfirmationOnCalendarDirty failed: ${err?.message || err}`);
        }
    }

    @OnEvent('lead.status.changed')
    async handleLeadStatusChange(payload: { lead: Lead; oldStatus: string; newStatus: string }) {
        const { lead, newStatus } = payload;

        if (newStatus === LeadStatus.CONVERTED) {
            this.logger.log(`Lead ${lead.id} converted. Attempting to create customer account...`);

            try {
                const customerData = {
                    firstName: lead.firstName || 'Client',
                    lastName: lead.lastName || '',
                    email: lead.email,
                    phone: lead.phone || '',
                    source: lead.source,
                };

                let convertedUser: any = null;
                let passwordToEmail: string | undefined = undefined;

                try {
                    const result = await this.crmService.createCustomer(customerData, lead.assignedSalesId, { leadId: lead.id });
                    convertedUser = result.user;
                    passwordToEmail = result.password;
                    this.logger.log(`Customer created for lead ${lead.id}: ${convertedUser.id}`);
                } catch (error) {
                    if (error.message && error.message.includes('already exists')) {
                        this.logger.warn(`User already exists for lead ${lead.id}. Linking...`);
                        // By the stored link, then email or full phone (a lead without an email
                        // must never be linked to an arbitrary account)
                        convertedUser = await this.crmService.findLinkedClientUser(lead);
                    } else {
                        throw error;
                    }
                }

                if (convertedUser) {
                    // Never send automatic welcome/password emails on lead conversion;
                    // invitations are controlled via Settings -> Notifications and explicit opt-in.
                    await this.crmService.update(lead.id, {
                        metadata: {
                            ...lead.metadata,
                            convertedToCustomerId: convertedUser.id,
                            convertedAt: new Date()
                        }
                    } as any);

                    // Add an activity log
                    await this.crmService.logCommunication({
                        customerId: convertedUser.id,
                        salespersonId: lead.assignedSalesId || null,
                        type: 'note',
                        status: 'completed',
                        direction: 'outgoing',
                        notes: `Lead successfully converted into an active Customer.`,
                    });
                }
            } catch (error) {
                this.logger.error(`Failed to handle lead conversion for ${lead.id}`, error.stack);
            }
        }
    }

    @OnEvent('appointment.executed')
    async handleAppointmentExecuted(payload: any) {
        // Emitted as { appointment, performedBy }; completion notifications are sent once by
        // AppointmentNotificationsListener, so only the confirmation task is closed here.
        const appointmentId = payload?.appointment?.id ?? payload?.id;
        // This clinic-side path does not emit 'appointment.status.changed', so the completed
        // visit must turn the lead into a Customer here.
        try {
            await this.crmService.convertClientAfterCompletedVisit(payload?.appointment ?? payload);
        } catch (err: any) {
            this.logger.error(`Lead conversion after executed appointment ${appointmentId} failed: ${err?.message || err}`);
        }
        await this.taskAutomationService.syncConfirmationTask(appointmentId);
    }
}
