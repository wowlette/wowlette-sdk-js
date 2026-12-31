// Wowlette Loyalty API: members, purchases, PIN-confirmed redemptions, branches
// and the earning rule. Field names follow the API (snake_case). Responses are
// returned as the API sends them, including the `{ status, data }` envelope.
//
// Most point-of-sale integrations can use the Wallet API's POS endpoints
// instead (`wowlette.wallet.pos`), which award points and update the wallet
// card in one call. Use this API for branches, the earning rule, refunds,
// transaction corrections and member deletion.

import type { components, operations } from "./generated/loyalty.js";
import type { HttpClient, RequestOptions } from "./http.js";

type S = components["schemas"];
type Json<T> = T extends { content: { "application/json": infer B } } ? B : never;

export type LoyaltyCustomer = S["Customer"];
export type CustomerLookupResponse = S["CustomerLookupResponse"];
export type CustomerEnrollRequest = S["CustomerQuickEnrollRequest"];
export type CustomerEnrollResponse = S["CustomerEnrollResponse"];
export type CustomerDeleteResponse = S["CustomerDeleteResponse"];
export type ResendPassRequest = S["ResendPassRequestRequest"];
export type ResendPassResponse = S["ResendPassResponse"];
export type RecordTransactionRequest = S["RecordTransactionRequest"];
export type RecordTransactionResponse = S["RecordTransactionResponse"];
export type TransactionDetailResponse = S["PosTransactionDetailResponse"];
export type TransactionUpdateResponse = S["PosTransactionUpdateResponse"];
export type RefundRequest = Json<operations["loyalty_pos_transactions_refund"]["requestBody"]>;
export type RedemptionInitiateRequest = S["PosRedemptionInitiateRequestRequest"];
export type RedemptionInitiateResponse = S["RedemptionInitiateResponse"];
export type RedemptionConfirmRequest = S["PosRedemptionConfirmRequestRequest"];
export type RedemptionConfirmResponse = S["RedemptionConfirmResponse"];
export type RedemptionResendPinResponse = S["RedemptionResendResponse"];
export type RedemptionCancelRequest = S["PosRedemptionCancelRequestRequest"];
export type RedemptionCancelResponse = S["RedemptionCancelResponse"];
export type Branch = S["Branch"];
export type BranchCreateRequest = S["BranchCreateRequest"];
export type BranchUpdateRequest = S["BranchUpdateRequest"];
export type BranchPatchRequest = S["PatchedBranchUpdateRequest"];
export type BranchDeleteResponse = S["BranchDeleteResponse"];
export type LoyaltyConfigResponse = S["MerchantLoyaltyConfigGetResponse"];
export type LoyaltyConfigUpdateRequest = S["PatchedMerchantLoyaltyConfigRequest"];
export type LoyaltyConfigUpdateResponse = S["MerchantLoyaltyConfigUpdateResponse"];
export type VerifyKeyResponse = S["VerifyTokenResponse"];

export class LoyaltyResource {
  readonly customers: LoyaltyCustomersResource;
  readonly transactions: LoyaltyTransactionsResource;
  readonly redemptions: LoyaltyRedemptionsResource;
  readonly branches: BranchesResource;
  readonly config: LoyaltyConfigResource;

  constructor(private readonly http: HttpClient) {
    this.customers = new LoyaltyCustomersResource(http);
    this.transactions = new LoyaltyTransactionsResource(http);
    this.redemptions = new LoyaltyRedemptionsResource(http);
    this.branches = new BranchesResource(http);
    this.config = new LoyaltyConfigResource(http);
  }

  /** Checks the API key and returns the business it belongs to. A cheap way to test a key at start-up. */
  verifyKey(opts: RequestOptions = {}): Promise<VerifyKeyResponse> {
    return this.http.request<VerifyKeyResponse>({ method: "GET", path: "/v1/loyalty/companies/verify-token", ...opts });
  }
}

export class LoyaltyCustomersResource {
  constructor(private readonly http: HttpClient) {}

