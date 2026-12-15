/**
 * The cancellation reason a CUSTOMER may see. Older code copied the internal appointment notes
 * into cancellationReason when no reason was typed; such a "reason" is internal and is hidden.
 */
export function customerCancellationReason(apt: { cancellationReason?: string | null; notes?: string | null } | null | undefined): string | null {
  const reason = String(apt?.cancellationReason || '').trim();
  if (!reason) return null;
  const notes = String(apt?.notes || '').trim();
  if (notes && (notes === reason || notes.includes(reason) || reason.includes(notes))) return null;
  return reason;
}
