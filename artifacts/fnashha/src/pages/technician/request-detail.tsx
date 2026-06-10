import { useState } from "react";
import { Link } from "wouter";
import {
  useGetRequest, getGetRequestQueryKey,
  useListOffers, getListOffersQueryKey,
  useCreateOffer, useUpdateOffer,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/auth-context";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { REQUEST_STATUS_MAP } from "@/lib/status";
import { MapPin, Phone, Clock, MessageCircle, Tag, Pencil, Images, Volume2, X, CheckCircle } from "lucide-react";

export default function TechnicianRequestDetail({ id }: { id: string }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { currentUser } = useAuth();
  const reqId = parseInt(id);

  const [price, setPrice] = useState("");
  const [spareParts, setSpareParts] = useState("");
  const [notes, setNotes] = useState("");
  const [isEditing, setIsEditing] = useState(false);
  const [lightboxImg, setLightboxImg] = useState<string | null>(null);

  const { data: request, isLoading } = useGetRequest(reqId, {
    query: { enabled: !!reqId, refetchInterval: 20_000, queryKey: getGetRequestQueryKey(reqId) },
  });

  const { data: offers = [] } = useListOffers(
    reqId,
    { query: { enabled: !!reqId, refetchInterval: 20_000, queryKey: getListOffersQueryKey(reqId) } }
  );

  const createMutation = useCreateOffer();
  const updateMutation = useUpdateOffer();

  if (isLoading) return (
    <div className="p-6 space-y-4">
      {[1, 2].map((i) => <div key={i} className="h-28 bg-muted rounded-xl animate-pulse" />)}
    </div>
  );
  if (!request) return <div className="p-6 text-center text-muted-foreground">الطلب غير موجود</div>;

  const req = request as any;
  const statusInfo = REQUEST_STATUS_MAP[req.status] || { label: req.status, color: "bg-gray-100" };
  const myOffer = (offers as any[]).find((o: any) => o.technicianId === currentUser?.id);
  const canSubmitOffer = req.status === "pending" || req.status === "offers_received";
  const canEdit = myOffer && ["pending", "offers_received"].includes(req.status) && myOffer.status !== "selected";
  const canChat = req.selectedTechnicianId === currentUser?.id &&
    ["technician_selected", "in_progress", "price_change_requested"].includes(req.status);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: getGetRequestQueryKey(reqId) });
    queryClient.invalidateQueries({ queryKey: getListOffersQueryKey(reqId) });
  };

  const handleSubmitOffer = () => {
    if (!price) { toast({ title: "أدخل سعر الخدمة", variant: "destructive" }); return; }
    createMutation.mutate(
      { requestId: reqId, data: { price: parseFloat(price), spareParts: spareParts ? parseFloat(spareParts) : undefined, notes } as any },
      {
        onSuccess: () => { invalidateAll(); toast({ title: "تم إرسال عرضك بنجاح" }); setPrice(""); setSpareParts(""); setNotes(""); },
        onError: (err: any) => toast({ title: "خطأ", description: err?.data?.error, variant: "destructive" }),
      }
    );
  };

  const handleEditOffer = () => {
    if (!price && !spareParts && !notes) return;
    updateMutation.mutate(
      {
        requestId: reqId,
        offerId: myOffer.id,
        data: {
          ...(price ? { price: parseFloat(price) } : {}),
          ...(spareParts !== "" ? { spareParts: parseFloat(spareParts) || null } : {}),
          ...(notes !== undefined ? { notes } : {}),
        } as any
      },
      {
        onSuccess: () => { invalidateAll(); toast({ title: "تم تعديل عرضك" }); setIsEditing(false); setPrice(""); setSpareParts(""); setNotes(""); },
        onError: (err: any) => toast({ title: "خطأ", description: err?.data?.error, variant: "destructive" }),
      }
    );
  };

  const openEdit = () => {
    setPrice(String(myOffer.price || ""));
    setSpareParts(String(myOffer.spareParts || ""));
    setNotes(myOffer.notes || "");
    setIsEditing(true);
  };

  return (
    <div className="p-6 max-w-2xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold">طلب #{req.id}</h1>
          <Badge className={`mt-2 ${statusInfo.color} border-0`}>{statusInfo.label}</Badge>
        </div>
        {canChat && (
          <Link href={`/technician/chat/${reqId}`}>
            <Button size="sm" data-testid="button-chat">
              <MessageCircle className="w-4 h-4 ms-2" />
              المحادثة
            </Button>
          </Link>
        )}
      </div>

      {/* Request Details */}
      <Card>
        <CardHeader><CardTitle className="text-base">تفاصيل الطلب</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-muted-foreground" />
            <span>{req.address}</span>
          </div>
          <div className="flex items-center gap-2">
            <Phone className="w-4 h-4 text-muted-foreground" />
            <span>{req.mobile}</span>
          </div>
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-muted-foreground" />
            <span>{new Date(req.createdAt).toLocaleDateString("ar-EG")}</span>
          </div>
          <div className="pt-2 border-t">
            <p className="text-muted-foreground mb-1">وصف المشكلة:</p>
            <p>{req.description}</p>
          </div>
          {req.agreedPrice && (
            <div className="flex items-center gap-2 pt-2 border-t">
              <Tag className="w-4 h-4 text-primary" />
              <span className="font-semibold text-primary">السعر: {req.agreedPrice} جنيه</span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Images */}
      {req.images && req.images.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><Images className="w-4 h-4" />صور المشكلة ({req.images.length})</CardTitle></CardHeader>
          <CardContent>
            <div className="grid grid-cols-3 gap-2">
              {req.images.map((src: string, i: number) => (
                <button key={i} onClick={() => setLightboxImg(src)} className="aspect-square rounded-lg overflow-hidden border hover:opacity-80 transition-opacity">
                  <img src={src} alt="" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Audio */}
      {req.audioUrl && (
        <Card>
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><Volume2 className="w-4 h-4" />تسجيل صوتي</CardTitle></CardHeader>
          <CardContent>
            <audio controls src={req.audioUrl} className="w-full" />
          </CardContent>
        </Card>
      )}

      {/* My Offer */}
      {myOffer ? (
        <Card className={myOffer.status === "selected" ? "border-green-500 bg-green-50" : "border-primary/20 bg-primary/5"}>
          <CardContent className="p-5">
            <div className="flex items-start justify-between mb-3">
              <p className="font-semibold">
                {myOffer.status === "selected" ? (
                  <span className="flex items-center gap-1 text-green-700"><CheckCircle className="w-4 h-4" />تم اختيارك!</span>
                ) : "عرضك المقدّم"}
              </p>
              {canEdit && !isEditing && (
                <Button size="sm" variant="outline" onClick={openEdit} data-testid="button-edit-offer">
                  <Pencil className="w-3 h-3 ms-1" />
                  تعديل
                </Button>
              )}
            </div>

            {isEditing ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-medium text-muted-foreground">سعر الخدمة (جنيه) *</label>
                    <Input type="number" value={price} onChange={(e) => setPrice(e.target.value)} className="mt-1" placeholder="0" />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-muted-foreground">قطع الغيار (جنيه)</label>
                    <Input type="number" value={spareParts} onChange={(e) => setSpareParts(e.target.value)} className="mt-1" placeholder="0" />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground">ملاحظات</label>
                  <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1" rows={2} />
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={handleEditOffer} disabled={updateMutation.isPending} className="flex-1">
                    {updateMutation.isPending ? "جاري التعديل..." : "حفظ التعديل"}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setIsEditing(false)}>إلغاء</Button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex gap-4">
                  <div>
                    <p className="text-xs text-muted-foreground">سعر الخدمة</p>
                    <p className="text-xl font-black text-primary">{myOffer.price} جنيه</p>
                  </div>
                  {myOffer.spareParts > 0 && (
                    <div>
                      <p className="text-xs text-muted-foreground">قطع الغيار</p>
                      <p className="text-xl font-black text-orange-600">{myOffer.spareParts} جنيه</p>
                    </div>
                  )}
                  {myOffer.spareParts > 0 && (
                    <div>
                      <p className="text-xs text-muted-foreground">الإجمالي</p>
                      <p className="text-xl font-black text-foreground">{myOffer.totalPrice} جنيه</p>
                    </div>
                  )}
                </div>
                {myOffer.notes && <p className="text-sm text-muted-foreground">{myOffer.notes}</p>}
                <Badge className="text-xs">
                  {myOffer.status === "pending" ? "في الانتظار" : myOffer.status === "selected" ? "تم اختيارك ✓" : "مرفوض"}
                </Badge>
              </div>
            )}
          </CardContent>
        </Card>
      ) : canSubmitOffer ? (
        <Card>
          <CardHeader><CardTitle className="text-base">تقديم عرضك</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-sm font-medium">سعر الخدمة (جنيه) *</label>
                <Input type="number" placeholder="0" value={price} onChange={(e) => setPrice(e.target.value)} className="mt-1" data-testid="input-price" />
                <p className="text-xs text-muted-foreground mt-1">العمولة تُحسب على هذا السعر فقط</p>
              </div>
              <div>
                <label className="text-sm font-medium">قطع الغيار (جنيه)</label>
                <Input type="number" placeholder="0" value={spareParts} onChange={(e) => setSpareParts(e.target.value)} className="mt-1" data-testid="input-spare-parts" />
                <p className="text-xs text-muted-foreground mt-1">لا تُحسب منها عمولة</p>
              </div>
            </div>
            {(parseFloat(price) > 0 || parseFloat(spareParts) > 0) && (
              <div className="p-3 bg-muted rounded-lg text-sm">
                <p className="font-medium">ملخص العرض:</p>
                <div className="flex gap-4 mt-1 text-muted-foreground">
                  {parseFloat(price) > 0 && <span>خدمة: {price} جنيه</span>}
                  {parseFloat(spareParts) > 0 && <span>قطع: {spareParts} جنيه</span>}
                  <span className="font-semibold text-foreground">الإجمالي: {(parseFloat(price || "0") + parseFloat(spareParts || "0")).toFixed(0)} جنيه</span>
                </div>
              </div>
            )}
            <div>
              <label className="text-sm font-medium">ملاحظات (اختياري)</label>
              <Textarea placeholder="أضف تفاصيل عن عرضك..." value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1" rows={3} data-testid="textarea-notes" />
            </div>
            <Button className="w-full font-bold" onClick={handleSubmitOffer} disabled={createMutation.isPending} data-testid="button-submit-offer">
              {createMutation.isPending ? "جاري الإرسال..." : "إرسال العرض"}
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {/* Lightbox */}
      {lightboxImg && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={() => setLightboxImg(null)}>
          <button className="absolute top-4 left-4 text-white" onClick={() => setLightboxImg(null)}>
            <X className="w-6 h-6" />
          </button>
          <img src={lightboxImg} alt="" className="max-w-full max-h-full rounded-xl" onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </div>
  );
}
