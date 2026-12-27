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
export async function DELETE(request) {
  try {
    const { searchParams } = new URL(request.url);
    const ref = searchParams.get("reference");
    const id = searchParams.get("id");

    let targetRef = ref;
    let targetId = id;
    if (!targetRef && !targetId) {
      const body = await request.json().catch(() => ({}));
      targetRef = body.reference;
      targetId = body.id;
    }

    const before = globalStore.length;
    const filtered = globalStore.filter((item) => {
      if (targetRef && item.reference === targetRef) return false;
      if (targetId && String(item.id) === String(targetId)) return false;
      return true;
    });

    globalStore.length = 0;
    globalStore.push(...filtered);

    return NextResponse.json(
      { ok: true, deleted: before - filtered.length },
      { status: 200 }
    );
  } catch {
    return NextResponse.json({ error: "Suppression impossible" }, { status: 400 });
  }
}
