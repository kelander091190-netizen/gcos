import { NextResponse } from 'next/server';
import { env } from '../../env';

/** Frontend health/version display. Does not proxy business APIs. */
export function GET() {
  return NextResponse.json({ ok: true, status: 'live', version: env.version });
}
