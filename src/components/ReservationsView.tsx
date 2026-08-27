import React, { useState, useMemo } from 'react';
import { 
  CalendarClock, 
  Search, 
  Building2, 
  Wallet, 
  CheckCircle2, 
  Clock, 
  AlertCircle, 
  DollarSign, 
  Hash, 
  User, 
  Eye, 
  FileText,
  Calendar,
  Layers,
  ChevronDown,
  X,
  AlertTriangle
} from 'lucide-react';
import { Branch, Order, WalletType, AppUser, GroupedOrder } from '../types';
import { BRANCHES, getCairoWorkDate, formatArabicDate, getUserAllowedBranches } from '../data/constants';
import { SmartReceiptThumbnail } from './SmartReceiptThumbnail';

interface ReservationsViewProps {
  orders: Order[];
  onSelectOrder: (order: Order | GroupedOrder) => void;
  onDeliverReservation: (orderId: string, finalOrderNum?: string) => Promise<void>;
  currentUser?: AppUser | null;
}

export const ReservationsView: React.FC<ReservationsViewProps> = ({
  orders,
  onSelectOrder,
  onDeliverReservation,
  currentUser,
}) => {
  const todayDate = getCairoWorkDate();
  const allowedBranches = getUserAllowedBranches(currentUser);
  const isAdmin = currentUser?.role === 'admin' || currentUser?.username?.toLowerCase() === 'ahmed';

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBranch, setSelectedBranch] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<'today' | 'all'>('today');
  const [deliveringId, setDeliveringId] = useState<string | null>(null);

  // Delivery Modal state
  const [orderToDeliver, setOrderToDeliver] = useState<Order | null>(null);
  const [deliverOrderNum, setDeliverOrderNum] = useState<string>('');
  const [deliverError, setDeliverError] = useState<string | null>(null);

  // Filter only active reservations that have not been marked delivered yet
  const activeReservations = useMemo(() => {
    return orders.filter((o) => {
      // Must be a reservation and not yet delivered
      const isRes = o.is_reservation === true ||
                    o.reservation_status === 'pending' ||
                    (o.payment_shift_date && o.work_date > o.payment_shift_date) ||
                    String(o.order_num || '').startsWith('حجز');
      const isDelivered = o.reservation_status === 'delivered';
      return isRes && !isDelivered;
    });
  }, [orders]);

  // Group multiple payments for the same reservation order if needed
  const filteredReservations = useMemo(() => {
    return activeReservations.filter((o) => {
      // Branch permission
      if (!isAdmin && !allowedBranches.includes(o.branch)) {
        return false;
      }

      // Branch filter
      if (selectedBranch !== 'all' && o.branch !== selectedBranch) {
        return false;
      }

      // Date filter
      if (dateFilter === 'today' && o.work_date !== todayDate) {
        return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesNum = String(o.order_num).toLowerCase().includes(q);
        const matchesRef = o.reference_num?.toLowerCase().includes(q);
        const matchesNotes = o.notes?.toLowerCase().includes(q);
        const matchesSender = o.sender_info?.toLowerCase().includes(q);
        const matchesUser = o.user_name?.toLowerCase().includes(q);
        const matchesCust = o.customer_name?.toLowerCase().includes(q);
        if (!matchesNum && !matchesRef && !matchesNotes && !matchesSender && !matchesUser && !matchesCust) {
          return false;
        }
      }

      return true;
    }).sort((a, b) => {
      // Sort by execution date ascending (soonest first)
      if (a.work_date !== b.work_date) {
        return a.work_date.localeCompare(b.work_date);
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [activeReservations, selectedBranch, dateFilter, searchQuery, allowedBranches, isAdmin, todayDate]);

  const openDeliverModal = (order: Order) => {
    setOrderToDeliver(order);
    const existingNum = String(order.order_num || '').trim();
    if (existingNum && !existingNum.startsWith('حجز')) {
      setDeliverOrderNum(existingNum);
    } else {
      setDeliverOrderNum('');
    }
    setDeliverError(null);
  };

  const handleConfirmDeliver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderToDeliver) return;

    try {
      setDeliveringId(orderToDeliver.id);
      await onDeliverReservation(orderToDeliver.id, deliverOrderNum.trim() || undefined);
      setOrderToDeliver(null);
      setDeliverOrderNum('');
    } catch (err: any) {
      console.error('Failed to mark reservation delivered:', err);
      setDeliverError(err.message || 'حدث خطأ أثناء تأكيد تسليم الحجز.');
    } finally {
      setDeliveringId(null);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5 font-['Cairo'] w-full max-w-full overflow-x-hidden">
      
      {/* Header & Filter Controls */}
      <div className="bg-white rounded-2xl border border-stone-200/90 shadow-sm p-3.5 sm:p-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 left-0 h-1 bg-gradient-to-r from-amber-600 via-red-800 to-rose-900" />
        
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pt-0.5">
          <div className="flex items-center gap-2 sm:gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-stone-900 text-amber-400 flex items-center justify-center font-bold text-sm shadow-inner shrink-0">
              <CalendarClock className="w-4 h-4" />
            </span>
            <h2 className="text-base sm:text-lg font-black text-stone-900 tracking-tight">
              أوردرات الحجوزات
            </h2>
            <span className="bg-amber-400 text-stone-950 font-black text-xs px-2.5 py-0.5 rounded-full font-mono">
              {filteredReservations.length}
            </span>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end flex-wrap">
            {/* Date Filter Tabs */}
            <div className="flex items-center bg-stone-100 p-1 rounded-xl border border-stone-200 text-xs font-bold shrink-0">
              <button
                type="button"
                onClick={() => setDateFilter('today')}
                className={`px-3 py-1.5 rounded-lg transition-all ${
                  dateFilter === 'today'
                    ? 'bg-stone-900 text-amber-300 shadow-sm font-extrabold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                حجوزات اليوم: {activeReservations.filter((r) => r.work_date === todayDate).length}
              </button>
              <button
                type="button"
                onClick={() => setDateFilter('all')}
                className={`px-3 py-1.5 rounded-lg transition-all ${
                  dateFilter === 'all'
                    ? 'bg-stone-900 text-amber-300 shadow-sm font-extrabold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                الكل: {activeReservations.length}
              </button>
            </div>

            {/* Quick Branch Filter */}
            <select
              value={selectedBranch}
              onChange={(e) => setSelectedBranch(e.target.value)}
              className="bg-stone-50 border border-stone-300 rounded-xl px-3 py-1.5 text-xs font-bold text-stone-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-700"
            >
              <option value="all">كافة الفروع</option>
              {allowedBranches.map((b) => (
                <option key={b} value={b}>فرع {b}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Reservations Grid */}
      {filteredReservations.length === 0 ? (
        <div className="bg-white rounded-2xl border border-stone-200/90 p-12 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center mx-auto">
            <CalendarClock className="w-6 h-6" />
          </div>
          <h3 className="text-base font-black text-stone-800">لا توجد حجوزات معلقة</h3>
          <p className="text-xs text-stone-500 max-w-md mx-auto">
            كافة الحجوزات تم تسليمها أو لم يتم تسجيل أي أوردرات بتواريخ قادمة بعد
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 gap-2 sm:gap-2.5">
          {filteredReservations.map((order) => {
            const isToday = order.work_date === todayDate;
            const isDelivering = deliveringId === order.id;
            const paymentShift = order.payment_shift_date || order.created_at?.slice(0, 10);
            const isPlaceholderNum = !order.order_num || order.order_num.startsWith('حجز');

            return (
              <div
                key={order.id}
                className={`bg-white rounded-2xl border transition-all duration-200 overflow-hidden flex flex-col justify-between shadow-sm hover:shadow-md ${
                  isToday 
                    ? 'border-amber-400/90 ring-1 ring-amber-300/40 bg-amber-50/10' 
                    : 'border-stone-200/90 hover:border-stone-300'
                }`}
              >
                <div>
                  {/* Top Status Header */}
                  <div className={`px-4 py-2.5 flex items-center justify-between border-b ${
                    isToday ? 'bg-amber-500/15 border-amber-200 text-amber-950' : 'bg-stone-50 border-stone-100 text-stone-800'
                  }`}>
                    <div className="flex items-center gap-1.5 font-bold text-xs">
                      <Building2 className="w-3.5 h-3.5 text-stone-500" />
                      <span>فرع {order.branch}</span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {isToday ? (
                        <span className="bg-amber-600 text-white font-black text-[10px] px-2 py-0.5 rounded-md shadow-xs animate-pulse">
                          مطلوب اليوم
                        </span>
                      ) : (
                        <span className="bg-stone-200 text-stone-800 font-black text-[10px] px-2 py-0.5 rounded-md font-mono">
                          {order.work_date}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Body Content */}
                  <div className="p-4 space-y-3">
                    
                    {/* Order Number & Delivery Date */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[10px] text-stone-400 block font-bold">رقم الحجز / الأوردر:</span>
                        <div className="flex items-center gap-1 mt-0.5">
                          <Hash className="w-4 h-4 text-red-800 shrink-0" />
                          {isPlaceholderNum ? (
                            <span className="text-xs font-black text-amber-900 bg-amber-100 px-2 py-0.5 rounded-md border border-amber-300">
                              حجز (بدون رقم أوردر)
                            </span>
                          ) : (
                            <span className="text-xl font-black font-mono-num text-stone-950">
                              {order.order_num}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="text-left">
                        <span className="text-[10px] text-stone-400 block font-bold">تاريخ التسليم:</span>
                        <div className="flex items-center gap-1 mt-0.5 text-xs font-black text-stone-900 font-mono">
                          <Calendar className="w-3.5 h-3.5 text-red-800 shrink-0" />
                          <span>{order.work_date}</span>
                        </div>
                      </div>
                    </div>

                    {/* Customer Name if provided */}
                    {order.customer_name && (
                      <div className="flex items-center gap-1.5 bg-amber-50/90 border border-amber-200/90 px-2.5 py-1.5 rounded-xl text-xs">
                        <User className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                        <span className="text-stone-500 font-bold text-[11px]">اسم العميل:</span>
                        <span className="font-extrabold text-stone-900 truncate">{order.customer_name}</span>
                      </div>
                    )}

                    {/* Financial Summary & Payment Shift */}
                    <div className="bg-stone-50 rounded-xl p-2.5 border border-stone-200/80 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-stone-500 text-[11px] font-bold">المبلغ المدفوع:</span>
                        <span className="font-black font-mono-num text-stone-950 text-sm">
                          {order.amount ? `${order.amount} ج.م` : 'غير محدد'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between border-t border-stone-200/60 pt-1">
                        <span className="text-stone-500 text-[11px] font-bold">محفظة التحويل:</span>
                        <span className="font-bold text-stone-900 text-[11px] truncate max-w-[150px]">
                          {order.wallet}
                        </span>
                      </div>

                      {paymentShift && (
                        <div className="flex items-center justify-between border-t border-stone-200/60 pt-1 text-[10px] text-stone-500">
                          <span>تاريخ تحصيل الدفعة:</span>
                          <span className="font-mono font-bold text-stone-700">{paymentShift}</span>
                        </div>
                      )}
                    </div>

                    {/* Receipt Image Thumbnail & Click Action */}
                    <div 
                      onClick={() => onSelectOrder(order)}
                      className="relative rounded-xl overflow-hidden border border-stone-200 cursor-pointer group bg-stone-950 h-36 sm:h-40 flex items-center justify-center"
                    >
                      <SmartReceiptThumbnail
                        photoUrl={order.photo_url}
                        orderNum={order.order_num}
                        wallet={order.wallet}
                        amount={order.amount}
                        senderInfo={order.sender_info}
                        alt={`إيصال طلب ${order.order_num}`}
                      />
                      <div className="absolute inset-0 bg-stone-950/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5 text-white text-xs font-bold backdrop-blur-[1px] pointer-events-none">
                        <Eye className="w-4 h-4 text-amber-400" />
                        <span>معاينة الإيصال</span>
                      </div>
                    </div>

                    {/* Notes if any */}
                    {order.notes && (
                      <div className="bg-amber-50/70 border border-amber-200/80 rounded-xl p-2 text-xs text-amber-950 flex items-start gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                        <p className="leading-snug text-[11px] font-medium line-clamp-2">
                          {order.notes}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Bottom Delivery Action Button */}
                <div className="p-3 bg-stone-50 border-t border-stone-100">
                  <button
                    type="button"
                    disabled={isDelivering}
                    onClick={() => openDeliverModal(order)}
                    className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-500 hover:to-teal-600 text-white font-black py-2.5 px-4 rounded-xl text-xs sm:text-sm shadow-sm transition active:scale-[0.98] disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-200" />
                    <span>تسليم الحجز وتسجيل رقم الأوردر</span>
                  </button>
                </div>

              </div>
            );
          })}
        </div>
      )}

      {/* Deliver Reservation Confirmation Modal */}
      {orderToDeliver && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-stone-950/80 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full border border-stone-200 shadow-2xl overflow-hidden animate-in zoom-in-95">
            
            {/* Modal Header */}
            <div className="bg-gradient-to-r from-emerald-800 via-teal-900 to-stone-950 text-white p-4 sm:p-5 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center font-bold">
                  <CheckCircle2 className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="font-black text-base sm:text-lg">تأكيد تسليم الحجز</h3>
                  <p className="text-xs text-emerald-200 font-medium">تسجيل رقم أوردر الكاشير واعتماد العملية كمنفذة</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOrderToDeliver(null)}
                className="text-stone-300 hover:text-white p-1 rounded-lg hover:bg-white/10 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleConfirmDeliver} className="p-4 sm:p-6 space-y-4">
              
              {/* Order Info Card */}
              <div className="bg-stone-50 rounded-xl p-3 border border-stone-200 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-stone-500 font-bold">الفرع:</span>
                  <span className="font-black text-stone-900">فرع {orderToDeliver.branch}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-stone-500 font-bold">تاريخ التنفيذ:</span>
                  <span className="font-mono font-bold text-stone-900">{orderToDeliver.work_date}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-stone-500 font-bold">المبلغ المدفوع بالإيصال:</span>
                  <span className="font-black font-mono-num text-emerald-700">
                    {orderToDeliver.amount ? `${orderToDeliver.amount} ج.م` : 'غير محدد'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-stone-500 font-bold">محفظة الدفع:</span>
                  <span className="font-bold text-stone-900">{orderToDeliver.wallet}</span>
                </div>
              </div>

              {/* Order Number Input */}
              <div className="space-y-1.5">
                <label className="block text-xs sm:text-sm font-black text-stone-900">
                  رقم الأوردر النهائي من الكاشير / POS:
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={deliverOrderNum}
                  onChange={(e) => setDeliverOrderNum(e.target.value.replace(/\D/g, ''))}
                  placeholder="اكتب رقم الأوردر الصادر من الكاشير..."
                  autoFocus
                  className="w-full text-base sm:text-lg font-black font-mono-num bg-stone-50 border border-stone-300 rounded-xl px-3.5 py-2.5 text-stone-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600 transition shadow-inner"
                />
                <p className="text-[11px] text-stone-500 font-medium">
                  💡 سيتم تثبيت هذا الرقم على الطلب وربطه بالإيصال كطلب تم تنفيذه وتسليمه بنجاح.
                </p>
              </div>

              {/* Error Message if any */}
              {deliverError && (
                <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs font-bold text-rose-900 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
                  <span>{deliverError}</span>
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setOrderToDeliver(null)}
                  className="px-4 py-2.5 rounded-xl border border-stone-300 text-stone-700 hover:bg-stone-100 text-xs sm:text-sm font-bold transition"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={deliveringId === orderToDeliver.id}
                  className="flex items-center justify-center gap-2 bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-500 hover:to-teal-600 text-white font-black px-5 py-2.5 rounded-xl text-xs sm:text-sm shadow-md transition disabled:opacity-50"
                >
                  {deliveringId === orderToDeliver.id ? (
                    <>
                      <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                      <span>جاري الاعتماد...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>تأكيد التسليم وحفظ رقم الأوردر</span>
                    </>
                  )}
                </button>
              </div>

            </form>

          </div>
        </div>
      )}

    </div>
  );
};
