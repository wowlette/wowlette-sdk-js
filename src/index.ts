// @wowlette/sdk: the official Node.js and TypeScript client for the Wowlette
// SMS, Loyalty and Wallet APIs. https://wowlette.com/docs/

import { HttpClient, type WowletteOptions } from "./http.js";
import { LoyaltyResource } from "./loyalty.js";
import { SmsResource } from "./sms.js";
import { WalletResource } from "./wallet.js";
import { WebhooksResource } from "./webhooks.js";

/**
 * The Wowlette client. One API key reaches all three APIs.
 *
 * ```ts
 * import { Wowlette } from "@wowlette/sdk";
 *
 * const wowlette = new Wowlette({ apiKey: process.env.WOWLETTE_API_KEY! });
 *
 * await wowlette.sms.send({ sender_id: "WOWLETTE", to: "+61412345678", message: "Your order is ready." });
 * const customer = await wowlette.wallet.pos.resolve({ phone: "+61412345678" });
 * ```
 *
 * Keep the key on your server or POS back office, never in a browser or a
 * mobile app.
 */
export class Wowlette {
  /** Send SMS, check delivery, manage campaigns and sender IDs. */
  readonly sms: SmsResource;
  /** Members, purchases, redemptions, branches and the earning rule. */
  readonly loyalty: LoyaltyResource;
  /** Apple Wallet and Google Wallet cards, and the POS endpoints that keep them current. */
  readonly wallet: WalletResource;
  /** Outbound webhooks: endpoints Wowlette calls when something happens, and signature verification. */
  readonly webhooks: WebhooksResource;
  private readonly http: HttpClient;

  constructor(options: WowletteOptions) {
    this.http = new HttpClient(options);
    this.sms = new SmsResource(this.http);
    this.loyalty = new LoyaltyResource(this.http);
    this.wallet = new WalletResource(this.http);
    this.webhooks = new WebhooksResource(this.http);
  }

  /** True when the key is a `wl_test_…` key: SMS are validated and tracked but never delivered. */
  get isTestKey(): boolean {
    return this.http.isTestKey;
  }
}

export { DEFAULT_BASE_URL, idempotencyKey } from "./http.js";
export type { RequestOptions, WowletteOptions } from "./http.js";
export { isWowletteError, WowletteConnectionError, WowletteError } from "./errors.js";
export type { SdkErrorCode } from "./errors.js";
export { canBecomePlain, countSegments, toPlainCharacters, GSM7_PART, GSM7_SINGLE, MAX_SEGMENTS, UCS2_PART, UCS2_SINGLE } from "./segments.js";
export type { Encoding, SegmentInfo } from "./segments.js";
export { VERSION } from "./version.js";
export { DEFAULT_TOLERANCE_SECONDS, SIGNATURE_HEADER, verifyWebhook, WebhookSignatureError } from "./webhooks.js";
export type {
  WebhookCreateRequest,
  WebhookDelivery,
  WebhookEndpoint,
  WebhookEvent,
  WebhookEventType,
  WebhookEventTypeInfo,
  WebhookUpdateRequest,
} from "./webhooks.js";

export type {
  BulkRecipient,
  Campaign,
  CampaignPage,
  Pagination,
  SendBulkRequest,
  SendResult,
  SendSmsRequest,
  SenderId,
  SmsMessage,
} from "./sms.js";
export type {
  Branch,
  BranchCreateRequest,
  BranchDeleteResponse,
  BranchPatchRequest,
  BranchUpdateRequest,
  CustomerDeleteResponse,
  CustomerEnrollRequest,
  CustomerEnrollResponse,
  CustomerLookupResponse,
  LoyaltyConfigResponse,
  LoyaltyConfigUpdateRequest,
  LoyaltyConfigUpdateResponse,
  LoyaltyCustomer,
  RecordTransactionRequest,
  RecordTransactionResponse,
  RedemptionCancelRequest,
  RedemptionCancelResponse,
  RedemptionConfirmRequest,
  RedemptionConfirmResponse,
  RedemptionInitiateRequest,
  RedemptionInitiateResponse,
  RedemptionResendPinResponse,
  RefundRequest,
  ResendPassRequest,
  ResendPassResponse,
  TransactionDetailResponse,
  TransactionUpdateResponse,
  VerifyKeyResponse,
} from "./loyalty.js";
export type {
  BalanceAdjustment,
  CustomerRef,
  EnrollRequest,
  EnrollResult,
  Member,
  Pass,
  PurchaseRequest,
  PurchaseResult,
  RedemptionResult,
  ResolveResult,
  WalletRedemptionConfirmRequest,
  WalletRedemptionInitiateRequest,
  WalletRedemptionInitiateResult,
} from "./wallet.js";

/** The raw OpenAPI-derived types, for anything the friendly aliases don't cover. */
export type * as SmsApi from "./generated/sms.js";
export type * as LoyaltyApi from "./generated/loyalty.js";
export type * as WalletApi from "./generated/wallet.js";
export { WebhooksResource } from "./webhooks.js";