  /** Finds a member by mobile number. `exists` is false for an unknown number. Needs `loyalty:pos` or `loyalty:read`. */
  lookup(phone: string, opts: RequestOptions = {}): Promise<CustomerLookupResponse> {
    return this.http.request<CustomerLookupResponse>({ method: "GET", path: "/v1/loyalty/pos/customers/lookup", query: { phone }, ...opts });
  }

  /**
   * Enrols a member with a first name and mobile number, issues their card and
   * sends the card link (by SMS, email or both, as your settings say). Already
   * a member: returns them with `created: false` and sends nothing. Needs `loyalty:pos`.
   */
  enroll(req: CustomerEnrollRequest, opts: RequestOptions = {}): Promise<CustomerEnrollResponse> {
    return this.http.request<CustomerEnrollResponse>({ method: "POST", path: "/v1/loyalty/pos/customers/quick-enroll", body: req, ...opts });
  }

  /** Sends the member their card link again, by SMS or email. Needs `loyalty:pos`. */
  resendPass(req: ResendPassRequest, opts: RequestOptions = {}): Promise<ResendPassResponse> {
    return this.http.request<ResendPassResponse>({ method: "POST", path: "/v1/loyalty/pos/customers/resend-pass", body: req, ...opts });
  }

  /** Deletes a member and their points, by member ID or mobile number. Irreversible. Needs `loyalty:pos`. */
  delete(ref: { customerId: string } | { phone: string }, opts: RequestOptions = {}): Promise<CustomerDeleteResponse> {
    const query = "customerId" in ref ? { customer_id: ref.customerId } : { phone: ref.phone };
    return this.http.request<CustomerDeleteResponse>({ method: "DELETE", path: "/v1/loyalty/pos/customers/delete", query, ...opts });
  }
}

export class LoyaltyTransactionsResource {
  constructor(private readonly http: HttpClient) {}

  /**
   * Records a purchase and awards points by your earning rule. Always send
   * `invoice_id` so the purchase can be traced, corrected or refunded later.
   * Not retried automatically: if it times out, look the transaction or the
   * member up before sending it again. Needs `loyalty:pos`.
   */
  record(req: RecordTransactionRequest, opts: RequestOptions = {}): Promise<RecordTransactionResponse> {
    return this.http.request<RecordTransactionResponse>({ method: "POST", path: "/v1/loyalty/pos/transactions", body: req, ...opts });
  }

  /** A recorded purchase, by its transaction UUID. */
  get(transactionUuid: string, opts: RequestOptions = {}): Promise<TransactionDetailResponse> {
    return this.http.request<TransactionDetailResponse>({ method: "GET", path: "/v1/loyalty/pos/transactions/details", query: { transaction_uuid: transactionUuid }, ...opts });
  }

  /** Corrects the amount of a purchase; points are recalculated and the member's balance adjusted. */
  update(transactionUuid: string, patch: { amount: number }, opts: RequestOptions = {}): Promise<TransactionUpdateResponse> {
    return this.http.request<TransactionUpdateResponse>({
      method: "PATCH",
      path: "/v1/loyalty/pos/transactions/details",
      query: { transaction_uuid: transactionUuid },
      body: patch,
      ...opts,
    });
  }

  /**
   * Records a refund against an invoice: `amount` is what the customer paid
   * after the refund (0 when fully refunded). Points earned on the refunded
   * part are taken back.
   */
  refund(req: RefundRequest, opts: RequestOptions = {}): Promise<unknown> {
    return this.http.request<unknown>({ method: "POST", path: "/v1/loyalty/pos/transactions/refund", body: req, ...opts });
  }
}

export class LoyaltyRedemptionsResource {
  constructor(private readonly http: HttpClient) {}

