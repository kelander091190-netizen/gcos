/** Auto-generated from current DTO class source. Verify against runtime responses before use. */
/* eslint-disable @typescript-eslint/no-explicit-any */

/** Source: apps/api/src/auth/auth.dto.ts */
export interface RegisterDto {
  email: : string; // SENSITIVE. @IsEmail({}, { message: 'email must be a valid email address' }) @MaxLength(254)
  password: : string; // SENSITIVE. @IsString() @MinLength(8, { message: 'password must be at least 8 characters' }) @MaxLength(128)
  merchantName: : string; // @IsString() @MinLength(1, { message: 'merchantName is required' }) @MaxLength(120)
}

/** Source: apps/api/src/auth/auth.dto.ts */
export interface LoginDto {
  email: : string; // SENSITIVE. @IsEmail({}, { message: 'email must be a valid email address' }) @MaxLength(254)
  password: : string; // SENSITIVE. @IsString() @MinLength(1) @MaxLength(128)
}

/** Source: apps/api/src/buyer/buyer-cart.dto.ts */
export interface BuyerCartPrepareDto {
  storeSlug: : string; // @IsString() @MinLength(3) @MaxLength(40) @SLUG_RULE
  productId: : string; // @ULID_RULE
  buyerEmail: : string; // SENSITIVE. @IsEmail() @MaxLength(254)
  idempotencyKey: : string; // @IsString() @MinLength(8) @MaxLength(128) @Matches(/^[A-Za-z0-9._:-]+$/, { message: 'idempotencyKey is invalid' })
  regionCode: : string; // @Matches(/^[A-Z]{2}$/, { message: 'regionCode must be a 2-letter uppercase region' })
}

/** Source: apps/api/src/buyer/buyer-scoped-cart.dto.ts */
export interface BuyerCartAddItemDto {
  productId: : string; // @ULID_RULE
  quantity: : number; // @IsInt() @Min(1) @Max(99)
  expectedVersion: : number; // @IsInt() @Min(1)
}

/** Source: apps/api/src/buyer/buyer-scoped-cart.dto.ts */
export interface BuyerCartUpdateQuantityDto {
  quantity: : number; // @IsInt() @Min(1) @Max(99)
  expectedVersion: : number; // @IsInt() @Min(1)
}

/** Source: apps/api/src/buyer/buyer-scoped-cart.dto.ts */
export interface BuyerCartCancelDto {
  expectedVersion: : number; // @IsInt() @Min(1)
}

/** Source: apps/api/src/buyer/buyer.dto.ts */
export interface CreateBuyerSessionDto {
  email?: string; // SENSITIVE. @IsOptional() @IsEmail() @MaxLength(320)
}

/** Source: apps/api/src/buyer/buyer.dto.ts */
export interface ClaimRequestDto {
  email: : string; // SENSITIVE. @IsEmail() @MaxLength(320)
  orderNo: : string; // @IsString() @MaxLength(128)
}

/** Source: apps/api/src/buyer/buyer.dto.ts */
export interface ClaimConfirmDto {
  code: : string; // @Matches(/^[0-9]{6}$/, { message: 'must be a 6-digit verification code' })
}

/** Source: apps/api/src/buyer/buyer.dto.ts */
export interface CreateBuyerOrderDto {
  storeSlug: : string; // @IsString() @MaxLength(200)
  productId: : string; // @IsString() @MaxLength(26)
  buyerEmail: : string; // SENSITIVE. @IsEmail() @MaxLength(320)
}

/** Source: apps/api/src/buyer/buyer.dto.ts */
export interface BuyerCheckoutDto {
  cartId: : string; // @Matches(/^[0-9A-HJKMNP-TV-Z]{26}$/, { message: 'cartId must be a 26-char ULID' })
  quoteId: : string; // @Matches(/^[0-9A-HJKMNP-TV-Z]{26}$/, { message: 'quoteId must be a 26-char ULID' })
  cartVersion: : number; // @IsInt() @Min(1)
  termsVersion: : string; // @IsString() @MaxLength(128)
  regionCode: : string; // @Matches(/^[A-Z]{2}$/, { message: 'regionCode must be a 2-letter uppercase region' })
}

/** Source: apps/api/src/cart/cart.dto.ts */
export interface CreateCartDto {
  buyerEmail: : string; // SENSITIVE. @IsEmail() @MaxLength(254)
  quoteId: : string; // @ULID_RULE
}

