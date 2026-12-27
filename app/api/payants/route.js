import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const globalStore = globalThis.__aegcmPayants ?? [];
globalThis.__aegcmPayants = globalStore;

export async function GET() {
  return NextResponse.json(
    { payants: globalStore, source: "memory-fallback" },
    { status: 200 }
  );
}

export async function POST(request) {
  try {
    const body = await request.json();
    const record = {
      id: Date.now(),
      date: new Date().toISOString(),
      reference: `AEGCM-${String(Date.now()).slice(-6)}`,
      ...body,
    };
    globalStore.unshift(record);
    return NextResponse.json({ ok: true, payant: record }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  }
}
