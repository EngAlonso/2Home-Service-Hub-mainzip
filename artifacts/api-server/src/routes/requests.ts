import { Router } from "express";
import { db } from "@workspace/db";
import {
  serviceRequestsTable, usersTable, servicesTable,
  governoratesTable, areasTable, offersTable,
  technicianProfilesTable, technicianServicesTable, technicianAreasTable,
  notificationsTable, auditTrailTable, priceAdjustmentsTable,
  pointTransactionsTable,
} from "@workspace/db";
import { eq, and, desc, sql, inArray } from "drizzle-orm";
import { authenticate } from "../middlewares/auth";

const router = Router();

// ─── Helper: release reserved points for all pending offers on a request ──────
async function releaseAllPendingOfferReservations(requestId: number) {
  const pendingOffers = await db
    .select({
      id: offersTable.id,
      technicianId: offersTable.technicianId,
      reservedPoints: offersTable.reservedPoints,
    })
    .from(offersTable)
    .where(and(eq(offersTable.requestId, requestId), eq(offersTable.status, "pending")));

  for (const offer of pendingOffers) {
    if (offer.reservedPoints <= 0) continue;
    const [profile] = await db
      .select()
      .from(technicianProfilesTable)
      .where(eq(technicianProfilesTable.userId, offer.technicianId))
      .limit(1);
    if (!profile) continue;
    await db.update(technicianProfilesTable).set({
      reservedPoints: Math.max(0, profile.reservedPoints - offer.reservedPoints),
      updatedAt: new Date(),
    }).where(eq(technicianProfilesTable.id, profile.id));
  }

  // Mark all pending offers as rejected
  if (pendingOffers.length > 0) {
    await db.update(offersTable).set({ status: "rejected", updatedAt: new Date() })
      .where(and(eq(offersTable.requestId, requestId), eq(offersTable.status, "pending")));
  }
}