/** Source: apps/api/src/cart/cart.dto.ts */
export interface AddCartItemDto {
  productId: : string; // @ULID_RULE
  quantity: : number; // @IsInt() @Min(1) @Max(99)
  expectedVersion: : number; // @IsInt() @Min(1)
}

/** Source: apps/api/src/cart/cart.dto.ts */
export interface UpdateCartItemDto {
  quantity: : number; // @IsInt() @Min(1) @Max(99)
  expectedVersion: : number; // @IsInt() @Min(1)
}

/** Source: apps/api/src/cart/cart.dto.ts */
export interface CancelCartDto {
  expectedVersion: : number; // @IsInt() @Min(1)
}

/** Source: apps/api/src/files/file.dto.ts */
export interface CreateUploadDto {
  filename: : string; // @IsString() @MinLength(1) @MaxLength(255)
  contentType: : string; // @IsString() @MaxLength(128) @Matches(/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/, { message: 'contentType must be a valid MIME type', })
  sizeBytes: : number; // @IsInt() @Min(1) @Max(MAX_FILE_BYTES)
  purpose: : 'product_cover' | 'digital_delivery'; // @IsIn(['product_cover', 'digital_delivery'])
}

/** Source: apps/api/src/files/file.dto.ts */
export interface ConfirmUploadDto {
  sizeBytes: : number; // @IsInt() @Min(1) @Max(MAX_FILE_BYTES)
  contentType: : string; // @IsString() @MaxLength(128)
  sha256?: string; // @IsOptional() @IsString() @Matches(/^[a-f0-9]{64}$/, { message: 'sha256 must be 64 lowercase hex chars' })
}

/** Source: apps/api/src/financial-ledger/governance/finance-governance.dto.ts */
export interface CreateApprovalDto {
  applicationId: : string; // @IsString() @Matches(/^[0-9A-HJKMNP-TV-Z]{26}$/)
  period: : string; // @IsString() @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
}

/** Source: apps/api/src/financial-ledger/governance/finance-governance.dto.ts */
export interface DecideApprovalDto {
  action: : 'APPROVE' | 'REJECT'; // @IsEnum(['APPROVE', 'REJECT'])
  reason: : string; // @IsString() @MinLength(3) @MaxLength(256)
}

/** Source: apps/api/src/financial-ledger/governance/finance-governance.dto.ts */
export interface LockPeriodDto {
  target: : 'LOCKED' | 'CLOSED'; // @IsEnum(['LOCKED', 'CLOSED'])
}

/** Source: apps/api/src/fulfillment/fulfillment.dto.ts */
export interface CreateServiceProfileDto {
  name: : string; // @IsString() @MinLength(2) @MaxLength(120) @Matches(/\S/, { message: 'name must not be blank' })
  description?: string | null; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500)
}

/** Source: apps/api/src/fulfillment/fulfillment.dto.ts */
export interface CreateServiceOrderDto {
  orderNo: : string; // @IsString() @MinLength(1) @MaxLength(64)
  serviceProfileId: : string; // @IsString() @MinLength(26) @MaxLength(26)
  title: : string; // @IsString() @MinLength(2) @MaxLength(160) @Matches(/\S/, { message: 'title must not be blank' })
}

/** Source: apps/api/src/fulfillment/fulfillment.dto.ts */
export interface RecordServiceEventDto {
  type: : ServiceOrderEventType; // @IsEnum(['CREATED', 'START', 'MARK_DELIVERED', 'COMPLETE', 'BLOCK', 'RAISE_EXCEPTION', 'CANCEL'])
  note?: string | null; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500)
}

