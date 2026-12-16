import type { BillingCycle, SubscriptionPlan } from '../../shared/asetra.ts';

export interface CheckoutSessionRequest {
  organisationId: number;
  organisationName: string;
  planCode: SubscriptionPlan;
  billingCycle: BillingCycle;
  customerEmail: string;
  successUrl?: string;
  cancelUrl?: string;
  metadata?: Record<string, string>;
}

export interface CheckoutSessionResult {
  mode: 'manual_offline' | 'hosted_checkout';
  accepted: boolean;
  requiresPlatformApproval: boolean;
  checkoutUrl: string | null;
  providerReference: string | null;
  message: string;
}

export interface WebhookVerificationRequest {
  rawBody: string;
  headers: Record<string, string | string[] | undefined>;
}

export interface WebhookVerificationResult {
  verified: boolean;
  eventType: string | null;
  organisationId: number | null;
  externalInvoiceId: string | null;
  message: string;
}

/**
 * Clean abstraction boundary for future online payment integrations.
 * Currently backed exclusively by ManualOfflinePaymentProvider so ASETRA operates
 * with manual upgrade approvals and offline invoice tracking without external gateway SDKs.
 */
export interface BillingPaymentProvider {
  readonly providerId: string;
  readonly displayName: string;
  readonly isOnlineProviderConnected: boolean;
  createCheckoutSession(request: CheckoutSessionRequest): Promise<CheckoutSessionResult>;
  verifyWebhookEvent(request: WebhookVerificationRequest): Promise<WebhookVerificationResult>;
}

export class ManualOfflinePaymentProvider implements BillingPaymentProvider {
  readonly providerId = 'manual_offline';
  readonly displayName = 'Manual Billing & Platform Approval';
  readonly isOnlineProviderConnected = false;

  async createCheckoutSession(request: CheckoutSessionRequest): Promise<CheckoutSessionResult> {
    return {
      mode: 'manual_offline',
      accepted: false,
      requiresPlatformApproval: true,
      checkoutUrl: null,
      providerReference: null,
      message: `No online payment provider is connected for ${request.organisationName}. Submit a plan upgrade request for manual Platform Admin approval (${request.planCode} / ${request.billingCycle}).`,
    };
  }

  async verifyWebhookEvent(_request: WebhookVerificationRequest): Promise<WebhookVerificationResult> {
    return {
      verified: false,
      eventType: null,
      organisationId: null,
      externalInvoiceId: null,
      message:
        'Online payment webhooks are disabled while ASETRA operates in manual/offline billing mode.',
    };
  }
}

const activeProvider: BillingPaymentProvider = new ManualOfflinePaymentProvider();

export function getActiveBillingPaymentProvider(): BillingPaymentProvider {
  return activeProvider;
}
