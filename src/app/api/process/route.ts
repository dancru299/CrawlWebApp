import { NextResponse } from "next/server";

import { processUrl } from "@/lib/process-url";
import { type ProcessRequest } from "@/lib/types";
import { clamp } from "@/lib/utils";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as ProcessRequest;

    const result = await processUrl({
      url: body.url,
      mode: body.mode ?? "auto",
      recordCount: clamp(body.recordCount ?? 12, 3, 50),
    });

    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected error.";

    return NextResponse.json(
      {
        error: message,
      },
      { status: 400 },
    );
  }
}
