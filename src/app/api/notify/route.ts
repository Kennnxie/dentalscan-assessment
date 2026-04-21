import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { status } = body;

    if (!status) {
      return NextResponse.json({ error: "Missing status" }, { status: 400 });
    }

    if (status !== "completed") {
      return NextResponse.json({ ok: true });
    }

    // Create Scan + Notification + Thread atomically so either all succeed or none do
    const { scanId, threadId } = await prisma.$transaction(async (tx) => {
      const scan = await tx.scan.create({
        data: { status: "completed" },
      });

      await tx.notification.create({
        data: {
          userId: "clinic-demo",
          title: "New Scan Ready",
          message: `Scan ${scan.id} has been completed and is ready for review.`,
          read: false,
        },
      });

      const thread = await tx.thread.create({
        data: { patientId: "patient-demo" },
      });

      return { scanId: scan.id, threadId: thread.id };
    });

    return NextResponse.json({ ok: true, scanId, threadId });
  } catch (err) {
    console.error("Notify API error:", err);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