/** Source: apps/api/src/identity/identity.dto.ts */
export interface MerchantKybSubmitDto {
  legalName: : string; // @IsString() @MinLength(2) @MaxLength(160) @Matches(/\S/, { message: 'legalName must not be blank' })
  registrationNumber?: string | null; // @ApiPropertyOptional({ description: '企业注册号（业务标识，不是身份证件号）' }) @IsOptional() @IsString() @MaxLength(64)
  countryCode: : string; // @IsString() @Matches(/^[A-Z]{2}$/, { message: 'countryCode must be a two-letter uppercase code' })
  registeredAddress: : string; // @IsString() @MinLength(2) @MaxLength(300) @Matches(/\S/, { message: 'registeredAddress must not be blank' })
  contactEmail?: string | null; // SENSITIVE. @ApiPropertyOptional({ description: '业务联系邮箱，非登录邮箱' }) @IsOptional() @IsString() @MaxLength(254) @Matches(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, { message: 'contactEmail 
  note?: string | null; // @ApiPropertyOptional({ description: '补充说明 / 补充材料说明' }) @IsOptional() @IsString() @MaxLength(500)
  supplement?: boolean; // @ApiPropertyOptional({ description: '标识本次提交为补充或重新提交' }) @IsOptional() @IsBoolean()
  subjectType?: 'ENTITY' | 'SOLE_PROPRIETOR' | 'INDIVIDUAL_CREATOR'; // @ApiPropertyOptional({ description: '主体类型；默认 ENTITY，不改变收款资格' }) @IsOptional() @IsEnum(['ENTITY', 'SOLE_PROPRIETOR', 'INDIVIDUAL_CREATOR'])
}

/** Source: apps/api/src/identity/identity.dto.ts */
export interface PlatformIdentityDecisionDto {
  outcome: : 'APPROVED' | 'REJECTED' | 'NEEDS_INFO' | 'VERIFIED' | 'WITHDRAWN'; // @IsEnum(['APPROVED', 'REJECTED', 'NEEDS_INFO', 'VERIFIED', 'WITHDRAWN'])
  reasonCode?: string | null; // @ApiPropertyOptional({ description: '拒绝 / 补充资料原因；REJECTED 与 NEEDS_INFO 必填' }) @IsOptional() @IsString() @MaxLength(200)
  confirmPassword: : string; // SENSITIVE. @IsString() @MinLength(1) @MaxLength(200)
}

/** Source: apps/api/src/identity/identity.dto.ts */
export interface NaturalPersonInputDto {
  displayName: : string; // @IsString() @MinLength(2) @MaxLength(120) @Matches(/\S/, { message: 'displayName must not be blank' })
  nationality?: string | null; // @ApiPropertyOptional() @IsOptional() @IsString() @Matches(/^[A-Z]{2}$/, { message: 'nationality must be a two-letter uppercase code' })
  maskedBirthDate?: string | null; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(7) @Matches(/^(\d{4}-\*\*|\*\*\*\*-\*\*)$/, { message: 'maskedBirthDate must be masked (YYYY-** or *
  externalSubjectRef?: string | null; // @ApiPropertyOptional({ description: ' opaque external subject reference; no document number' }) @IsOptional() @IsString() @MaxLength(120)
}

/** Source: apps/api/src/identity/identity.dto.ts */
export interface PersonRelationshipInputDto {
  entityId: : string; // @IsString() @MinLength(26) @MaxLength(26)
  personId: : string; // @IsString() @MinLength(26) @MaxLength(26)
  scope?: string | null; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160)
  validFrom?: string | null; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(10)
  validTo?: string | null; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(10)
}

/** Source: apps/api/src/identity/identity.dto.ts */
export interface KycCaseInputDto {
  personId: : string; // @IsString() @MinLength(26) @MaxLength(26)
  reasonCode?: string | null; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200)
}

/** Source: apps/api/src/identity/identity.dto.ts */
export interface IdentityObjectRegisterDto {
  caseId: : string; // @IsString() @MinLength(26) @MaxLength(26)
  purpose: : 'KYB_VERIFICATION' | 'KYC_VERIFICATION' | 'RISK_REVIEW'; // @IsEnum(['KYB_VERIFICATION', 'KYC_VERIFICATION', 'RISK_REVIEW'])
  sha256: : string; // @IsString() @Matches(/^[a-f0-9]{64}$/i, { message: 'sha256 must be a 64-char hex digest' })
  sizeBytes: : number; // @IsInt() @Min(1) @Max(10 * 1024 * 1024)
  contentType: : 'application/json' | 'application/pdf' | 'image/png' | 'image/jpeg'; // @IsEnum(['application/json', 'application/pdf', 'image/png', 'image/jpeg'])
}

/** Source: apps/api/src/identity/identity.dto.ts */
export interface IdentityObjectAccessDto {
  objectId: : string; // @IsString() @MinLength(26) @MaxLength(26)
  purpose: : 'KYB_VERIFICATION' | 'KYC_VERIFICATION' | 'RISK_REVIEW'; // @IsEnum(['KYB_VERIFICATION', 'KYC_VERIFICATION', 'RISK_REVIEW'])
  caseId: : string; // @IsString() @MinLength(26) @MaxLength(26)
}

