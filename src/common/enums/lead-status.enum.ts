export enum LeadStatus {
  NEW = 'new',
  CONTACTED = 'contacted',
  QUALIFIED = 'qualified',
  APPOINTMENT_SCHEDULED = 'appointment_scheduled',
  CONVERTED = 'converted',
  LOST = 'lost',
  /** The number on the lead does not belong to the person (call outcome "Wrong Number"). */
  WRONG_NUMBER = 'wrong_number',
  FOLLOW_UP = 'follow_up',
  Merged = 'merged'
}