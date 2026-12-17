// Paywall seam for a future "Digital copy" purchase (v2, e.g. Stripe Checkout).
// v1: every export is free. Replace `checkAccess` with a real entitlement check later;
// the export screen already awaits it before saving.

export type ExportKind = 'single' | 'sheet';

export interface ExportAccess {
  allowed: boolean;
  /** When not allowed, where to send the user to buy (e.g. a Checkout session URL). */
  purchaseUrl?: string;
}

export async function checkAccess(_kind: ExportKind): Promise<ExportAccess> {
  return { allowed: true };
}
