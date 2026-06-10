import { useState } from "react";
import { Link, useLocation } from "wouter";
import {
  useGetRequest, getGetRequestQueryKey,
  useListOffers, getListOffersQueryKey,
  useSelectOffer,
  useCancelRequest,
  useCompleteRequest,
  useCreateRating,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/auth-context";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { REQUEST_STATUS_MAP, OFFER_STATUS_MAP } from "@/lib/status";
import { Star, MessageCircle, CheckCircle, XCircle, MapPin, Phone, Clock, Images, Volume2, X } from "lucide-react";

export default function CustomerRequestDetail({ id }: { id: string }) {
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const queryClient = useQueryClient();
  const { currentUser } = useAuth();
  const reqId = parseInt(id);

  const { data: request, isLoading } = useGetRequest(reqId, {
    query: { enabled: !!reqId, refetchInterval: 20_000, queryKey: getGetRequestQueryKey(reqId) },
  });

  const { data: offers = [] } = useListOffers(
    reqId,
    { query: { enabled: !!reqId, refetchInterval: 20_000, queryKey: getListOffersQueryKey(reqId) } }
  );

  const selectMutation    = useSelectOffer();
  const cancelMutation    = useCancelRequest();
  const completeMutation  = useCompleteRequest();
  const ratingMutation    = useCreateRating();

  const [ratingStars, setRatingStars] = useState(5);
  const [ratingReview, setRatingReview] = useState("");
  const [showRating, setShowRating] = useState(false);
  const [lightboxImg, setLightboxImg] = useState<string | null>(null);

  if (isLoading) return (
    <div className="p-6 max-w-3xl mx-auto space-y-4">
      {[1, 2].map((i) => <div key={i} className="h-32 bg-muted rounded-xl animate-pulse" />)}
    </div>
  );

  if (!request) return <div className="p-6 text-center text-muted-foreground">الطلب غير موجود</div>;

  const req = request as any;
  const statusInfo = REQUEST_STATUS_MAP[req.status] || { label: req.status, color: "bg-gray-100 text-gray-600" };
  const canCancel = ["pending", "offers_received"].includes(req.status);
  const canChat = ["technician_selected", "in_progress", "price_change_requested", "waiting_approval"].includes(req.status);
  const canComplete = req.status === "in_progress";

  const handleSelectOffer = (offerId: number) => {
    selectMutation.mutate(
      { requestId: reqId, offerId, data: {} as any },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetRequestQueryKey(reqId) });
          queryClient.invalidateQueries({ queryKey: getListOffersQueryKey(reqId) });
          toast({ title: "تم اختيار الفني", description: "يمكنك الآن التواصل مع الفني" });
        },
        onError: (err: any) => toast({ title: "خطأ", description: err?.data?.error, variant: "destructive" }),
      }
    );
  };

  const handleCancel = () => {
    cancelMutation.mutate(
      { id: reqId, data: { reason: "إلغاء من قبل العميل" } as any },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetRequestQueryKey(reqId) });
          toast({ title: "تم إلغاء الطلب" });
        },
        onError: (err: any) => toast({ title: "خطأ", description: err?.data?.error, variant: "destructive" }),
      }
    );
  };

  const handleComplete = () => {
    completeMutation.mutate(
      { id: reqId, data: {} as any },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetRequestQueryKey(reqId) });
          toast({ title: "تم تأكيد الإكمال" });
          setShowRating(true);
        },
        onError: (err: any) => toast({ title: "خطأ", description: err?.data?.error, variant: "destructive" }),
      }
    );
  };

  const handleSubmitRating = () => {
    ratingMutation.mutate(
      { data: { requestId: reqId, technicianId: req.selectedTechnicianId, stars: ratingStars, review: ratingReview } as any },
      {
        onSuccess: () => { toast({ title: "شكراً على تقييمك" }); setShowRating(false); },
        onError: () => setShowRating(false),
      }
    );
  };

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-2">
        <div>
          <h1 className="text-2xl font-bold">تفاصيل الطلب #{req.id}</h1>
          <Badge className={`mt-2 ${statusInfo.color} border-0`}>{statusInfo.label}</Badge>
        </div>
        <div className="flex gap-2 flex-wrap">
          {canChat && (
            <Link href={`/customer/chat/${reqId}`}>
              <Button size="sm" data-testid="button-chat">
                <MessageCircle className="w-4 h-4 ms-2" />
                المحادثة
              </Button>
            </Link>
          )}
          {canComplete && (
            <Button size="sm" variant="outline" onClick={handleComplete} disabled={completeMutation.isPending} data-testid="button-complete">
              <CheckCircle className="w-4 h-4 ms-2" />
              تأكيد الإنجاز
            </Button>
          )}
          {canCancel && (
            <Button size="sm" variant="destructive" onClick={handleCancel} disabled={cancelMutation.isPending} data-testid="button-cancel">
              <XCircle className="w-4 h-4 ms-2" />
              إلغاء
            </Button>
          )}
          {!canCancel && !["completed", "cancelled_by_customer", "cancelled_by_technician", "cancelled_by_admin"].includes(req.status) && (
            <p className="text-xs text-muted-foreground self-center">للإلغاء تواصل مع الدعم</p>
          )}
        </div>
      </div>

      {/* Details */}
      <Card>
        <CardHeader><CardTitle className="text-base">بيانات الطلب</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex items-start gap-2">
            <MapPin className="w-4 h-4 text-muted-foreground mt-0.5 flex-shrink-0" />
            <span>{req.address}</span>
          </div>
          <div className="flex items-center gap-2">
            <Phone className="w-4 h-4 text-muted-foreground flex-shrink-0" />
            <span>{req.mobile}</span>
          </div>
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-muted-foreground flex-shrink-0" />
            <span>{new Date(req.createdAt).toLocaleDateString("ar-EG", { year: "numeric", month: "long", day: "numeric" })}</span>
          </div>
          <div className="pt-2 border-t">
            <p className="text-muted-foreground mb-1">الوصف:</p>
            <p className="text-foreground">{req.description}</p>
          </div>
          {req.agreedPrice && (
            <div className="pt-2 border-t">
              <p className="font-semibold text-primary text-lg">السعر المتفق عليه: {req.agreedPrice} جنيه</p>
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

      {/* Offers */}
      {((offers as any[]).length > 0 || req.status !== "pending") && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">العروض المقدمة ({(offers as any[]).length})</CardTitle>
          </CardHeader>
          <CardContent>
            {(offers as any[]).length === 0 ? (
              <p className="text-muted-foreground text-sm text-center py-4">لا توجد عروض بعد</p>
            ) : (
              <div className="space-y-4">
                {(offers as any[]).map((offer: any) => {
                  const offerStatus = OFFER_STATUS_MAP[offer.status] || { label: offer.status, color: "bg-gray-100" };
                  const tech = offer.technician;
                  const laborPrice = parseFloat(offer.price) || 0;
                  const sparePartsPrice = parseFloat(offer.spareParts) || 0;
                  const totalPrice = parseFloat(offer.totalPrice) || laborPrice + sparePartsPrice;
                  const isSelected = offer.status === "selected";

                  return (
                    <div
                      key={offer.id}
                      className={`border rounded-xl p-4 ${isSelected ? "border-green-500 bg-green-50" : ""}`}
                      data-testid={`card-offer-${offer.id}`}
                    >
                      {/* Technician Info */}
                      <div className="flex items-start gap-3 mb-3">
                        <div className="flex-shrink-0">
                          {tech?.profileImage ? (
                            <img src={tech.profileImage} alt="" className="w-12 h-12 rounded-full object-cover border-2 border-primary/20" />
                          ) : (
                            <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center border-2 border-primary/20">
                              <span className="text-base font-bold text-primary">{tech?.fullName?.[0] || "?"}</span>
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-semibold text-sm">{tech?.fullName}</p>
                            {isSelected && <Badge className="bg-green-600 text-white text-xs border-0">✓ تم الاختيار</Badge>}
                          </div>
                          {tech?.averageRating > 0 && (
                            <div className="flex items-center gap-1 text-xs text-muted-foreground mt-0.5">
                              <Star className="w-3 h-3 fill-yellow-500 text-yellow-500" />
                              <span>{tech.averageRating.toFixed(1)}</span>
                              <span>({tech.reviewCount} تقييم)</span>
                            </div>
                          )}
                        </div>
                        <Badge className={`text-xs ${offerStatus.color} border-0 flex-shrink-0`}>{offerStatus.label}</Badge>
                      </div>

                      {/* Price Breakdown */}
                      <div className="bg-muted/50 rounded-lg p-3 mb-3">
                        <div className="grid grid-cols-3 gap-2 text-center">
                          <div>
                            <p className="text-xs text-muted-foreground">الخدمة</p>
                            <p className="font-bold text-primary">{laborPrice} <span className="text-xs font-normal">ج</span></p>
                          </div>
                          {sparePartsPrice > 0 && (
                            <div>
                              <p className="text-xs text-muted-foreground">قطع الغيار</p>
                              <p className="font-bold text-orange-600">{sparePartsPrice} <span className="text-xs font-normal">ج</span></p>
                            </div>
                          )}
                          <div className={sparePartsPrice > 0 ? "" : "col-span-2"}>
                            <p className="text-xs text-muted-foreground">الإجمالي</p>
                            <p className="text-lg font-black text-foreground">{sparePartsPrice > 0 ? totalPrice : laborPrice} <span className="text-xs font-normal">جنيه</span></p>
                          </div>
                        </div>
                      </div>

                      {offer.notes && <p className="text-sm text-muted-foreground mb-3">{offer.notes}</p>}

                      {offer.status === "pending" && req.status === "offers_received" && (
                        <Button
                          className="w-full font-semibold"
                          size="sm"
                          onClick={() => handleSelectOffer(offer.id)}
                          disabled={selectMutation.isPending}
                          data-testid={`button-select-offer-${offer.id}`}
                        >
                          اختيار هذا الفني
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Rating */}
      {showRating && (
        <Card className="border-primary">
          <CardHeader><CardTitle className="text-base">قيّم الفني</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-1 justify-center">
              {[1, 2, 3, 4, 5].map((s) => (
                <Star key={s} className={`w-8 h-8 cursor-pointer ${s <= ratingStars ? "fill-primary text-primary" : "text-muted-foreground"}`} onClick={() => setRatingStars(s)} />
              ))}
            </div>
            <Textarea placeholder="أضف تعليقك على الفني..." value={ratingReview} onChange={(e) => setRatingReview(e.target.value)} />
            <div className="flex gap-2">
              <Button onClick={handleSubmitRating} disabled={ratingMutation.isPending} className="flex-1">إرسال التقييم</Button>
              <Button variant="outline" onClick={() => setShowRating(false)}>تخطي</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Lightbox */}
      {lightboxImg && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={() => setLightboxImg(null)}>
          <button className="absolute top-4 left-4 text-white"><X className="w-6 h-6" /></button>
          <img src={lightboxImg} alt="" className="max-w-full max-h-full rounded-xl" onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </div>
  );
}
