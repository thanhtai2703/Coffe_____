import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { tag?: string; secret?: string } | null;
  if (!body?.tag || body.secret !== process.env.REVALIDATE_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  revalidateTag(body.tag);
  return NextResponse.json({ revalidated: true, tag: body.tag });
}
