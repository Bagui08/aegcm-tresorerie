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
      status: "pending",
      ...body,
    };
    globalStore.unshift(record);
    return NextResponse.json({ ok: true, payant: record }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  }
}

export async function PATCH(request) {
  try {
    const body = await request.json();
    const { id, reference, transactionId, status } = body || {};

    if (!["pending", "validated", "rejected"].includes(status)) {
      return NextResponse.json({ error: "Statut invalide" }, { status: 400 });
    }

    const idx = globalStore.findIndex((item) => {
      if (id !== undefined && id !== "" && String(item.id) === String(id)) return true;
      if (reference && item.reference === reference) return true;
      if (transactionId && (item.transactionId || item.txId || item.idTransaction) === transactionId) {
        return true;
      }
      return false;
    });

    if (idx === -1) {
      return NextResponse.json({ error: "Cotisation introuvable" }, { status: 404 });
    }

    const nowIso = new Date().toISOString();
    globalStore[idx] = {
      ...globalStore[idx],
      status,
      validatedAt: status === "validated" ? nowIso : globalStore[idx].validatedAt,
      rejectedAt: status === "rejected" ? nowIso : globalStore[idx].rejectedAt,
    };

    return NextResponse.json({ ok: true, payant: globalStore[idx] }, { status: 200 });
  } catch {
    return NextResponse.json({ error: "Mise à jour impossible" }, { status: 400 });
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
