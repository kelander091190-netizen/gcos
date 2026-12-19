import { requestApi } from './api-result';
/**
 * Frontend request helpers. All calls go to same-origin /api/v1 which Next.js
 * proxies to the NestJS API. Browser sends the httpOnly cookie automatically.
 * No business rules, no DB access, no tenant_id computed here.
 */

export interface Identity {
  user_id: string;
  email: string;
  tenant_id: string;
  tenant_name: string;
  role: string;
  merchant_name: string;
}

export interface MerchantOverview {
  tenant_id: string;
  merchant_name: string;
  contact_email: string | null;
  owner_user_id: string;
  created_at: string;
  modules: Array<{ key: string; label: string; implemented: boolean }>;
}

interface Ok<T> {
  ok: true;
  data: T;
  request_id: string;
}
interface Fail {
  error: { code: string; message: string; request_id: string; retryable: boolean };
}

export type ApiResult<T> = Ok<T> | Fail;

async function call<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  return requestApi<T>(path, init);
}

export function register(input: {
  email: string;
  password: string;
  merchantName: string;
}): Promise<ApiResult<Identity>> {
  return call('/auth/register', { method: 'POST', body: JSON.stringify(input) });
}

export function login(input: { email: string; password: string }): Promise<ApiResult<Identity>> {
  return call('/auth/login', { method: 'POST', body: JSON.stringify(input) });
}

export function logout(): Promise<ApiResult<{ logged_out: boolean }>> {
  return call('/auth/logout', { method: 'POST' });
}

export function me(): Promise<ApiResult<Identity>> {
  return call('/auth/me');
}

export function overview(): Promise<ApiResult<MerchantOverview>> {
  return call('/merchant/overview');
}

/* ---------- Merchant profile (MVP-04.2A-B4) ---------- */
/**
 * MerchantProfileView — display_name is the PUBLIC MERCHANT DISPLAY NAME and
 * contact_email is the BUSINESS CONTACT EMAIL. Neither is the login account
 * email (Identity.email from /auth/me). The three name fields stay distinct:
 * tenant_name (org), display_name (merchant display), store.name (storefront).
 */
export interface MerchantProfileView {
  tenant_id: string;
  display_name: string;
  contact_email: string | null;
  updated_at: string;
}

export function getProfile(): Promise<ApiResult<MerchantProfileView>> {
  return call('/merchant/profile');
}

/** Tenant-local customer projection. Tenant comes from the session, never the client. */
export interface MerchantCustomerView {
  buyer_email: string;
  order_count: number;
  total_amount_minor: number;
  pricing_currency: string;
  latest_order_at: string;
}

export function listCustomers(): Promise<ApiResult<MerchantCustomerView[]>> {
  return call('/merchant/customers');
}

/** PATCH only authorized fields. tenant_id is never sent from the client. */
export function updateProfile(input: {
  displayName?: string;
  contactEmail?: string | null;
}): Promise<ApiResult<MerchantProfileView>> {
  return call('/merchant/profile', { method: 'PATCH', body: JSON.stringify(input) });
}

/* ---------- Store (MVP-02 batch 1) ---------- */
export interface StoreView {
  id: string;
  tenant_id: string;
  name: string;
  slug: string;
  logo_ref: string | null;
  description: string | null;
  is_public: boolean;
  created_at: string;
  updated_at: string;
}

export interface StoreInput {
  name: string;
  slug: string;
  description?: string;
  logoRef?: string;
  isPublic?: boolean;
}

export function getMyStore(): Promise<ApiResult<StoreView | null>> {
  return call('/store');
}

export function createStore(input: StoreInput): Promise<ApiResult<StoreView>> {
  return call('/store', { method: 'POST', body: JSON.stringify(input) });
}