/** Source: apps/api/src/identity/identity.dto.ts */
export interface IdentityAppealDto {
  reasonCode: : string; // @IsString() @MinLength(2) @MaxLength(200)
}

/** Source: apps/api/src/identity/identity.dto.ts */
export interface KycSubmissionDto {
  note?: string | null; // @ApiPropertyOptional({ description: '补充说明（元数据，不是身份证件号）' }) @IsOptional() @IsString() @MaxLength(200)
}

/** Source: apps/api/src/merchant/merchant-refund.dto.ts */
export interface MerchantRefundRequestDto {
  orderNo: : string; // @IsString() @MaxLength(64)
  amountMinor: : number; // @IsInt() @Min(1)
  reason: : string; // @IsString() @MaxLength(256)
}

/** Source: apps/api/src/merchant/merchant-team.dto.ts */
export interface InviteTeamMemberDto {
  email: : string; // SENSITIVE. @ApiProperty({ description: '被邀请成员邮箱（规范化小写），用于匹配已存在的 app_user' }) @IsEmail({}, { message: 'email must be a valid email address' }) @MaxLength(254, { message: 'e
  role: : TeamInvitedRole; // @ApiProperty({ description: '受邀角色；OWNER 不可通过邀请授予，仅 STAFF / FINANCE', enum: TEAM_INVITED_ROLES, }) @IsIn([...TEAM_INVITED_ROLES], { message: 'role must be STAFF 
}

/** Source: apps/api/src/merchant/merchant-team.dto.ts */
export interface RespondInvitationDto {
  token: : string; // SENSITIVE. @ApiProperty({ description: '邀请令牌（一次性，仅哈希持久化）' }) @IsString() @MinLength(20, { message: 'token must be a valid invitation token' }) @MaxLength(512, { message: '
}

/** Source: apps/api/src/merchant/merchant-team.dto.ts */
export interface UpdateTeamMemberRoleDto {
  role: : TeamInvitedRole; // @ApiProperty({ description: '目标成员的新角色；OWNER 不可通过此接口授予' }) @IsIn([...TEAM_INVITED_ROLES], { message: 'role must be STAFF or FINANCE' })
}

/** Source: apps/api/src/merchant/merchant.dto.ts */
export interface UpdateProfileDto {
  displayName?: string; // @ApiPropertyOptional({ description: '商户对外展示名称', minLength: 1, maxLength: 120 }) @IsOptional() @IsString() @MinLength(1, { message: 'displayName must not be empt
  contactEmail?: string | null; // SENSITIVE. @ApiPropertyOptional({ description: '商户业务联系邮箱（非登录邮箱）', nullable: true }) @IsOptional() @IsEmail({}, { message: 'contactEmail must be a valid email address' }) @
}

/** Source: apps/api/src/ops/dto/ops.dto.ts */
export interface CreateDisputeDto {
  orderNo: : string; // @IsString() @MinLength(1) @MaxLength(128)
  reason: : string; // @IsString() @MinLength(3) @MaxLength(1000)
  idempotencyKey?: string; // @IsOptional() @IsString() @Matches(/^[A-Za-z0-9._:-]{1,128}$/)
}

/** Source: apps/api/src/ops/dto/ops.dto.ts */
export interface AppendEvidenceDto {
  content: : string; // @IsString() @MinLength(1) @MaxLength(4000)
}

/** Source: apps/api/src/ops/dto/ops.dto.ts */
export interface OpsReasonDto {
  reason: : string; // @IsString() @MinLength(3) @MaxLength(500)
}

/** Source: apps/api/src/ops/dto/ops.dto.ts */
export interface DisputeLinkTenantDto {
  tenantId: : string; // @IsString() @MinLength(1) @MaxLength(128)
  reason: : string; // @IsString() @MinLength(3) @MaxLength(500)
}

/** Source: apps/api/src/ops/dto/ops.dto.ts */
export interface DisputeResolveDto {
  decision: : 'RESOLVED_BUYER' | 'RESOLVED_MERCHANT'; // @IsIn(['RESOLVED_BUYER', 'RESOLVED_MERCHANT'])
  reason: : string; // @IsString() @MinLength(3) @MaxLength(500)
}

