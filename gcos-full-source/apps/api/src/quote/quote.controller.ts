import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { QuoteService } from './quote.service';
import { parseBearerToken } from './quote-bearer';
import { CreateQuoteDto, ConsumeQuoteDto, RevokeAccessDto } from './quote.dto';

/**
 * Quote API (S1-B).
 *
 * - A1 POST /quotes                       — create Quote + Access (session)
 * - A2 POST /quotes/:quoteId/consume      — consume Quote into order (session)
 * - A3 GET  /quotes/:quoteId/history      — read history (credential, no session)
 * - A5 POST /quotes/:quoteId/access/revoke— revoke credential (session)
 *
 * D4: POST /quotes/:quoteId/access (A4) is NOT implemented. The unique creation
 * entry is POST /quotes, where Quote and Access are created in one transaction.
 */
@ApiTags('Quotes')
@Controller('quotes')
export class QuoteController {
  constructor(private readonly quotes: QuoteService) {}

  /** A1 — unique creation entry. Tenant derived from session, never client.
   *  HTTP status: 201 Created on first create, 200 OK on same-key replay (D1). */
  @Post()
  @UseGuards(SessionGuard)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ operationId: 'quoteCreate', summary: 'Create a Quote and its Access atomically' })
  async create(
    @Body() dto: CreateQuoteDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = await this.quotes.createQuote(dto, req.auth!, req.requestId);
    if (data.credentialDelivered === false) res.status(HttpStatus.OK);
    return ok(data, req.requestId);
  }

  /** A2 — consume a Quote into an order (trusted amount from Quote snapshot). */
  @Post(':quoteId/consume')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionGuard)
  @ApiOperation({ operationId: 'quoteConsume', summary: 'Consume a Quote into an order' })
  async consume(
    @Param('quoteId') quoteId: string,
    @Body() dto: ConsumeQuoteDto,
    @Req() req: Request,
  ) {
    const data = await this.quotes.consumeQuote(quoteId, dto, req.auth!, req.requestId);
    return ok(data, req.requestId);
  }

  /** A3 — credential-gated history read (no merchant session).
   *  Credential is carried ONLY in `Authorization: Bearer <token>`; URL query
   *  credentials are deliberately NOT read (no compatibility entry). Every
   *  response is marked no-store and ETag is removed so credential-protected
   *  content is never cached by proxies or browsers (fail-closed). */
  @Get(':quoteId/history')
  @ApiBearerAuth('bearer')
  @ApiOperation({
    operationId: 'quoteHistory',
    summary: 'Read Quote history via Authorization: Bearer access credential',
  })
  async history(
    @Param('quoteId') quoteId: string,
    @Headers('authorization') authorization: string | string[] | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    // Explicitly disable all response caching — do not rely on browser defaults.
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.removeHeader('ETag');
    // Strict Bearer parse; missing/malformed/invalid credential fails closed
    // before any DB call. The raw token never enters logs, errors or response.
    const token = parseBearerToken(authorization, req.requestId);
    const data = await this.quotes.getHistory(quoteId, token, req.requestId);
    return ok(data, req.requestId);
  }

  /** A5 — revoke a credential (idempotent). A4 create is intentionally absent. */
  @Post(':quoteId/access/revoke')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionGuard)
  @ApiOperation({ operationId: 'quoteAccessRevoke', summary: 'Revoke a Quote Access credential' })
  async revoke(
    @Param('quoteId') quoteId: string,
    @Body() dto: RevokeAccessDto,
    @Req() req: Request,
  ) {
    const data = await this.quotes.revokeAccess(quoteId, dto, req.auth!, req.requestId);
    return ok(data, req.requestId);
  }
}
