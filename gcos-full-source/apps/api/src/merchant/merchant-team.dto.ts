import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsIn, IsString, MaxLength, MinLength } from 'class-validator';

/**
 * Phase 21B+22 Workstream B — merchant team self-service DTOs.
 *
 * These DTOs are strictly additive and API-local. `tenantId`, `actorUserId`,
 * `invitationId` (on create) and every internal role assignment are derived
 * exclusively from the authenticated session in the service layer; a client
 * cannot smuggle any of them through the request body (global ValidationPipe
 * uses whitelist + forbidNonWhitelisted).
 */

export const TEAM_INVITED_ROLES = ['MERCHANT_STAFF', 'MERCHANT_FINANCE'] as const;
export type TeamInvitedRole = (typeof TEAM_INVITED_ROLES)[number];

export const TEAM_MEMBER_ROLES = ['MERCHANT_OWNER', 'MERCHANT_STAFF', 'MERCHANT_FINANCE'] as const;
export type TeamMemberRole = (typeof TEAM_MEMBER_ROLES)[number];

export class InviteTeamMemberDto {
  @ApiProperty({ description: '被邀请成员邮箱（规范化小写），用于匹配已存在的 app_user' })
  @IsEmail({}, { message: 'email must be a valid email address' })
  @MaxLength(254, { message: 'email must be at most 254 characters' })
  email!: string;

  @ApiProperty({
    description: '受邀角色；OWNER 不可通过邀请授予，仅 STAFF / FINANCE',
    enum: TEAM_INVITED_ROLES,
  })
  @IsIn([...TEAM_INVITED_ROLES], { message: 'role must be STAFF or FINANCE' })
  role!: TeamInvitedRole;
}

export class RespondInvitationDto {
  @ApiProperty({ description: '邀请令牌（一次性，仅哈希持久化）' })
  @IsString()
  @MinLength(20, { message: 'token must be a valid invitation token' })
  @MaxLength(512, { message: 'token must be at most 512 characters' })
  token!: string;
}

export class UpdateTeamMemberRoleDto {
  @ApiProperty({ description: '目标成员的新角色；OWNER 不可通过此接口授予' })
  @IsIn([...TEAM_INVITED_ROLES], { message: 'role must be STAFF or FINANCE' })
  role!: TeamInvitedRole;
}

export interface TeamMemberView {
  user_id: string;
  email: string;
  role: TeamMemberRole;
  created_at: string;
  /** Capability names derived from the authoritative MERCHANT_ROLE_PERMISSIONS matrix. */
  permissions: readonly string[];
}

export type TeamInvitationStatus = 'PENDING' | 'ACCEPTED' | 'CANCELLED' | 'EXPIRED' | 'REVOKED';

export interface TeamInvitationView {
  invitation_id: string;
  email: string;
  role: TeamInvitedRole;
  status: TeamInvitationStatus;
  /**
   * Delivery mode is explicit: no real email transport is authorized, so a
   * token is only surfaced in an INTERNAL_SIMULATION / LOCAL_DELIVERED channel.
   * In every other environment the token is SUPPRESSED and never returned.
   */
  delivery: 'LOCAL_DELIVERED' | 'SUPPRESSED';
  token: string | null;
  note: string;
  expires_at: string;
  created_at: string;
  responded_at: string | null;
}

export interface TeamPermissionsView {
  tenant_id: string;
  viewer_role: TeamMemberRole;
  roles: Readonly<Record<TeamMemberRole, readonly string[]>>;
  can_manage_members: boolean;
}
