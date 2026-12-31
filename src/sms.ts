// Wowlette SMS API: single and bulk sends, delivery status, campaigns and
// sender IDs. Field names follow the API (snake_case).

import type { components, operations } from "./generated/sms.js";
import { HttpClient, idempotencyKey, type RequestOptions } from "./http.js";

export type SendSmsRequest = components["schemas"]["SendRequest"];
export type SendBulkRequest = components["schemas"]["BulkRequest"];
export type BulkRecipient = components["schemas"]["BulkRecipient"];
export type SendResult = components["schemas"]["SendResult"];
export type SmsMessage = components["schemas"]["Message"];
export type Campaign = components["schemas"]["Campaign"];
export type SenderId = components["schemas"]["SenderID"];
export type Pagination = components["schemas"]["Pagination"];
export type CampaignPage = operations["getCampaign"]["responses"][200]["content"]["application/json"];

export class SmsResource {
  readonly campaigns: CampaignsResource;
  readonly senderIds: SenderIdsResource;

  constructor(private readonly http: HttpClient) {
    this.campaigns = new CampaignsResource(http);
    this.senderIds = new SenderIdsResource(http);
  }

  /**
   * Sends one message to up to 100 numbers. Needs `sms:send`.
   *
   * An Idempotency-Key is generated when you don't pass one, so the request
   * is retried safely on network errors and never delivered twice. Pass your
   * own key (an order ID plus the event, say) to make repeats from your side
   * safe as well.
   *
   * ```ts
   * const r = await wowlette.sms.send({ sender_id: "WOWLETTE", to: "+61412345678", message: "Your order is ready." });
   * console.log(r.messages?.[0]?.id, r.segments);
   * ```
   */
  send(req: SendSmsRequest, opts: RequestOptions = {}): Promise<SendResult> {
    return this.http.request<SendResult>({
      method: "POST",
      path: "/v1/sms/send",
      body: req,
      ...opts,
      idempotencyKey: opts.idempotencyKey ?? idempotencyKey(),
    });
  }

  /**
   * Sends a campaign to up to 10,000 numbers, optionally personalised with
   * `{{placeholders}}` filled from each recipient's `vars`. Needs `sms:send`.
   * Any invalid number rejects the whole request, so you always know exactly
   * who received the SMS. Idempotency-Key handling as in {@link send}.
   */
  sendBulk(req: SendBulkRequest, opts: RequestOptions = {}): Promise<SendResult> {
    return this.http.request<SendResult>({
      method: "POST",
      path: "/v1/sms/bulk",
      body: req,
      ...opts,
      idempotencyKey: opts.idempotencyKey ?? idempotencyKey(),
    });
  }

  /** One message and its delivery status. Needs `sms:read`. */
  get(messageId: string, opts: RequestOptions = {}): Promise<SmsMessage> {
    return this.http.request<SmsMessage>({ method: "GET", path: `/v1/sms/${encodeURIComponent(messageId)}`, ...opts });
  }
}

export class CampaignsResource {
  constructor(private readonly http: HttpClient) {}

  /** A campaign with a page of its messages. Needs `sms:read`. */
  get(campaignId: string, page: { page?: number; pageSize?: number } = {}, opts: RequestOptions = {}): Promise<CampaignPage> {
    return this.http.request<CampaignPage>({
      method: "GET",
      path: `/v1/campaigns/${encodeURIComponent(campaignId)}`,
      query: { page: page.page, page_size: page.pageSize },
      ...opts,
    });
  }

  /** Cancels every message of a scheduled campaign that hasn't started sending. Needs `sms:send`. Throws `not_cancellable` once sending started. */
  cancel(campaignId: string, opts: RequestOptions = {}): Promise<Campaign> {
    return this.http.request<Campaign>({ method: "POST", path: `/v1/campaigns/${encodeURIComponent(campaignId)}/cancel`, retryable: true, ...opts });
  }
}

export class SenderIdsResource {
  constructor(private readonly http: HttpClient) {}

  /** Your sender IDs. Only `approved` ones can send; on a trial, the one with `trial: true`. Needs `sms:read`. */
  async list(opts: RequestOptions = {}): Promise<SenderId[]> {
    const res = await this.http.request<{ data: SenderId[] }>({ method: "GET", path: "/v1/sender-ids", ...opts });
    return res.data;
  }
}