/** Source: apps/api/src/ops/dto/ops.dto.ts */
export interface CreateTicketDto {
  subject: : string; // @IsString() @MinLength(2) @MaxLength(200)
  body: : string; // @IsString() @MinLength(3) @MaxLength(4000)
  idempotencyKey?: string; // @IsOptional() @IsString() @Matches(/^[A-Za-z0-9._:-]{1,128}$/)
}

/** Source: apps/api/src/ops/dto/ops.dto.ts */
export interface TicketReplyDto {
  body: : string; // @IsString() @MinLength(1) @MaxLength(4000)
}

/** Source: apps/api/src/ops/dto/ops.dto.ts */
export interface TicketAssignDto {
  assigneeId: : string; // @IsString() @MinLength(1) @MaxLength(128)
}

/** Source: apps/api/src/ops/dto/ops.dto.ts */
export interface PlatformUserStatusDto {
  status: : 'ACTIVE' | 'SUSPENDED'; // @IsIn(['ACTIVE', 'SUSPENDED'])
  reason: : string; // @IsString() @MinLength(3) @MaxLength(500)
}

/** Source: apps/api/src/ops/dto/ops.dto.ts */
export interface PlatformUserRoleDto {
  role: : 'PLATFORM_OWNER' | 'PLATFORM_ADMIN' | 'PLATFORM_SUPPORT' | 'PLATFORM_VIEWER'; // @IsIn(['PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_SUPPORT', 'PLATFORM_VIEWER'])
  reason: : string; // @IsString() @MinLength(3) @MaxLength(500)
}

/** Source: apps/api/src/ops/dto/ops.dto.ts */
export interface PlatformSettingDto {
  value: : string; // @IsString() @MaxLength(4000)
  reason: : string; // @IsString() @MinLength(3) @MaxLength(500)
}

/** Source: apps/api/src/ops/dto/ops.dto.ts */
export interface OutboxListQueryDto {
  status?: (typeof OUTBOX_STATUSES)[number]; // @IsOptional() @IsIn(OUTBOX_STATUSES)
}

/** Source: apps/api/src/ops/dto/ops.dto.ts */
export interface OutboxRelayDto {
  limit?: number; // @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(OUTBOX_RELAY_MAX_BATCH)
  reason?: string; // @IsOptional() @IsString() @MaxLength(500)
}

/** Source: apps/api/src/order/order.dto.ts */
export interface CreateOrderDto {
  storeSlug: : string; // @IsString() @MinLength(3) @MaxLength(40) @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'storeSlug is invalid' })
  productId: : string; // @IsString() @MinLength(26) @MaxLength(26)
  buyerEmail: : string; // SENSITIVE. @IsEmail() @MaxLength(254)
}

/** Source: apps/api/src/order/order.dto.ts */
export interface MockPayDto {
  accessToken: : string; // SENSITIVE. @IsString() @MinLength(1) @MaxLength(128)
}

/** Source: apps/api/src/order/order.dto.ts */
export interface BuyerOrderQueryDto {
  accessToken: : string; // SENSITIVE. @IsString() @MinLength(1) @MaxLength(128)
}

/** Source: apps/api/src/order/order.dto.ts */
export interface MerchantOrderListQueryDto {
  orderNo?: string;
  status?: string;
  paymentStatus?: string;
  from?: string;
  to?: string;
  page?: string;
  pageSize?: string;
}

/** Source: apps/api/src/platform/platform.dto.ts */
export interface PlatformLoginDto {
  email: : string; // SENSITIVE. @IsEmail({}, { message: 'email must be a valid email address' }) @MaxLength(254)
  password: : string; // SENSITIVE. @IsString() @MinLength(1) @MaxLength(128)
}

/** Source: apps/api/src/platform/platform.dto.ts */
export interface MerchantStatusDto {
  status: : 'active' | 'suspended'; // @IsIn(['active', 'suspended'])
  reason: : string; // @IsString() @MinLength(3, { message: 'a reason of at least 3 characters is required' }) @MaxLength(500)
  confirmPassword: : string; // SENSITIVE. @IsString() @MinLength(1) @MaxLength(128)
}