export function updateStore(
  id: string,
  input: Partial<StoreInput>,
): Promise<ApiResult<StoreView & { public_url?: string | null }>> {
  return call(`/store/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

/** Publishability is validated server-side; the UI only triggers the action. */
export function publishStore(id: string): Promise<ApiResult<StoreView & { public_url: string }>> {
  return call(`/store/${encodeURIComponent(id)}/publish`, { method: 'POST' });
}

export function pauseStore(
  id: string,
): Promise<ApiResult<StoreView & { public_url: string | null }>> {
  return call(`/store/${encodeURIComponent(id)}/pause`, { method: 'POST' });
}

export function resumeStore(
  id: string,
): Promise<ApiResult<StoreView & { public_url: string | null }>> {
  return call(`/store/${encodeURIComponent(id)}/resume`, { method: 'POST' });
}

/* ---------- Product (MVP-02 batch 2) ---------- */
export interface ProductView {
  id: string;
  tenant_id: string;
  store_id: string;
  name: string;
  description: string | null;
  cover_file_id: string | null;
  digital_file_id: string | null;
  category: string | null;
  amount_minor: number;
  pricing_currency: string;
  type: string;
  status: string;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

export interface ProductInput {
  name: string;
  description?: string;
  storeId: string;
  coverFileId?: string;
  digitalFileId?: string;
  category?: string;
  amountMinor: number;
  pricingCurrency: string;
  type: 'digital' | 'physical';
  status?: 'draft' | 'active';
}

export function listProducts(opts?: {
  storeId?: string;
  includeArchived?: boolean;
}): Promise<ApiResult<ProductView[]>> {
  const q = new URLSearchParams();
  if (opts?.storeId) q.set('storeId', opts.storeId);
  if (opts?.includeArchived) q.set('includeArchived', 'true');
  const s = q.toString();
  return call(`/products${s ? '?' + s : ''}`);
}

export function getProduct(id: string): Promise<ApiResult<ProductView>> {
  return call(`/products/${encodeURIComponent(id)}`);
}

export function createProduct(input: ProductInput): Promise<ApiResult<ProductView>> {
  return call('/products', { method: 'POST', body: JSON.stringify(input) });
}

export function updateProduct(
  id: string,
  input: Partial<ProductInput>,
): Promise<ApiResult<ProductView>> {
  return call(`/products/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function changeProductStatus(id: string, status: string): Promise<ApiResult<ProductView>> {
  return call(`/products/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

/* ---------- File (MVP-02 batch 2, private MinIO) ---------- */
export interface FileView {
  id: string;
  tenant_id: string;
  object_key: string;
  purpose: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  sha256: string | null;
  status: 'pending' | 'quarantined' | 'scanning' | 'available' | 'blocked' | 'failed';
  scan_status: 'pending' | 'scanning' | 'clean' | 'infected' | 'error' | 'skipped';
  upload_attempt: number;
  incoming_version_id: string | null;
  final_object_key: string | null;
  final_version_id: string | null;
  final_sha256: string | null;
  final_size_bytes: number | null;
  scan_engine_version: string | null;
  scan_signature_version: string | null;
  scan_result_detail: string | null;
  scanned_at: string | null;
  created_at: string;
  updated_at: string;
}

/** Human-readable scan state. Only available+clean permits download/attach. */
export function scanLabel(f: Pick<FileView, 'status' | 'scan_status'>): {
  text: string;
  tone: 'ok' | 'warn' | 'bad';
} {
  if (f.status === 'available' && f.scan_status === 'clean')
    return { text: '安全扫描通过', tone: 'ok' };
  if (f.scan_status === 'infected' || f.status === 'blocked')
    return { text: '已拦截（检出风险）', tone: 'bad' };
  if (f.scan_status === 'skipped') return { text: '未扫描·禁止使用', tone: 'bad' };
  if (f.scan_status === 'error') return { text: '扫描异常·隔离中', tone: 'bad' };
  if (f.status === 'scanning' || f.scan_status === 'scanning')
    return { text: '安全扫描中…', tone: 'warn' };
  if (f.status === 'quarantined') return { text: '隔离中·待扫描', tone: 'warn' };
  if (f.status === 'failed') return { text: '上传校验失败', tone: 'bad' };
  return { text: '待上传确认', tone: 'warn' };
}

export interface UploadIntent {
  file: FileView;
  upload_url: string;
  upload_headers: Record<string, string>;
  expires_in: number;
}

export function listFiles(): Promise<ApiResult<FileView[]>> {
  return call('/files');
}

/** GET /files/:id — reads only the current tenant's file metadata. */
export function getFile(id: string): Promise<ApiResult<FileView>> {
  return call(`/files/${encodeURIComponent(id)}`);
}

export function createUploadIntent(input: {
  filename: string;
  contentType: string;
  sizeBytes: number;
  purpose: 'product_cover' | 'digital_delivery';
}): Promise<ApiResult<UploadIntent>> {
  return call('/files/upload-intent', { method: 'POST', body: JSON.stringify(input) });
}

/** Upload bytes directly to MinIO via the presigned URL, reporting progress. */
export function uploadToStorage(
  intent: UploadIntent,
  file: File,
  onProgress?: (pct: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', intent.upload_url);
    Object.entries(intent.upload_headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`upload HTTP ${xhr.status}`));
    xhr.onerror = () => reject(new Error('upload network error'));
    xhr.send(file);
  });
}

export function confirmUpload(
  id: string,
  input: {
    sizeBytes: number;
    contentType: string;
    sha256?: string;
  },
): Promise<ApiResult<FileView>> {
  return call(`/files/${encodeURIComponent(id)}/confirm`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function getDownloadUrl(
  id: string,
): Promise<ApiResult<{ file: FileView; download_url: string; expires_in: number }>> {
  return call(`/files/${encodeURIComponent(id)}/download-url`);
}

export function rescanFile(id: string): Promise<ApiResult<FileView>> {
  return call(`/files/${encodeURIComponent(id)}/rescan`, { method: 'POST' });
}

/* ---------- Merchant operations (Commercial V1) ---------- */
export interface MerchantRefundView {
  refundId: string;
  orderNo: string;
  status: string;
  providerStatus: string;
  ledgerStatus: string;
  authoritativeEvidenceAvailable?: boolean;
  evidenceMode?: 'MOCK_ONLY_ORDER_BINDING' | 'NO_AUTHORITATIVE_BINDING';
  amountMinor: string;
  currency: string;
  isFullRefund: boolean;
  entitlementRevoked: boolean;
  generation: number;
  createdAt: string;
  updatedAt: string;
  statusHistory: Array<{ action?: string; reasonCode?: string; createdAt?: string }>;
}

export interface MerchantTransactionView {
  type: 'ORDER' | 'REFUND';
  reference: string;
  order_no: string;
  status: string;
  amount_minor: number;
  currency: string;
  created_at: string;
  counterparty: string | null;
  ledger: {
    source: 'FINANCIAL_EVENT';
    scope: string;
    idempotency_key: string;
    event_id: string | null;
    recorded_state: string | null;
    amount_minor: string | null;
    currency: string | null;
    digest: string | null;
    policy_version: number | null;
  } | null;
  ledger_status: string | null;
  ledger_journal_id: string | null;
  evidence_digest: string | null;
}

export interface MerchantReviewStatus {
  tenant_id: string;
  operational_status: string;
  review_decision: string | null;
  review_decision_source: 'MERCHANT_REVIEW' | 'NOT_SUBMITTED' | 'NOT_IMPLEMENTED';
  note: string;
}

/** Phase 3.1 A: richer KYB status backed by the non-persistent source model. */
export interface MerchantKybStatus {
  tenant_id: string;
  review_state: 'NOT_SUBMITTED' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'NEEDS_INFO';
  display_state:
    'NOT_SUBMITTED' | 'SUBMITTED' | 'NEEDS_INFO' | 'RESUBMITTED' | 'APPROVED' | 'REJECTED';
  submission_count: number;
  last_submitted_at: string | null;
  last_submission_note: string | null;
  review_case_id: string | null;
  storage_mode: 'NON_PERSISTENT_MOCK';
  platform_decision_authority: 'PLATFORM_ONLY';
  note: string;
}

export interface MerchantKybHistoryEntry {
  id: string;
  action: string;
  from_state: string | null;
  to_state: string | null;
  reason_code: string | null;
  actor_ref: string;
  created_at: string;
}

export function listMerchantRefunds(orderNo?: string): Promise<ApiResult<MerchantRefundView[]>> {
  return call(`/merchant/refunds${orderNo ? `?orderNo=${encodeURIComponent(orderNo)}` : ''}`);
}

export function requestMerchantRefund(input: {
  orderNo: string;
  amountMinor: number;
  reason: string;
}): Promise<ApiResult<MerchantRefundView>> {
  return call('/merchant/refunds', { method: 'POST', body: JSON.stringify(input) });
}

export function getMerchantRefund(refundId: string): Promise<ApiResult<MerchantRefundView>> {
  return call(`/merchant/refunds/${encodeURIComponent(refundId)}`);
}

export function listMerchantTransactions(): Promise<ApiResult<MerchantTransactionView[]>> {
  return call('/merchant/transactions');
}

export function getMerchantReviewStatus(): Promise<ApiResult<MerchantReviewStatus>> {
  return call('/merchant/review-status');
}

export function getMerchantKybStatus(): Promise<ApiResult<MerchantKybStatus>> {
  return call('/merchant/kyb/status');
}

export function submitMerchantKyb(input: {
  legalName: string;
  registrationNumber?: string | null;
  countryCode: string;
  registeredAddress: string;
  contactEmail?: string | null;
  note?: string | null;
  supplement?: boolean;
}): Promise<ApiResult<MerchantKybStatus>> {
  return call('/merchant/kyb/submissions', { method: 'POST', body: JSON.stringify(input) });
}

export function getMerchantKybHistory(): Promise<ApiResult<MerchantKybHistoryEntry[]>> {
  return call('/merchant/kyb/history');
}

export function isOk<T>(r: ApiResult<T>): r is Ok<T> {
  return (r as Ok<T>).ok === true;
}

/** D-3 Policy B: stable 422 code for orders without authoritative payment evidence. */
export function isAuthoritativeEvidenceMissing<T>(r: ApiResult<T>): boolean {
  return !isOk(r) && r.error.code === 'REFUND_AUTHORITATIVE_EVIDENCE_MISSING';
}