// ─── GET /api/requests ────────────────────────────────────────────────────────
router.get("/requests", authenticate, async (req, res) => {
  try {
    const { status, serviceId, governorateId, areaId, customerId, technicianId, page = "1", limit = "20" } = req.query as any;
    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const offset = (pageNum - 1) * limitNum;

    let conditions: any[] = [];
    const user = req.user!;

    if (user.role === "customer") {
      conditions.push(eq(serviceRequestsTable.customerId, user.id));
    } else if (user.role === "technician") {
      const [profile] = await db
        .select()
        .from(technicianProfilesTable)
        .where(eq(technicianProfilesTable.userId, user.id))
        .limit(1);

      if (!profile || profile.approvalStatus !== "approved") {
        return res.json({ data: [], total: 0, page: pageNum, limit: limitNum });
      }

      const techAreas = await db
        .select({ areaId: technicianAreasTable.areaId })
        .from(technicianAreasTable)
        .where(eq(technicianAreasTable.technicianId, profile.id));
      const techServices = await db
        .select({ serviceId: technicianServicesTable.serviceId })
        .from(technicianServicesTable)
        .where(eq(technicianServicesTable.technicianId, profile.id));

      const areaIds = techAreas.map((a) => a.areaId);
      const serviceIds = techServices.map((s) => s.serviceId);

      if (areaIds.length > 0) conditions.push(inArray(serviceRequestsTable.areaId, areaIds));
      if (serviceIds.length > 0) conditions.push(inArray(serviceRequestsTable.serviceId, serviceIds));
    }

    if (status) conditions.push(eq(serviceRequestsTable.status, status));
    if (serviceId) conditions.push(eq(serviceRequestsTable.serviceId, parseInt(serviceId)));
    if (governorateId) conditions.push(eq(serviceRequestsTable.governorateId, parseInt(governorateId)));
    if (areaId) conditions.push(eq(serviceRequestsTable.areaId, parseInt(areaId)));
    if (customerId && (user.role === "admin" || user.role === "super_admin")) conditions.push(eq(serviceRequestsTable.customerId, parseInt(customerId)));

    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [{ total }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(serviceRequestsTable)
      .where(where);

    const requests = await db
      .select()
      .from(serviceRequestsTable)
      .where(where)
      .orderBy(desc(serviceRequestsTable.createdAt))
      .limit(limitNum)
      .offset(offset);

    const offerCounts = await db
      .select({ requestId: offersTable.requestId, count: sql<number>`count(*)::int` })
      .from(offersTable)
      .groupBy(offersTable.requestId);

    const offerCountMap: Record<number, number> = {};
    offerCounts.forEach((o) => { offerCountMap[o.requestId] = o.count; });

    const data = requests.map((r) => ({ ...r, offersCount: offerCountMap[r.id] || 0 }));

    return res.json({ data, total, page: pageNum, limit: limitNum });
  } catch (err) {
    req.log.error({ err });
    return res.status(500).json({ error: "حدث خطأ في الخادم" });
  }
});

// ─── POST /api/requests ───────────────────────────────────────────────────────
router.post("/requests", authenticate, async (req, res) => {
  try {
    if (req.user!.role !== "customer") return res.status(403).json({ error: "العملاء فقط يمكنهم إنشاء طلبات" });

    const { serviceId, fullName, mobile, governorateId, areaId, address, description, images, audioUrl } = req.body;
    if (!serviceId || !fullName || !mobile || !governorateId || !areaId || !address || !description) {
      return res.status(400).json({ error: "جميع الحقول الأساسية مطلوبة" });
    }

    const [request] = await db
      .insert(serviceRequestsTable)
      .values({
        customerId: req.user!.id,
        serviceId: parseInt(serviceId),
        fullName, mobile,
        governorateId: parseInt(governorateId),
        areaId: parseInt(areaId),
        address, description,
        images: images || [],
        audioUrl: audioUrl || null,
        status: "pending",
      })
      .returning();

    // Notify matching approved+active technicians
    try {
      const matchingProfiles = await db
        .select({ profileId: technicianServicesTable.technicianId })
        .from(technicianServicesTable)
        .where(eq(technicianServicesTable.serviceId, parseInt(serviceId)));

      const profileIds = matchingProfiles.map((p) => p.profileId);

      if (profileIds.length > 0) {
        const areaMatches = await db
          .select({ profileId: technicianAreasTable.technicianId })
          .from(technicianAreasTable)
          .where(and(
            inArray(technicianAreasTable.technicianId, profileIds),
            eq(technicianAreasTable.areaId, parseInt(areaId)),
          ));

        const qualifiedProfileIds = areaMatches.map((a) => a.profileId);

        if (qualifiedProfileIds.length > 0) {
          const techProfiles = await db
            .select({ userId: technicianProfilesTable.userId })
            .from(technicianProfilesTable)
            .where(and(
              inArray(technicianProfilesTable.id, qualifiedProfileIds),
              eq(technicianProfilesTable.approvalStatus, "approved"),
            ));

          const techUserIds = techProfiles.map((t) => t.userId);

          if (techUserIds.length > 0) {
            const activeUsers = await db
              .select({ id: usersTable.id })
              .from(usersTable)
              .where(and(
                inArray(usersTable.id, techUserIds),
                eq(usersTable.status, "active"),
              ));

            if (activeUsers.length > 0) {
              await db.insert(notificationsTable).values(
                activeUsers.map((u) => ({
                  userId: u.id,
                  title: "طلب خدمة جديد",
                  body: `طلب جديد في منطقتك — ${description.slice(0, 80)}`,
                  type: "new_request" as const,
                  relatedId: request.id,
                }))
              );
            }
          }
        }
      }
    } catch (notifErr) {
      req.log.error({ notifErr }, "failed to send new_request notifications");
    }

    return res.status(201).json(request);
  } catch (err) {
    req.log.error({ err });
    return res.status(500).json({ error: "حدث خطأ في الخادم" });
  }
});

// ─── GET /api/requests/:id ────────────────────────────────────────────────────
router.get("/requests/:id", authenticate, async (req, res) => {
  try {
    const id = parseInt(req.params["id"] as string);
    const [request] = await db.select().from(serviceRequestsTable).where(eq(serviceRequestsTable.id, id)).limit(1);
    if (!request) return res.status(404).json({ error: "الطلب غير موجود" });

    const [service] = await db.select().from(servicesTable).where(eq(servicesTable.id, request.serviceId)).limit(1);
    const [governorate] = await db.select().from(governoratesTable).where(eq(governoratesTable.id, request.governorateId)).limit(1);
    const [area] = await db.select().from(areasTable).where(eq(areasTable.id, request.areaId)).limit(1);
    const [customer] = await db
      .select({ id: usersTable.id, fullName: usersTable.fullName, mobile: usersTable.mobile, profileImage: usersTable.profileImage })
      .from(usersTable)
      .where(eq(usersTable.id, request.customerId))
      .limit(1);
    const [offerCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(offersTable)
      .where(eq(offersTable.requestId, id));

    return res.json({ ...request, service, governorate, area, customer, offersCount: offerCount?.count || 0 });
  } catch (err) {
    req.log.error({ err });
    return res.status(500).json({ error: "حدث خطأ في الخادم" });
  }
});

// ─── PATCH /api/requests/:id ──────────────────────────────────────────────────
router.patch("/requests/:id", authenticate, async (req, res) => {
  try {
    const id = parseInt(req.params["id"] as string);
    const { status, adminNote } = req.body;

    const [request] = await db.select().from(serviceRequestsTable).where(eq(serviceRequestsTable.id, id)).limit(1);
    if (!request) return res.status(404).json({ error: "الطلب غير موجود" });

    if (req.user!.role !== "admin" && req.user!.role !== "super_admin") {
      return res.status(403).json({ error: "غير مسموح" });
    }

    const oldStatus = request.status;
    const [updated] = await db
      .update(serviceRequestsTable)
      .set({ status, adminNote, updatedAt: new Date() })
      .where(eq(serviceRequestsTable.id, id))
      .returning();

    if (oldStatus !== status) {
      await db.insert(auditTrailTable).values({
        requestId: id,
        changedBy: req.user!.id,
        fieldName: "status",
        oldValue: oldStatus,
        newValue: status,
      });
    }

    return res.json(updated);
  } catch (err) {
    req.log.error({ err });
    return res.status(500).json({ error: "حدث خطأ في الخادم" });
  }
});

// ─── POST /api/requests/:id/cancel ───────────────────────────────────────────
router.post("/requests/:id/cancel", authenticate, async (req, res) => {
  try {
    const id = parseInt(req.params["id"] as string);
    const { reason } = req.body;
    const user = req.user!;

    const [request] = await db.select().from(serviceRequestsTable).where(eq(serviceRequestsTable.id, id)).limit(1);
    if (!request) return res.status(404).json({ error: "الطلب غير موجود" });

    // Customers can only cancel before technician is selected
    if (user.role === "customer") {
      if (!["pending", "offers_received"].includes(request.status)) {
        return res.status(403).json({
          error: "لا يمكن إلغاء الطلب بعد اختيار الفني. يرجى التواصل مع الدعم الفني لإلغاء الطلب عبر الإدارة.",
        });
      }
    }

    // Release reserved points for all pending offers when request is cancelled
    await releaseAllPendingOfferReservations(id);

    // Also release selected technician's reserved points if admin cancels after selection
    if ((user.role === "admin" || user.role === "super_admin") && request.selectedTechnicianId) {
      const [selectedOffer] = await db
        .select()
        .from(offersTable)
        .where(and(eq(offersTable.requestId, id), eq(offersTable.status, "selected")))
        .limit(1);

      if (selectedOffer && selectedOffer.reservedPoints > 0) {
        const [profile] = await db
          .select()
          .from(technicianProfilesTable)
          .where(eq(technicianProfilesTable.userId, selectedOffer.technicianId))
          .limit(1);
        if (profile) {
          await db.update(technicianProfilesTable).set({
            reservedPoints: Math.max(0, profile.reservedPoints - selectedOffer.reservedPoints),
            updatedAt: new Date(),
          }).where(eq(technicianProfilesTable.id, profile.id));
        }
      }
    }

    let status: string;
    if (user.role === "customer") status = "cancelled_by_customer";
    else if (user.role === "technician") status = "cancelled_by_technician";
    else status = "cancelled_by_admin";

    await db
      .update(serviceRequestsTable)
      .set({ status: status as any, cancelReason: reason, updatedAt: new Date() })
      .where(eq(serviceRequestsTable.id, id));

    return res.json({ success: true });
  } catch (err) {
    req.log.error({ err });
    return res.status(500).json({ error: "حدث خطأ في الخادم" });
  }
});

// ─── POST /api/requests/:id/complete ─────────────────────────────────────────
router.post("/requests/:id/complete", authenticate, async (req, res) => {
  try {
    const id = parseInt(req.params["id"] as string);

    const [request] = await db.select().from(serviceRequestsTable).where(eq(serviceRequestsTable.id, id)).limit(1);
    if (!request) return res.status(404).json({ error: "الطلب غير موجود" });

    // Find selected offer and deduct reserved points permanently
    const [selectedOffer] = await db
      .select()
      .from(offersTable)
      .where(and(eq(offersTable.requestId, id), eq(offersTable.status, "selected")))
      .limit(1);

    if (selectedOffer && selectedOffer.reservedPoints > 0) {
      const [profile] = await db
        .select()
        .from(technicianProfilesTable)
        .where(eq(technicianProfilesTable.userId, selectedOffer.technicianId))
        .limit(1);

      if (profile) {
        const newBalance = Math.max(0, profile.pointsBalance - selectedOffer.reservedPoints);
        const newReserved = Math.max(0, profile.reservedPoints - selectedOffer.reservedPoints);

        await db.update(technicianProfilesTable).set({
          pointsBalance: newBalance,
          reservedPoints: newReserved,
          updatedAt: new Date(),
        }).where(eq(technicianProfilesTable.id, profile.id));

        // Record commission transaction
        await db.insert(pointTransactionsTable).values({
          technicianId: profile.id,
          amount: selectedOffer.reservedPoints,
          type: "commission",
          description: `عمولة طلب #${id}`,
          balanceAfter: newBalance,
          requestId: id,
        });
      }
    }

    await db
      .update(serviceRequestsTable)
      .set({ status: "completed", updatedAt: new Date() })
      .where(eq(serviceRequestsTable.id, id));

    return res.json({ success: true });
  } catch (err) {
    req.log.error({ err });
    return res.status(500).json({ error: "حدث خطأ في الخادم" });
  }
});

// ─── POST /api/requests/:id/price-adjustment ──────────────────────────────────
router.post("/requests/:id/price-adjustment", authenticate, async (req, res) => {
  try {
    const id = parseInt(req.params["id"] as string);
    const { newPrice, newDescription, images } = req.body;

    await db.insert(priceAdjustmentsTable).values({
      requestId: id,
      newPrice: newPrice.toString(),
      newDescription,
      images: images || [],
      status: "pending",
    });

    await db
      .update(serviceRequestsTable)
      .set({ status: "price_change_requested", updatedAt: new Date() })
      .where(eq(serviceRequestsTable.id, id));

    return res.json({ success: true });
  } catch (err) {
    req.log.error({ err });
    return res.status(500).json({ error: "حدث خطأ في الخادم" });
  }
});

// ─── POST /api/requests/:id/price-adjustment/respond ─────────────────────────
router.post("/requests/:id/price-adjustment/respond", authenticate, async (req, res) => {
  try {
    const id = parseInt(req.params["id"] as string);
    const { approved } = req.body;

    if (approved) {
      const [adj] = await db
        .select()
        .from(priceAdjustmentsTable)
        .where(and(eq(priceAdjustmentsTable.requestId, id), eq(priceAdjustmentsTable.status, "pending")))
        .orderBy(desc(priceAdjustmentsTable.createdAt))
        .limit(1);

      if (adj) {
        await db.update(serviceRequestsTable).set({
          agreedPrice: adj.newPrice,
          status: "in_progress",
          updatedAt: new Date(),
        }).where(eq(serviceRequestsTable.id, id));
        await db.update(priceAdjustmentsTable).set({ status: "approved" }).where(eq(priceAdjustmentsTable.id, adj.id));
      }
    } else {
      await db.update(serviceRequestsTable).set({ status: "in_progress", updatedAt: new Date() }).where(eq(serviceRequestsTable.id, id));
      await db.update(priceAdjustmentsTable).set({ status: "rejected" }).where(
        and(eq(priceAdjustmentsTable.requestId, id), eq(priceAdjustmentsTable.status, "pending"))
      );
    }

    return res.json({ success: true });
  } catch (err) {
    req.log.error({ err });
    return res.status(500).json({ error: "حدث خطأ في الخادم" });
  }
});

export default router;
