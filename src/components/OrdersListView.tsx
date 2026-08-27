import React, { useState, useMemo } from 'react';
import { 
  Search, 
  Filter, 
  Building2, 
  Wallet, 
  Calendar, 
  LayoutGrid, 
  Table as TableIcon, 
  ExternalLink, 
  Clock, 
  FileSpreadsheet,
  AlertCircle,
  Hash,
  Sparkles,
  DollarSign,
  Receipt,
  RotateCcw,
  Layers,
  Images,
  User,
  AlertTriangle
} from 'lucide-react';
import { Branch, Order, WalletType, AppUser, GroupedOrder } from '../types';
import { BRANCHES, WALLETS, getCairoWorkDate, formatArabicDate, getUserAllowedBranches, validateReceiptDateAgainstShift } from '../data/constants';
import { SmartReceiptThumbnail } from './SmartReceiptThumbnail';

interface OrdersListViewProps {
  orders: Order[];
  onSelectOrder: (order: Order | GroupedOrder) => void;
  onOpenExport: () => void;
  isLoading: boolean;
  currentUser?: AppUser | null;
}

export const OrdersListView: React.FC<OrdersListViewProps> = ({
  orders,
  onSelectOrder,
  onOpenExport,
  isLoading,
  currentUser,
}) => {
  const todayDate = getCairoWorkDate();
  const allowedBranches = getUserAllowedBranches(currentUser);
  const isAdmin = currentUser?.role === 'admin' || currentUser?.username?.toLowerCase() === 'ahmed';

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBranch, setSelectedBranch] = useState<string>('all');
  const [selectedWallet, setSelectedWallet] = useState<string>('all');
  const [dateFilterMode, setDateFilterMode] = useState<'today' | 'custom' | 'all'>('today');
  const [customDate, setCustomDate] = useState<string>(todayDate);
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');

  const currentTargetDate = dateFilterMode === 'today' ? todayDate : (dateFilterMode === 'custom' ? customDate : null);

  // Group all individual payment orders into unified order records
  const groupedOrders: GroupedOrder[] = useMemo(() => {
    const groupsMap = new Map<string, GroupedOrder>();

    // Sort orders by creation date descending to keep newest at top
    const sorted = [...orders].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );

    sorted.forEach((order) => {
      const key = `${order.branch}_${order.order_num}_${order.work_date}`;
      const paymentShift = order.payment_shift_date || (order.is_reservation ? order.created_at?.slice(0, 10) : order.work_date);
      const isRes = Boolean(
        order.is_reservation || 
        (paymentShift && order.work_date > paymentShift) ||
        String(order.order_num || '').startsWith('حجز')
      );

      if (!groupsMap.has(key)) {
        groupsMap.set(key, {
          group_key: key,
          order_num: order.order_num,
          branch: order.branch,
          work_date: order.work_date,
          total_amount: 0,
          payments: [],
          wallets: [],
          reference_nums: [],
          notes: [],
          created_at: order.created_at,
          user_names: [],
          is_reservation: isRes,
          reservation_status: order.reservation_status,
          payment_shift_date: paymentShift,
        });
      }

      const group = groupsMap.get(key)!;
      if (isRes) {
        group.is_reservation = true;
        if (order.reservation_status) {
          group.reservation_status = order.reservation_status;
        }
        if (paymentShift) {
          group.payment_shift_date = paymentShift;
        }
      }
      group.payments.push(order);
      group.total_amount += order.amount || 0;
      if (!group.wallets.includes(order.wallet)) {
        group.wallets.push(order.wallet);
      }
      if (order.reference_num && !group.reference_nums.includes(order.reference_num)) {
        group.reference_nums.push(order.reference_num);
      }
      if (order.notes && !group.notes.includes(order.notes)) {
        group.notes.push(order.notes);
      }
      if (order.user_name && !group.user_names.includes(order.user_name)) {
        group.user_names.push(order.user_name);
      }
    });

    const result: GroupedOrder[] = [];
    groupsMap.forEach((grp) => {
      // Sort payments inside group by payment_seq ascending
      grp.payments.sort((a, b) => (a.payment_seq || 1) - (b.payment_seq || 1));
      result.push(grp);
    });

    return result;
  }, [orders]);

  // Filtered grouped orders computation
  const filteredGroups = useMemo(() => {
    return groupedOrders.filter((g) => {
      // Branch security & assignment restriction
      if (!isAdmin && !allowedBranches.includes(g.branch)) {
        return false;
      }

      // Search Query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesNum = g.order_num.toLowerCase().includes(q);
        const matchesRef = g.reference_nums.some((ref) => ref.toLowerCase().includes(q));
        const matchesNotes = g.notes.some((note) => note.toLowerCase().includes(q));
        const matchesUser = g.user_names.some((u) => u.toLowerCase().includes(q));
        const matchesSender = g.payments.some((p) => p.sender_info?.toLowerCase().includes(q));
        const matchesCust = g.payments.some((p) => p.customer_name?.toLowerCase().includes(q));
        if (!matchesNum && !matchesRef && !matchesNotes && !matchesUser && !matchesSender && !matchesCust) {
          return false;
        }
      }

      // Branch
      if (selectedBranch !== 'all' && g.branch !== selectedBranch) {
        return false;
      }

      // Wallet
      if (selectedWallet !== 'all' && !g.wallets.includes(selectedWallet as WalletType)) {
        return false;
      }

      // Date filtering: matches either delivery work_date OR registration payment_shift_date
      if (currentTargetDate) {
        const pShift = g.payment_shift_date || (g.is_reservation ? g.created_at?.slice(0, 10) : g.work_date);
        const isDeliveryMatch = g.work_date === currentTargetDate;
        const isRegistrationMatch = pShift === currentTargetDate;
        if (!isDeliveryMatch && !isRegistrationMatch) {
          return false;
        }
      }

      return true;
    });
  }, [groupedOrders, searchQuery, selectedBranch, selectedWallet, currentTargetDate, allowedBranches, isAdmin]);

  // Helper to determine the monetary value collected for a group in the current shift context
  const getGroupShiftMonetaryValue = (group: GroupedOrder): number => {
    if (!currentTargetDate) {
      return group.total_amount;
    }
    const pShift = group.payment_shift_date || (group.is_reservation ? group.created_at?.slice(0, 10) : group.work_date);
    // If it's a reservation where payment shift differs from delivery appointment date:
    if (group.is_reservation && pShift && pShift !== group.work_date) {
      // On the appointment/delivery date (work_date), this reservation does NOT count towards current shift cash collection!
      if (group.work_date === currentTargetDate && pShift !== currentTargetDate) {
        return 0;
      }
      // On the registration shift date, it counts fully
      if (pShift === currentTargetDate) {
        return group.total_amount;
      }
    }
    return group.total_amount;
  };

  // Aggregate stats of filtered (strictly respecting the shift collection rule)
  const totalFilteredAmount = useMemo(() => {
    return filteredGroups.reduce((sum, g) => sum + getGroupShiftMonetaryValue(g), 0);
  }, [filteredGroups, currentTargetDate]);

  // Count advance reservations delivered today but paid on earlier shifts
  const advanceReservationsCount = useMemo(() => {
    if (!currentTargetDate) return 0;
    return filteredGroups.filter((g) => {
      const pShift = g.payment_shift_date || (g.is_reservation ? g.created_at?.slice(0, 10) : g.work_date);
      return g.is_reservation && pShift && pShift !== currentTargetDate && g.work_date === currentTargetDate;
    }).length;
  }, [filteredGroups, currentTargetDate]);

  const totalFilteredReceiptsCount = useMemo(() => {
    return filteredGroups.reduce((sum, g) => sum + g.payments.length, 0);
  }, [filteredGroups]);

  return (
    <div className="space-y-2.5 sm:space-y-4 font-['Cairo'] w-full max-w-full overflow-x-hidden">
      
      {/* Executive Control & Filter Bar */}
      <div className="bg-white rounded-xl sm:rounded-2xl border border-stone-200/90 shadow-xs p-2.5 sm:p-4 space-y-2 sm:space-y-3">
        
        {/* Top search & view mode switcher */}
        <div className="flex items-center justify-between gap-2">
          {/* Search Input */}
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-stone-400 absolute right-3 top-2.5 sm:top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث برقم الطلب، المرجع، أو الملاحظات..."
              className="w-full bg-stone-50 border border-stone-300 rounded-lg sm:rounded-xl pr-8 sm:pr-9 pl-3 py-1.5 sm:py-2 text-xs sm:text-sm font-bold text-stone-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-700 transition"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute left-2.5 top-1.5 sm:top-2 text-[10px] sm:text-xs bg-stone-200 hover:bg-stone-300 px-1.5 py-0.5 rounded text-stone-700 font-bold"
              >
                مسح
              </button>
            )}
          </div>

          {/* View Toggles & Export */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="flex items-center bg-stone-100 p-0.5 sm:p-1 rounded-lg sm:rounded-xl border border-stone-200">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`p-1 sm:p-1.5 rounded-md sm:rounded-lg text-xs font-bold transition-all ${
                  viewMode === 'grid'
                    ? 'bg-stone-900 text-amber-300 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
                title="عرض شبكي (بطاقات الطلبات)"
              >
                <LayoutGrid className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`p-1 sm:p-1.5 rounded-md sm:rounded-lg text-xs font-bold transition-all ${
                  viewMode === 'table'
                    ? 'bg-stone-900 text-amber-300 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
                title="عرض جدول البيانات المحاسبي"
              >
                <TableIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>
            </div>

            <button
              onClick={onOpenExport}
              className="flex items-center justify-center gap-1 bg-stone-900 hover:bg-stone-800 text-white border border-stone-700 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-black shadow-xs transition"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="hidden sm:inline">تصدير المفلتر</span>
              <span className="sm:hidden">تصدير</span>
            </button>
          </div>
        </div>

        {/* Compact Filter Selectors Row */}
        <div className="grid grid-cols-3 gap-1.5 sm:gap-3 pt-1.5 sm:pt-2.5 border-t border-stone-100">
          
          {/* Branch Filter */}
          <div className="min-w-0">
            <label className="block text-[10px] sm:text-xs font-black text-stone-600 mb-0.5 sm:mb-1 truncate">
              الفرع:
            </label>
            <select
              value={selectedBranch}
              onChange={(e) => setSelectedBranch(e.target.value)}
              className="w-full bg-stone-50 border border-stone-300 rounded-lg sm:rounded-xl px-1.5 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-bold text-stone-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-700 truncate"
            >
              <option value="all">
                {allowedBranches.length === BRANCHES.length ? `كافة الفروع (${groupedOrders.length})` : `الفروع (${allowedBranches.length})`}
              </option>
              {allowedBranches.map((b) => (
                <option key={b} value={b}>
                  {b} ({groupedOrders.filter((g) => g.branch === b).length})
                </option>
              ))}
            </select>
          </div>

          {/* Wallet Filter */}
          <div className="min-w-0">
            <label className="block text-[10px] sm:text-xs font-black text-stone-600 mb-0.5 sm:mb-1 truncate">
              المحفظة:
            </label>
            <select
              value={selectedWallet}
              onChange={(e) => setSelectedWallet(e.target.value)}
              className="w-full bg-stone-50 border border-stone-300 rounded-lg sm:rounded-xl px-1.5 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-bold text-stone-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-700 truncate"
            >
              <option value="all">كافة المحافظ</option>
              {WALLETS.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>
          </div>

          {/* Date Filter */}
          <div className="min-w-0">
            <label className="block text-[10px] sm:text-xs font-black text-stone-600 mb-0.5 sm:mb-1 truncate">
              الوردية:
            </label>
            <select
              value={dateFilterMode}
              onChange={(e) => setDateFilterMode(e.target.value as any)}
              className="w-full bg-stone-50 border border-stone-300 rounded-lg sm:rounded-xl px-1.5 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-bold text-stone-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-700 truncate"
            >
              <option value="today">اليوم ({todayDate.slice(5)})</option>
              <option value="custom">تاريخ مخصص...</option>
              <option value="all">كل الورديات</option>
            </select>
          </div>

        </div>

        {dateFilterMode === 'custom' && (
          <div className="pt-1 flex items-center gap-2">
            <span className="text-[11px] font-bold text-stone-600">اختر التاريخ:</span>
            <input
              type="date"
              value={customDate}
              onChange={(e) => setCustomDate(e.target.value)}
              className="bg-stone-50 border border-stone-300 rounded-lg px-2.5 py-1 text-xs font-mono font-bold text-stone-900"
            />
          </div>
        )}

      </div>

      {/* Filter Summary Stats Strip (Compact single bar) */}
      <div className="bg-stone-900 text-stone-200 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl border border-stone-800 flex items-center justify-between gap-2 text-xs shadow-xs flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          <span className="text-stone-400 text-[11px] sm:text-xs">الطلبات:</span>
          <strong className="font-mono-num font-bold text-amber-300 bg-stone-800 px-2 py-0.5 rounded text-[11px] sm:text-xs">
            {filteredGroups.length} طلب
          </strong>
        </div>

        {totalFilteredAmount > 0 ? (
          <div className="flex items-center gap-1.5 text-emerald-400 font-bold shrink-0">
            <span className="text-stone-400 text-[10px] sm:text-xs">إجمالي تحصيل الوردية:</span>
            <span className="font-mono-num text-xs sm:text-sm font-black text-emerald-300 bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-800/60">
              {totalFilteredAmount.toLocaleString('en-US')} ج.م
            </span>
          </div>
        ) : (
          <span className="text-[10px] sm:text-xs text-stone-500">لا توجد مبالغ محصلة في هذه الوردية (0 ج.م)</span>
        )}
      </div>

      {/* Grid View of Orders (Grouped) - Ultra-compact grid */}
      {viewMode === 'grid' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-1.5 sm:gap-2">
          {filteredGroups.map((group) => {
            const hasMultiplePayments = group.payments.length > 1;
            const primaryPayment = group.payments[0];
            const hasDateMismatch = group.payments.some(
              (p) => p.receipt_date && p.work_date && p.receipt_date !== p.work_date
            );
            const pShift = group.payment_shift_date || (group.is_reservation ? group.created_at?.slice(0, 10) : group.work_date);
            const isAdvanceOnAppointmentDay = Boolean(
              group.is_reservation && pShift && pShift !== group.work_date && (currentTargetDate ? currentTargetDate === group.work_date : true)
            );
            const isReservationOnRegDay = Boolean(
              group.is_reservation && pShift && pShift !== group.work_date && currentTargetDate === pShift
            );

            return (
              <div
                key={group.group_key}
                onClick={() => onSelectOrder(group)}
                className="bg-white rounded-lg border border-stone-200/90 hover:border-red-700 hover:shadow-md transition-all cursor-pointer overflow-hidden flex flex-col justify-between group relative shadow-xs"
              >
                <div className="absolute top-0 right-0 left-0 h-1 bg-transparent group-hover:bg-red-700 transition-colors" />

                <div>
                  {/* Card Top Banner */}
                  <div className="p-1 sm:p-1.5 border-b border-stone-100 flex items-center justify-between flex-wrap gap-0.5">
                    <div className="flex items-center gap-0.5 flex-wrap">
                      <span className="text-[11px] sm:text-xs font-black text-stone-950 font-mono-num">
                        #{group.order_num}
                      </span>
                      {group.is_reservation && (
                        isAdvanceOnAppointmentDay ? (
                          <span className="bg-amber-100 text-amber-950 text-[7px] font-black px-1 py-0.2 rounded border border-amber-300">
                            حجز مسبق
                          </span>
                        ) : isReservationOnRegDay ? (
                          <span className="bg-blue-100 text-blue-950 text-[7px] font-black px-1 py-0.2 rounded border border-blue-300">
                            حجز {group.work_date}
                          </span>
                        ) : group.reservation_status === 'delivered' ? (
                          <span className="bg-emerald-100 text-emerald-950 text-[7px] font-black px-1 py-0.2 rounded border border-emerald-300">
                            تم التسليم
                          </span>
                        ) : (
                          <span className="bg-amber-100 text-amber-950 text-[7px] font-black px-1 py-0.2 rounded border border-amber-300">
                            حجز
                          </span>
                        )
                      )}
                      {hasMultiplePayments && (
                        <span className="bg-amber-100 text-amber-950 text-[7px] font-black px-1 py-0.2 rounded border border-amber-300 flex items-center gap-0.5">
                          <Layers className="w-2 h-2" />
                          <span>{group.payments.length}</span>
                        </span>
                      )}
                      {hasDateMismatch && (
                        <span className="bg-amber-50 text-amber-900 text-[7px] font-black px-1 py-0.2 rounded border border-amber-300 flex items-center gap-0.5">
                          <AlertTriangle className="w-2 h-2 text-amber-700" />
                          <span>فرق</span>
                        </span>
                      )}
                    </div>

                    <span className="text-[8px] sm:text-[9px] font-bold bg-stone-100 text-stone-800 px-1 py-0.2 rounded border border-stone-200">
                      {group.branch}
                    </span>
                  </div>

                  {/* Multi-Photo or Single Photo Preview (Smart Adaptive Focus on Amount & Sender/Recipient) */}
                  {hasMultiplePayments ? (
                    /* Multi-Payment Photo Gallery Preview */
                    <div className="relative h-20 sm:h-24 bg-stone-950 overflow-hidden flex flex-col justify-between p-0.5">
                      {/* Split Photo Container */}
                      <div className="relative w-full h-full flex gap-0.5 items-center justify-center">
                        {group.payments.slice(0, 2).map((p, idx) => (
                          <div 
                            key={p.id || idx} 
                            className="relative h-full flex-1 bg-stone-900 rounded overflow-hidden flex items-center justify-center border border-stone-800/80"
                          >
                            <SmartReceiptThumbnail
                              photoUrl={p.photo_url}
                              orderNum={group.order_num}
                              paymentSeq={p.payment_seq}
                              wallet={p.wallet}
                              amount={p.amount}
                              senderInfo={p.sender_info}
                              alt={`إيصال دفعة ${p.payment_seq}`}
                            />
                          </div>
                        ))}
                      </div>

                      {/* Bottom Floating Bar */}
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-stone-950/90 via-stone-950/50 to-transparent p-0.5 flex items-center justify-between pointer-events-none">
                        <div className="flex items-center gap-0.5 flex-wrap">
                          {group.wallets.map((w) => (
                            <span 
                              key={w} 
                              className="text-white text-[7px] font-black bg-red-900/90 px-1 py-0.2 rounded border border-red-700/50 shadow-xs"
                            >
                              {w}
                            </span>
                          ))}
                        </div>
                        <span className="text-[7px] font-bold text-amber-300 bg-stone-900/90 px-1 py-0.2 rounded border border-amber-400/40 flex items-center gap-0.5">
                          <Images className="w-2 h-2" />
                          <span>{group.payments.length}</span>
                        </span>
                      </div>
                    </div>
                  ) : (
                    /* Single Receipt Image Thumbnail - Smart Adaptive Focus */
                    <div className="relative h-20 sm:h-24 bg-stone-950 overflow-hidden flex items-center justify-center">
                      <SmartReceiptThumbnail
                        photoUrl={primaryPayment.photo_url}
                        orderNum={group.order_num}
                        wallet={primaryPayment.wallet}
                        amount={primaryPayment.amount}
                        senderInfo={primaryPayment.sender_info}
                        alt={`إيصال ${group.order_num}`}
                      />
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-stone-950/85 via-stone-950/40 to-transparent flex items-end justify-between p-1 pointer-events-none">
                        <span className="text-white text-[8px] sm:text-[9px] font-black bg-red-900/95 px-1 py-0.2 rounded border border-red-700/50 shadow-xs">
                          {primaryPayment.wallet}
                        </span>
                        {primaryPayment.sender_info && (
                          <span className="text-amber-300 text-[7px] font-bold bg-stone-900/90 px-1 py-0.2 rounded border border-stone-700/80 truncate max-w-[55%]">
                            {primaryPayment.sender_info}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Details snippet */}
                  <div className="p-1 sm:p-1.5 space-y-0.5 text-[10px]">
                    <div className="flex items-center justify-between text-stone-600">
                      <span className="flex items-center gap-0.5 font-mono text-[8px] sm:text-[9px]">
                        <Calendar className="w-2 h-2 text-stone-400" />
                        {group.work_date}
                      </span>

                      {isAdvanceOnAppointmentDay ? (
                        <div className="flex flex-col items-end">
                          <span className="font-black text-[9px] sm:text-[10px] font-mono-num text-amber-800 bg-amber-50 px-1 py-0.2 rounded border border-amber-300">
                            0 ج.م (مدفوع سابقاً)
                          </span>
                        </div>
                      ) : group.total_amount > 0 ? (
                        <div className="flex items-center gap-0.5">
                          <span className="font-black text-[10px] sm:text-[11px] font-mono-num text-emerald-700 bg-emerald-50 px-1 py-0.2 rounded border border-emerald-200">
                            {group.total_amount.toLocaleString('en-US')} ج.م
                          </span>
                        </div>
                      ) : (
                        <span className="text-[7px] text-stone-400">بدون مبلغ</span>
                      )}
                    </div>

                    {/* Multi-payment Amount Breakdown if exists */}
                    {hasMultiplePayments && (
                      <div className="bg-stone-50 p-0.5 rounded border border-stone-200/80 space-y-0.5">
                        <div className="flex items-center gap-0.5 flex-wrap">
                          {group.payments.map((p) => (
                            <span 
                              key={p.id}
                              className="text-[7px] font-bold bg-white text-stone-800 px-0.5 py-0.2 rounded border border-stone-300 font-mono-num"
                            >
                              #{p.payment_seq}: {p.amount ? `${p.amount}` : '-'}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Reference numbers list */}
                    {group.reference_nums.length > 0 && (
                      <div className="text-[8px] font-mono text-stone-600 truncate bg-stone-50 p-0.5 rounded border border-stone-200/70 flex items-center gap-0.5">
                        <span className="text-stone-400 shrink-0 text-[7px]">مرجع:</span>
                        <span className="text-stone-900 font-bold truncate">
                          {group.reference_nums.join(' • ')}
                        </span>
                      </div>
                    )}

                    {/* Notes */}
                    {group.notes.length > 0 && (
                      <p className="text-[7px] sm:text-[8px] text-stone-500 line-clamp-1 italic">
                        "{group.notes.join(' - ')}"
                      </p>
                    )}
                  </div>
                </div>

                {/* Card Footer Action */}
                <div className="px-1.5 py-0.5 bg-stone-50 border-t border-stone-100 flex items-center justify-between text-[8px] sm:text-[9px] text-red-800 font-bold group-hover:bg-red-50/50 transition">
                  <span>
                    {hasMultiplePayments 
                      ? `استعراض (${group.payments.length})` 
                      : 'معاينة ومطابقة'}
                  </span>
                  <ExternalLink className="w-2 h-2 text-red-800" />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Table View of Orders */}
      {viewMode === 'table' && (
        <div className="bg-white rounded-2xl border border-stone-200/90 shadow-sm overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-stone-900 text-stone-200 font-black border-b border-stone-800">
              <tr>
                <th className="p-3.5">رقم الطلب</th>
                <th className="p-3.5">الفرع</th>
                <th className="p-3.5">المحافظ المستخدمة</th>
                <th className="p-3.5">تاريخ الوردية</th>
                <th className="p-3.5">عدد الدفعات</th>
                <th className="p-3.5">إجمالي المبلغ المحصل</th>
                <th className="p-3.5">الأرقام المرجعية</th>
                <th className="p-3.5 text-center">صور الإيصالات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 text-stone-800 font-medium">
              {filteredGroups.map((group) => {
                const hasMultiplePayments = group.payments.length > 1;
                const hasDateMismatch = group.payments.some((p) => {
                  if (!p.receipt_date || !p.work_date) return false;
                  return !validateReceiptDateAgainstShift(p.receipt_date, p.work_date).isValid;
                });
                const pShift = group.payment_shift_date || (group.is_reservation ? group.created_at?.slice(0, 10) : group.work_date);
                const isAdvanceOnAppointmentDay = Boolean(
                  group.is_reservation && pShift && pShift !== group.work_date && (currentTargetDate ? currentTargetDate === group.work_date : true)
                );

                return (
                  <tr
                    key={group.group_key}
                    onClick={() => onSelectOrder(group)}
                    className="hover:bg-stone-50 cursor-pointer transition"
                  >
                    <td className="p-3.5 font-black font-mono-num text-stone-950">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span>#{group.order_num}</span>
                        {group.is_reservation && (
                          isAdvanceOnAppointmentDay ? (
                            <span className="bg-amber-100 text-amber-950 text-[9px] font-black px-1.5 py-0.2 rounded border border-amber-300">
                              حجز مسبق (مدفوع سابقاً)
                            </span>
                          ) : group.reservation_status === 'delivered' ? (
                            <span className="bg-emerald-100 text-emerald-950 text-[9px] font-black px-1.5 py-0.2 rounded border border-emerald-300">
                              تم التسليم
                            </span>
                          ) : (
                            <span className="bg-amber-100 text-amber-950 text-[9px] font-black px-1.5 py-0.2 rounded border border-amber-300">
                              حجز
                            </span>
                          )
                        )}
                        {hasDateMismatch && (
                          <span title="يوجد اختلاف بين تاريخ الإيصال وتاريخ الوردية" className="text-amber-600">
                            <AlertTriangle className="w-3.5 h-3.5" />
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3.5 font-bold">{group.branch}</td>
                    <td className="p-3.5">
                      <div className="flex items-center gap-1 flex-wrap">
                        {group.wallets.map((w) => (
                          <span 
                            key={w} 
                            className="bg-stone-100 text-stone-900 px-2 py-0.5 rounded-md font-bold text-[11px] border border-stone-300"
                          >
                            {w}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="p-3.5 font-mono dir-ltr text-right">
                      <div>{group.work_date}</div>
                      {group.is_reservation && pShift && pShift !== group.work_date && (
                        <div className="text-[9px] text-amber-700 font-bold font-sans">
                          تحصيل وردية: {pShift}
                        </div>
                      )}
                    </td>
                    <td className="p-3.5">
                      <span className={`px-2.5 py-0.5 rounded-full font-black text-[11px] inline-flex items-center gap-1 ${
                        hasMultiplePayments
                          ? 'bg-amber-100 text-amber-950 border border-amber-300'
                          : 'bg-stone-100 text-stone-700'
                      }`}>
                        {hasMultiplePayments && <Layers className="w-3 h-3" />}
                        <span>{group.payments.length} {hasMultiplePayments ? 'دفعات' : 'دفعة'}</span>
                      </span>
                    </td>
                    <td className="p-3.5 font-black font-mono-num">
                      {isAdvanceOnAppointmentDay ? (
                        <div className="flex flex-col items-start">
                          <span className="text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-300 text-xs">
                            0 ج.م (مدفوع سابقاً)
                          </span>
                          <span className="text-[10px] text-stone-500 font-normal mt-0.5">
                            ({group.total_amount.toLocaleString('en-US')} ج.م بوردية {pShift})
                          </span>
                        </div>
                      ) : group.total_amount > 0 ? (
                        <span className="text-emerald-700 text-sm">
                          {group.total_amount.toLocaleString('en-US')} ج.م
                        </span>
                      ) : (
                        <span className="text-stone-400">-</span>
                      )}
                    </td>
                    <td className="p-3.5 font-mono text-stone-600 max-w-[150px] truncate">
                      {group.reference_nums.length > 0 ? group.reference_nums.join(', ') : '-'}
                    </td>
                    <td className="p-3.5 text-center">
                      <div className="flex items-center justify-center gap-1">
                        {group.payments.slice(0, 3).map((p, idx) => (
                          <div 
                            key={p.id || idx} 
                            className="w-8 h-8 rounded-lg overflow-hidden border border-stone-300 shadow-xs relative"
                          >
                            <img
                              src={p.photo_url}
                              alt="إيصال"
                              className="w-full h-full object-cover"
                            />
                          </div>
                        ))}
                        {group.payments.length > 3 && (
                          <span className="text-[10px] font-bold bg-stone-200 text-stone-700 px-1 rounded">
                            +{group.payments.length - 3}
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Empty state */}
      {filteredGroups.length === 0 && !isLoading && (
        <div className="bg-white p-12 rounded-2xl border border-stone-200/90 text-center space-y-3">
          <div className="w-16 h-16 rounded-2xl bg-stone-100 text-stone-400 flex items-center justify-center mx-auto border border-stone-200">
            <AlertCircle className="w-8 h-8" />
          </div>
          <h3 className="text-base font-black text-stone-900">
            لا توجد طلبات متطابقة مع شروط البحث والفلترة
          </h3>
          <p className="text-xs text-stone-500 max-w-sm mx-auto">
            جرب تغيير معايير البحث أو اختيار تاريخ وردية مختلف، أو تسجيل طلب جديد
          </p>
          <button
            onClick={() => {
              setSearchQuery('');
              setSelectedBranch('all');
              setSelectedWallet('all');
              setDateFilterMode('all');
            }}
            className="text-xs text-red-800 hover:text-red-950 font-black underline"
          >
            إعادة تعيين كافة الفلاتر
          </button>
        </div>
      )}
    </div>
  );
};
