import { NextRequest, NextResponse } from 'next/server';

export async function GET(req: NextRequest) {
  const endpoint = req.nextUrl.searchParams.get('endpoint');
  const path = req.nextUrl.searchParams.get('path') || '/v1/models';

  if (!endpoint) {
    return NextResponse.json({ error: 'Missing endpoint parameter' }, { status: 400 });
  }

  try {
    const url = `${endpoint.replace(/\/$/, '')}${path}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    const data = await res.json();
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Connection failed' }, { status: 502 });
  }
}
