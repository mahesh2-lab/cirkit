import { NextResponse } from "next/server";
import { listDevicesFromDb } from "../../../lib/db";
import { getCurrentSession } from "../../../utils/auth";
import { catalogDevices } from "../../../lib/catalog";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    if (!(await getCurrentSession())) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }
    const devices = catalogDevices(await listDevicesFromDb());
    return NextResponse.json({ version: 1, devices }, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("Failed to query devices", err);
    return NextResponse.json(
      { error: "Unable to load devices. Please try again." },
      { status: 503 }
    );
  }
}
