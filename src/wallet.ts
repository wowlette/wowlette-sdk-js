// Wowlette Wallet API: Apple Wallet and Google Wallet cards, and the POS
// endpoints that award or redeem points and refresh the card in one call.
// Field names follow the API (camelCase).

import type { components, operations } from "./generated/wallet.js";
import type { HttpClient, RequestOptions } from "./http.js";

type S = components["schemas"];
type Json<T> = T extends { content: { "application/json": infer B } } ? B : never;

/** Identify a customer by `phone` or by the `barcodeValue` scanned from their card (staff can also type the Member ID). */
export type CustomerRef = S["CustomerRef"];
export type ResolveResult = S["ResolveResult"];
export type Member = S["Member"];
export type Pass = S["Pass"];
export type PurchaseResult = S["PurchaseResult"];
export type RedemptionResult = S["RedemptionResult"];
export type EnrollRequest = Json<operations["posEnrollCustomer"]["requestBody"]>;
export type EnrollResult = Json<operations["posEnrollCustomer"]["responses"][201]>;
export type PurchaseRequest = Json<operations["posRecordTransaction"]["requestBody"]>;
export type WalletRedemptionInitiateRequest = Json<operations["posRedemptionInitiate"]["requestBody"]>;
export type WalletRedemptionInitiateResult = Json<operations["posRedemptionInitiate"]["responses"][200]>;
export type WalletRedemptionConfirmRequest = Json<operations["posRedemptionConfirm"]["requestBody"]>;
export type BalanceAdjustment = Json<operations["updatePassBalance"]["requestBody"]>;

export class WalletResource {
  readonly pos: WalletPosResource;
  readonly passes: PassesResource;

  constructor(http: HttpClient) {
    this.pos = new WalletPosResource(http);
    this.passes = new PassesResource(http);
  }
}

/** Counter operations. Needs `loyalty:pos`. */
export class WalletPosResource {
  readonly redemptions: WalletRedemptionsResource;

  constructor(private readonly http: HttpClient) {
    this.redemptions = new WalletRedemptionsResource(http);
  }

  /** Finds a customer by phone or scanned barcode: their loyalty profile and card, or `exists: false`. Safe to retry. */
  resolve(ref: CustomerRef, opts: RequestOptions = {}): Promise<ResolveResult> {
    return this.http.request<ResolveResult>({ method: "POST", path: "/v1/wallet/pos/customers/resolve", body: ref, retryable: true, ...opts });
  }

  /**
   * Enrols a customer and issues their wallet card. The response carries
   * `publicInstallUrl`, the page where they add the card to Apple or Google
   * Wallet; Wowlette also sends it by SMS or email unless `deliver` is `none`.
   *
   * ```ts
   * const { member, pass, publicInstallUrl } = await wowlette.wallet.pos.enroll({
   *   phone: "+61412345678", firstName: "Olivia", cardTemplateId: "…",
   * });
   * ```
   */
  enroll(req: EnrollRequest, opts: RequestOptions = {}): Promise<EnrollResult> {
    return this.http.request<EnrollResult>({ method: "POST", path: "/v1/wallet/pos/customers/enroll", body: req, ...opts });
  }

  /**
   * Records a purchase, awards points by your earning rule and updates the
   * card on the customer's phone. Pass `cardTemplateId` to issue a card
   * automatically when the number has none yet. Always send `invoiceId`.
   * Not retried automatically: if it times out, {@link resolve} the customer
   * and compare balances before sending again.
   */
  recordPurchase(req: PurchaseRequest, opts: RequestOptions = {}): Promise<PurchaseResult> {
    return this.http.request<PurchaseResult>({ method: "POST", path: "/v1/wallet/pos/transactions", body: req, ...opts });
  }
}

export class WalletRedemptionsResource {
  constructor(private readonly http: HttpClient) {}

  /** Starts a redemption: the customer gets a 4-digit PIN by SMS. Keep `redemption_id` for {@link confirm}. */
  initiate(req: WalletRedemptionInitiateRequest, opts: RequestOptions = {}): Promise<WalletRedemptionInitiateResult> {
    return this.http.request<WalletRedemptionInitiateResult>({ method: "POST", path: "/v1/wallet/pos/redemptions/initiate", body: req, ...opts });
  }

  /** Checks the PIN, deducts the points and updates the card. `discount_applied_amount` is what to take off the bill. */
  confirm(req: WalletRedemptionConfirmRequest, opts: RequestOptions = {}): Promise<RedemptionResult> {
    return this.http.request<RedemptionResult>({ method: "POST", path: "/v1/wallet/pos/redemptions/confirm", body: req, ...opts });
  }

  /** Sends the PIN again. */
  resendPin(redemptionId: string, opts: RequestOptions = {}): Promise<void> {
    return this.http.request<void>({ method: "POST", path: "/v1/wallet/pos/redemptions/resend-pin", body: { redemptionId }, accept: "none", ...opts });
  }

  /** Cancels a pending redemption, or gives the points back if it was already confirmed. */
  cancel(redemptionId: string, opts: RequestOptions = {}): Promise<void> {
    return this.http.request<void>({ method: "POST", path: "/v1/wallet/pos/redemptions/cancel", body: { redemptionId }, accept: "none", ...opts });
  }
}

/** Individual wallet cards. Needs `wallet:issue`. */
export class PassesResource {
  constructor(private readonly http: HttpClient) {}

  get(passId: string, opts: RequestOptions = {}): Promise<Pass> {
    return this.http.request<Pass>({ method: "GET", path: `/v1/wallet/passes/${encodeURIComponent(passId)}`, ...opts });
  }

  /** The signed `.pkpass` file (`application/vnd.apple.pkpass`). Serve it with that content type and iPhones add the card to Apple Wallet. */
  applePass(passId: string, opts: RequestOptions = {}): Promise<Uint8Array> {
    return this.http.request<Uint8Array>({ method: "GET", path: `/v1/wallet/passes/${encodeURIComponent(passId)}/apple.pkpass`, accept: "bytes", ...opts });
  }

  /** A "Save to Google Wallet" link for the card. */
  async googleSaveUrl(passId: string, opts: RequestOptions = {}): Promise<string> {
    const res = await this.http.request<{ saveUrl: string }>({ method: "GET", path: `/v1/wallet/passes/${encodeURIComponent(passId)}/google-save-url`, ...opts });
    return res.saveUrl;
  }

  /** Adds or removes points or stamps directly on the card, without a purchase (a goodwill bonus, a correction). */
  adjustBalance(passId: string, delta: BalanceAdjustment, opts: RequestOptions = {}): Promise<Pass> {
    return this.http.request<Pass>({ method: "PATCH", path: `/v1/wallet/passes/${encodeURIComponent(passId)}/balance`, body: delta, ...opts });
  }

  /** Marks the card as no longer valid in the customer's wallet. */
  void(passId: string, opts: RequestOptions = {}): Promise<Pass> {
    return this.http.request<Pass>({ method: "POST", path: `/v1/wallet/passes/${encodeURIComponent(passId)}/void`, retryable: true, ...opts });
  }
}
