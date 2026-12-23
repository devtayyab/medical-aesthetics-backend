import { api } from '../client';

export const bookingService = {
  /** Days of a month (YYYY-MM) that have at least one free slot: { days: { 'YYYY-MM-DD': boolean }, firstAvailable }. */
  getMonthAvailability: (params: {
    clinicId: string;
    serviceId: string | string[];
    month: string;
    providerId?: string;
  }) => api.get('/availability/month', {
    params,
    paramsSerializer: {
      indexes: null,
    },
  }),

  getAvailability: (params: {
    clinicId: string;
    serviceId: string | string[];
    providerId?: string;
    date: string;
    allowPast?: boolean;
    excludeAppointmentId?: string;
    durationMinutes?: number;
  }) => api.get('/availability', {
    params,
    paramsSerializer: {
      indexes: null,
    },
  }),

  holdSlot: (data: {
    clinicId: string;
    serviceId: string;
    providerId?: string;
    startTime: string;
    endTime: string;
    additionalServiceIds?: string[];
  }) => api.post('/appointments/hold', data),

  createAppointment: (data: {
    clinicId: string;
    serviceId: string;
    additionalServiceIds?: string[];
    providerId?: string;
    clientId: string;
    startTime: string;
    endTime: string;
    notes?: string;
    disableNotifications?: boolean;
    sendInvitation?: boolean;
    paymentMethod?: string;
    advancePaymentAmount?: number;
    totalAmount?: number;
    holdId?: string;
    status?: string;
    bookedById?: string;
    representativeId?: string;
    clientDetails?: {
      fullName: string;
      email: string;
      phone: string;
    };
  }) => api.post('/appointments', data),

  getUserAppointments: () => api.get('/appointments'),
  getAppointment: (id: string) => api.get(`/appointments/${id}`),

  getClinicAppointments: (params: { clinicId?: string; date?: string; providerId?: string; status?: string }) =>
    api.get('/appointments/clinic', { params }),

  recordPayment: (id: string, data: { amount: number; method: string; notes?: string }) =>
    api.post(`/appointments/${id}/payment`, data),

  generatePaymentUrl: (id: string) =>
    api.post(`/appointments/${id}/payment-url`),

  reschedule: (id: string, startTime: string, endTime: string, notes?: string) =>
    api.patch(`/appointments/${id}/reschedule`, { startTime, endTime, notes }),

  cancel: (id: string) => api.patch(`/appointments/${id}/cancel`),
  complete: (id: string, data?: any) => api.patch(`/clinic/appointments/${id}/complete`, data),
  validateGiftCard: (code: string) => api.post('/clinic/appointments/validate-gift-card', { code }).then(res => res.data),

  // `refund` is only honoured for admins when cancelling a paid appointment.
  updateStatus: (id: string, status: string, extra?: { refund?: boolean; notes?: string; reason?: string }) =>
    api.patch(`/appointments/${id}/status`, { status, ...(extra || {}) }),

  // Total, paid, balance and every payment (with method) of an appointment.
  /** Correct a wrongly entered payment (admins): new amount and/or method; amount 0 removes it. */
  correctPayment: (id: string, paymentId: string, data: { amount?: number; method?: string; notes?: string }) =>
    api.post(`/appointments/${id}/payments/${paymentId}/correct`, data),
  getPaymentSummary: (id: string) => api.get(`/appointments/${id}/payment-summary`),

  createBlockedSlot: (data: {
    clinicId: string;
    providerId?: string | null;
    startTime: string;
    endTime: string;
    reason?: string;
  }) => api.post('/blocked-slots', data),

  updateAppointment: (id: string, data: {
    startTime?: string;
    endTime?: string;
    providerId?: string;
    clinicId?: string;
    serviceId?: string;
    notes?: string;
    disableNotifications?: boolean;
    sendInvitation?: boolean;
    totalAmount?: number;
    additionalServiceIds?: string[];
    representativeId?: string | null;
    bookedById?: string | null;
  }) => api.patch(`/appointments/${id}/update`, data),

  deleteAppointment: (id: string) => api.patch(`/appointments/${id}/delete`),
};

export default bookingService;
