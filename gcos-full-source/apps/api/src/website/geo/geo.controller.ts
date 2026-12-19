import { Body, Controller, Get, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import { Request } from 'express';
import { apiError } from '../../common/api-error';
import { BadRequestException } from '@nestjs/common';
import { GeoLocalizationService } from './geo-localization.service';
import { GeoFxQueryDto, GeoMoneyDto, GeoQueryDto, GeoRegionQueryDto, GeoTimeDto } from './geo.dto';

function guard(err: unknown, requestId: string): never {
  if (err instanceof BadRequestException) throw err;
  throw new BadRequestException(JSON.stringify(apiError('VALIDATION_ERROR', 'GEO 请求非法', requestId)));
}

/** Public display model; no real FX rate or compliance conclusion is exposed. */
@ApiTags('Geo Localization')
@Controller('website/localization')
export class GeoController {
  constructor(private readonly geo: GeoLocalizationService) {}

  @Get('options')
  @ApiOperation({ operationId: 'geoOptions', summary: 'Supported locales/currencies/timezones' })
  options(@Query() _query: GeoQueryDto, @Req() req: Request) {
    return ok(
      {
        locales: this.geo.locales(),
        currencies: this.geo.currencies(),
        timezones: this.geo.timezones(),
      },
      req.requestId,
    );
  }

  @Get('region')
  @ApiOperation({ operationId: 'geoRegion', summary: 'Internal-only region rule (NOT_ASSESSED)' })
  region(@Query() query: GeoRegionQueryDto, @Req() req: Request) {
    try {
      return ok(this.geo.region(query.country), req.requestId);
    } catch (err) {
      guard(err, req.requestId);
    }
  }

  @Post('money')
  @ApiOperation({ operationId: 'geoMoney', summary: 'Localized money display; no conversion' })
  money(@Body() dto: GeoMoneyDto, @Req() req: Request) {
    try {
      return ok(
        this.geo.formatMoney({
          amountMinor: dto.amount_minor,
          currency: dto.currency,
          locale: dto.locale,
        }),
        req.requestId,
      );
    } catch (err) {
      guard(err, req.requestId);
    }
  }

  @Get('fx')
  @ApiOperation({ operationId: 'geoFx', summary: 'Internal FX model: rate is always null' })
  fx(@Query() query: GeoFxQueryDto, @Req() req: Request) {
    try {
      return ok(this.geo.fx(query.from, query.to), req.requestId);
    } catch (err) {
      guard(err, req.requestId);
    }
  }

  @Post('time')
  @ApiOperation({ operationId: 'geoTime', summary: 'Localized time display' })
  time(@Body() dto: GeoTimeDto, @Req() req: Request) {
    try {
      return ok(this.geo.formatTime(dto), req.requestId);
    } catch (err) {
      guard(err, req.requestId);
    }
  }

  @Get('expansion-plan')
  @ApiOperation({ operationId: 'geoExpansionPlan', summary: 'Internal plan only; no decision claimed' })
  expansionPlan(@Req() req: Request) {
    return ok(this.geo.expansionPlan(), req.requestId);
  }
}