  /** Starts a redemption: the member gets a 4-digit PIN by SMS. Keep `redemption_id` for {@link confirm}. Needs `loyalty:pos`. */
  initiate(req: RedemptionInitiateRequest, opts: RequestOptions = {}): Promise<RedemptionInitiateResponse> {
    return this.http.request<RedemptionInitiateResponse>({ method: "POST", path: "/v1/loyalty/pos/redemptions/initiate", body: req, ...opts });
  }

  /** Confirms the PIN the member read out and deducts the points. Wrong PIN, expired PIN and too many attempts come back as coded errors. */
  confirm(req: RedemptionConfirmRequest, opts: RequestOptions = {}): Promise<RedemptionConfirmResponse> {
    return this.http.request<RedemptionConfirmResponse>({ method: "POST", path: "/v1/loyalty/pos/redemptions/confirm", body: req, ...opts });
  }

  /** Sends the PIN again. */
  resendPin(redemptionId: string, opts: RequestOptions = {}): Promise<RedemptionResendPinResponse> {
    return this.http.request<RedemptionResendPinResponse>({ method: "POST", path: "/v1/loyalty/pos/redemptions/resend-pin", body: { redemption_id: redemptionId }, ...opts });
  }

  /** Cancels a pending redemption, or reverses a confirmed one and gives the points back. */
  cancel(req: RedemptionCancelRequest, opts: RequestOptions = {}): Promise<RedemptionCancelResponse> {
    return this.http.request<RedemptionCancelResponse>({ method: "POST", path: "/v1/loyalty/pos/redemptions/cancel", body: req, ...opts });
  }
}

export class BranchesResource {
  constructor(private readonly http: HttpClient) {}

  list(opts: RequestOptions = {}): Promise<Branch[]> {
    return this.http.request<Branch[]>({ method: "GET", path: "/v1/loyalty/branches", ...opts });
  }

  /** Creates a branch. With `latitude` and `longitude`, Apple Wallet shows the card on the lock screen near it. */
  create(req: BranchCreateRequest, opts: RequestOptions = {}): Promise<Branch> {
    return this.http.request<Branch>({ method: "POST", path: "/v1/loyalty/branches", body: req, ...opts });
  }

  get(branchId: number | string, opts: RequestOptions = {}): Promise<Branch> {
    return this.http.request<Branch>({ method: "GET", path: `/v1/loyalty/branches/${encodeURIComponent(String(branchId))}`, ...opts });
  }

  /** Changes some fields of a branch. */
  update(branchId: number | string, patch: BranchPatchRequest, opts: RequestOptions = {}): Promise<Branch> {
    return this.http.request<Branch>({ method: "PATCH", path: `/v1/loyalty/branches/${encodeURIComponent(String(branchId))}`, body: patch, ...opts });
  }

  /** Replaces a branch's details. */
  replace(branchId: number | string, req: BranchUpdateRequest, opts: RequestOptions = {}): Promise<Branch> {
    return this.http.request<Branch>({ method: "PUT", path: `/v1/loyalty/branches/${encodeURIComponent(String(branchId))}`, body: req, ...opts });
  }

  delete(branchId: number | string, opts: RequestOptions = {}): Promise<BranchDeleteResponse> {
    return this.http.request<BranchDeleteResponse>({ method: "DELETE", path: `/v1/loyalty/branches/${encodeURIComponent(String(branchId))}`, ...opts });
  }
}

export class LoyaltyConfigResource {
  constructor(private readonly http: HttpClient) {}

  /** The earning rule: `points_earned` per `spend_amount`. */
  get(opts: RequestOptions = {}): Promise<LoyaltyConfigResponse> {
    return this.http.request<LoyaltyConfigResponse>({ method: "GET", path: "/v1/loyalty/companies/loyalty-config", ...opts });
  }

  /** Changes the earning rule. Existing balances are not touched. */
  update(req: LoyaltyConfigUpdateRequest, opts: RequestOptions = {}): Promise<LoyaltyConfigUpdateResponse> {
    return this.http.request<LoyaltyConfigUpdateResponse>({ method: "PATCH", path: "/v1/loyalty/companies/loyalty-config", body: req, ...opts });
  }
}
