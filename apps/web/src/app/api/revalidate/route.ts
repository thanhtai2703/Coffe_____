import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { tag?: string; secret?: string } | null;
  // An unset REVALIDATE_SECRET must close the route, not open it: comparing an
  // absent secret against an absent env var would otherwise match.
  const secret = process.env.REVALIDATE_SECRET;
  if (!secret || !body?.tag || body.secret !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  revalidateTag(body.tag);
  return NextResponse.json({ revalidated: true, tag: body.tag });
}
