import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { MerchantRoleGuard, RequireMerchantPermission } from '../auth/merchant-role.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import { MerchantTeamService } from './merchant-team.service';
import {
  InviteTeamMemberDto,
  RespondInvitationDto,
  UpdateTeamMemberRoleDto,
} from './merchant-team.dto';

/**
 * Phase 21B+22 Workstream B — merchant team management HTTP surface.
 *
 * All authenticated tenant identity comes ONLY from SessionGuard (`req.auth`).
 * Manage operations require `MEMBER_MANAGE` (OWNER-only in the authoritative
 * matrix); read/list operations require READ and stay tenant-scoped.
 */
@ApiTags('Merchant Team')
@Controller('merchant/team')
@UseGuards(SessionGuard)
export class MerchantTeamController {
  constructor(private readonly team: MerchantTeamService) {}

  @Get('members')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'merchantTeamMembers', summary: 'List current tenant team members' })
  async members(@Req() req: Request) {
    return ok(await this.team.listMembers(req.auth!.userId, req.auth!.tenantId), req.requestId);
  }

  @Get('invitations')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'merchantTeamInvitations', summary: 'List tenant invitations' })
  async invitations(@Req() req: Request) {
    return ok(await this.team.listInvitations(req.auth!.userId, req.auth!.tenantId), req.requestId);
  }

  @Get('permissions')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'merchantTeamPermissions', summary: 'Get role capability matrix' })
  async permissions(@Req() req: Request) {
    return ok(await this.team.permissions(req.auth!.userId, req.auth!.tenantId), req.requestId);
  }

  @Post('invitations')
  @RequireMerchantPermission(MerchantPermission.MEMBER_MANAGE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'merchantTeamInvite', summary: 'Invite a registered account' })
  async invite(@Body() dto: InviteTeamMemberDto, @Req() req: Request) {
    return ok(
      await this.team.inviteMember(req.auth!.userId, req.auth!.tenantId, dto),
      req.requestId,
    );
  }

  @Post('invitations/accept')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantTeamAcceptInvitation',
    summary: 'Accept a pending invitation',
  })
  async accept(@Body() dto: RespondInvitationDto, @Req() req: Request) {
    return ok(await this.team.acceptInvitation(req.auth!.userId, dto), req.requestId);
  }

  @Post('invitations/:invitationId/resend')
  @RequireMerchantPermission(MerchantPermission.MEMBER_MANAGE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantTeamResend',
    summary: 'Resend/rotate a pending invitation token',
  })
  async resend(@Param('invitationId') invitationId: string, @Req() req: Request) {
    return ok(
      await this.team.resendInvitation(req.auth!.userId, req.auth!.tenantId, invitationId),
      req.requestId,
    );
  }

  @Patch('invitations/:invitationId/cancel')
  @RequireMerchantPermission(MerchantPermission.MEMBER_MANAGE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantTeamCancelInvitation',
    summary: 'Cancel a pending invitation',
  })
  async cancel(@Param('invitationId') invitationId: string, @Req() req: Request) {
    return ok(
      await this.team.cancelInvitation(req.auth!.userId, req.auth!.tenantId, invitationId),
      req.requestId,
    );
  }

  @Patch('members/:userId/role')
  @RequireMerchantPermission(MerchantPermission.MEMBER_MANAGE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantTeamUpdateRole',
    summary: 'Change a non-owner member role',
  })
  async updateRole(
    @Param('userId') userId: string,
    @Body() dto: UpdateTeamMemberRoleDto,
    @Req() req: Request,
  ) {
    return ok(
      await this.team.updateMemberRole(req.auth!.userId, req.auth!.tenantId, userId, dto),
      req.requestId,
    );
  }

  @Patch('members/:userId/remove')
  @RequireMerchantPermission(MerchantPermission.MEMBER_MANAGE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'merchantTeamRemoveMember', summary: 'Remove a non-owner member' })
  async remove(@Param('userId') userId: string, @Req() req: Request) {
    await this.team.removeMember(req.auth!.userId, req.auth!.tenantId, userId);
    return ok({ removed: true }, req.requestId);
  }
}