/** Source: apps/api/src/product/product.dto.ts */
export interface CreateProductDto {
  name: : string; // @IsString() @MinLength(1) @MaxLength(200)
  description?: string; // @IsOptional() @IsString() @MaxLength(4000)
  storeId: : string; // @IsString() @MinLength(26) @MaxLength(26)
  coverFileId?: string; // @IsOptional() @IsString() @MinLength(26) @MaxLength(26)
  digitalFileId?: string; // @IsOptional() @IsString() @MaxLength(26)
  category?: string; // @IsOptional() @IsString() @MaxLength(80)
  amountMinor: : number; // @IsInt() @Min(0) @Max(MAX_MINOR)
  pricingCurrency: : string; // @IsString() @Matches(CURRENCY_RE, { message: 'pricingCurrency must be 3 uppercase letters' })
  type: : 'digital' | 'physical'; // @IsIn(['digital', 'physical'])
  status?: 'draft' | 'active'; // @IsOptional() @IsIn(['draft', 'active'])
}

/** Source: apps/api/src/product/product.dto.ts */
export interface UpdateProductDto {
  name?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(1) @MaxLength(200)
  description?: string; // @IsOptional() @IsString() @MaxLength(4000)
  category?: string; // @IsOptional() @IsString() @MaxLength(80)
  amountMinor?: number; // @IsOptional() @IsInt() @Min(0) @Max(MAX_MINOR)
  pricingCurrency?: string; // @IsOptional() @IsString() @Matches(CURRENCY_RE, { message: 'pricingCurrency must be 3 uppercase letters' })
  coverFileId?: string; // @IsOptional() @IsString() @MinLength(26) @MaxLength(26)
  digitalFileId?: string; // @IsOptional() @IsString() @MinLength(26) @MaxLength(26)
}

/** Source: apps/api/src/providers/provider.dto.ts */
export interface UpsertProviderAccountDto {
  providerId: : 'airwallex'; // @ApiProperty({ enum: ['airwallex'] }) @IsIn(['airwallex'])
  providerAccountId: : string; // @ApiProperty() @IsString() @MinLength(1) @MaxLength(200)
  gcosMerchantId: : string; // @ApiProperty() @IsString() @MinLength(1) @MaxLength(26)
  legalEntityType: : string; // @ApiProperty({ enum: LEGAL_ENTITY_TYPES }) @IsIn(LEGAL_ENTITY_TYPES)
  countryCode: : string; // @ApiProperty({ description: 'ISO 3166-1 alpha-2 country code' }) @IsString() @Matches(/^[A-Z]{2}$/)
  onboardingStatus?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80)
  verificationStatus?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80)
  paymentActivationStatus?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80)
  payoutEligibilityStatus?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80)
  restrictedCapability?: string | null; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(160)
  providerStatusSource?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80)
  statusReason?: string | null; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500)
}

/** Source: apps/api/src/providers/provider.dto.ts */
export interface ActivateProviderBindingDto {
  providerId: : 'airwallex'; // @ApiProperty({ enum: ['airwallex'] }) @IsIn(['airwallex'])
  providerAccountId: : string; // @ApiProperty() @IsString() @MinLength(1) @MaxLength(200)
  environment: : 'SANDBOX'; // @ApiProperty({ enum: ['SANDBOX'] }) @IsIn(['SANDBOX'])
  evidenceSha256: : string; // @ApiProperty({ description: 'Canonical SHA-256 digest of the approval evidence' }) @IsString() @Matches(/^[0-9a-f]{64}$/)
}

/** Source: apps/api/src/quote/quote.dto.ts */
export interface CreateQuoteDto {
  productId: : string; // @ULID_RULE
  idempotencyKey: : string; // @IsString() @MinLength(1) @MaxLength(255)
  regionCode?: string; // @IsOptional() @IsString() @MinLength(2) @MaxLength(16) @Matches(/^[A-Za-z0-9_-]+$/, { message: 'regionCode is invalid' })
}

/** Source: apps/api/src/quote/quote.dto.ts */
export interface ConsumeQuoteDto {
  buyerEmail: : string; // SENSITIVE. @IsEmail() @MaxLength(254)
  requestId: : string; // @IsString() @MinLength(1) @MaxLength(255)
  accessToken: : string; // SENSITIVE. @IsString() @MinLength(20) @MaxLength(512)
}

/** Source: apps/api/src/quote/quote.dto.ts */
export interface RevokeAccessDto {
  accessToken: : string; // SENSITIVE. @IsString() @MinLength(20) @MaxLength(512)
}

/** Source: apps/api/src/refund/refund.dto.ts */
export interface MoneyDto {
  amount_minor: : number; // @IsInt() @Min(1)
  currency: : string; // @Matches(/^[A-Z]{3}$/, { message: 'currency must be a 3-letter uppercase code' })
}

/** Source: apps/api/src/refund/refund.dto.ts */
export interface RefundRequestDto {
  reason: : string; // @IsString() @MaxLength(256)
  amount: : MoneyDto; // @ValidateNested() @Type(() => MoneyDto)
}

/** Source: apps/api/src/refund/refund.dto.ts */
export interface PlatformRefundReviewDto {
  confirmPassword: : string; // SENSITIVE. @IsString() @MinLength(1) @MaxLength(128)
}

/** Source: apps/api/src/refund/refund.dto.ts */
export interface PlatformRefundDecisionDto {
  decision: : 'APPROVED' | 'REJECTED'; // @IsEnum(['APPROVED', 'REJECTED'])
  reasonCode: : string; // @IsString() @MaxLength(128)
  confirmPassword: : string; // SENSITIVE. @IsString() @MinLength(1) @MaxLength(128)
  expectedGeneration?: number; // @IsOptional() @IsInt() @Min(1)
}

/** Source: apps/api/src/refund/refund.dto.ts */
export interface PlatformRefundSubmitDto {
  channel: : 'MOCK'; // @Equals('MOCK')
  scenario: : 'SUCCESS' | 'FAIL' | 'UNKNOWN' | 'DUPLICATE' | 'CONFLICT'; // @IsEnum(['SUCCESS', 'FAIL', 'UNKNOWN', 'DUPLICATE', 'CONFLICT'])
  confirmPassword: : string; // SENSITIVE. @IsString() @MinLength(1) @MaxLength(128)
  expectedGeneration?: number; // @IsOptional() @IsInt() @Min(1)
}

/** Source: apps/api/src/refund/refund.dto.ts */
export interface PlatformUnknownResolutionDto {
  resolution: : 'PROCESSING' | 'SUCCEEDED' | 'FAILED'; // @IsEnum(['PROCESSING', 'SUCCEEDED', 'FAILED'])
  evidenceSha256: : string; // @Matches(/^[a-f0-9]{64}$/, { message: 'evidenceSha256 must be 64 lowercase hex chars' })
  reasonCode: : string; // @IsString() @MaxLength(128)
  confirmPassword: : string; // SENSITIVE. @IsString() @MinLength(1) @MaxLength(128)
  expectedGeneration?: number; // @IsOptional() @IsInt() @Min(1)
}

/** Source: apps/api/src/reporting/reporting.dto.ts */
export interface ReportQueryDto {
  from: : string; // @ApiPropertyOptional({ description: 'UTC 起始时刻（含），ISO-8601 Z', example: '2026-12-01T00:00:00Z', }) @IsISO8601({ strict: true }) @Matches(UTC_INSTANT, { message: 
  to: : string; // @ApiPropertyOptional({ description: 'UTC 结束时刻（不含），ISO-8601 Z', example: '2026-12-08T00:00:00Z', }) @IsISO8601({ strict: true }) @Matches(UTC_INSTANT, { message:
  currency?: string; // @ApiPropertyOptional({ description: '可选币种白名单；省略时按币种分组返回全部', enum: REPORT_CURRENCIES, }) @IsOptional() @IsIn(REPORT_CURRENCIES, { message: 'currency must be one 
}

/** Source: apps/api/src/settlement/settlement.dto.ts */
export interface CreateSettlementApplicationDto {
  orderNo: : string; // @IsString() @MinLength(6) @MaxLength(64)
  reason: : string; // @IsString() @MinLength(1) @MaxLength(500)
  idempotencyKey: : string; // @IsString() @MinLength(26) @MaxLength(128) @Matches(/^[A-Za-z0-9._:-]+$/, { message: 'idempotencyKey has an unsupported format' })
}

/** Source: apps/api/src/store/store.dto.ts */
export interface CreateStoreDto {
  name: : string; // @IsString() @MinLength(1) @MaxLength(120)
  slug: : string; // @IsString() @MinLength(3) @MaxLength(40) @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'slug must be lowercase ASCII letters/digits with single hyphens', })
  description?: string; // @IsOptional() @IsString() @MaxLength(2000)
  logoRef?: string; // @IsOptional() @IsString() @MaxLength(500) @Matches(/^(https?:\/\/|s3:\/\/|minio:\/\/|\/objects\/)?[^\s]*$/, { message: 'logoRef has an unsupported format', })
  isPublic?: boolean; // @IsOptional() @IsBoolean()
}

/** Source: apps/api/src/store/store.dto.ts */
export interface UpdateStoreDto {
  name?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(1) @MaxLength(120)
  slug?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(3) @MaxLength(40) @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'slug must be lowercase ASCII le
  description?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000)
  logoRef?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) @Matches(/^(https?:\/\/|s3:\/\/|minio:\/\/|\/objects\/)?[^\s]*$/, { message: 'logoRef has an un
  isPublic?: boolean; // @ApiPropertyOptional() @IsOptional() @IsBoolean()
}

/** Source: apps/api/src/website/website.dto.ts */
export interface CreateWebsiteDto {
  name: : string; // @IsString() @MinLength(1) @MaxLength(120)
  slug: : string; // @IsString() @MinLength(3) @MaxLength(40) @Matches(SLUG_RE, { message: 'slug must be lowercase ASCII with single hyphens' })
  pageSlug?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) @Matches(SLUG_RE, { message: 'pageSlug must be lowercase ASCII with single hyphens' })
  pageTitle?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120)
}

/** Source: apps/api/src/website/website.dto.ts */
export interface UpdateWebsiteDto {
  name?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(1) @MaxLength(120)
  slug?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(3) @MaxLength(40) @Matches(SLUG_RE, { message: 'slug must be lowercase ASCII with single hyphens' })
}

/** Source: apps/api/src/website/website.dto.ts */
export interface CreatePageDto {
  slug: : string; // @IsString() @MinLength(1) @MaxLength(40) @Matches(SLUG_RE, { message: 'slug must be lowercase ASCII with single hyphens' })
  title?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120)
  isHome?: boolean; // @ApiPropertyOptional() @IsOptional() @IsBoolean()
}

/** Source: apps/api/src/website/website.dto.ts */
export interface UpdateDraftDto {
  blocks: : unknown[]; // @IsArray() @ArrayMaxSize(100)
  themeTokens?: Record<string, unknown>; // SENSITIVE. @ApiPropertyOptional() @IsOptional() @IsObject()
}

/** Source: apps/api/src/website/website.dto.ts */
export interface PublishDto {
  note?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500)
}

/** Source: apps/api/src/website/website.dto.ts */
export interface RenamePageDto {
  title?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(1) @MaxLength(120)
  slug?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) @Matches(SLUG_RE, { message: 'slug must be lowercase ASCII with single hyphens' })
}

/** Source: apps/api/src/website/website.dto.ts */
export interface ReorderPagesDto {
  pageIds: : string[]; // @IsArray() @ArrayMaxSize(100) @IsString({ each: true })
}

/** Source: apps/api/src/website/website.dto.ts */
export interface SocialLinkDto {
  platform: : string; // @IsString() @MinLength(1) @MaxLength(30) @Matches(/^[a-z0-9_-]+$/, { message: 'platform must be lowercase ASCII' })
  url: : string; // @IsString() @MinLength(1) @MaxLength(2000)
  label?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120)
}

/** Source: apps/api/src/website/website.dto.ts */
export interface UpdateSettingsDto {
  seoTitle?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200)
  seoDescription?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500)
  ogImage?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40)
  favicon?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40)
  socialLinks?: SocialLinkDto[]; // @ApiPropertyOptional() @IsOptional() @IsArray() @ArrayMaxSize(12)
  themePreset?: string; // @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40)
}

/** Source: apps/api/src/website/website.dto.ts */
export interface ImportTemplateDto {
  template: : Record<string, unknown>; // @IsObject()
}

/** Source: apps/api/src/website/website.dto.ts */
export interface SaveTemplateDto {
  websiteId: : string; // @IsString() @MinLength(1) @MaxLength(40)
  name: : string; // @IsString() @MinLength(1) @MaxLength(120)
  slug: : string; // @IsString() @MinLength(3) @MaxLength(40) @Matches(SLUG_RE, { message: 'slug must be lowercase ASCII with single hyphens' })
  version?: number; // @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1)
}

/** Source: apps/api/src/website/website.dto.ts */
export interface ImportRegisteredTemplateDto {
  templateId?: string; // @IsOptional() @IsString() @MinLength(1) @MaxLength(40)
  websiteId: : string; // @IsString() @MinLength(1) @MaxLength(40)
}
