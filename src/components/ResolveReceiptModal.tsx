import React, { useState } from 'react';
import { 
  CheckCircle2, 
  X, 
  Sparkles, 
  DollarSign, 
  Hash, 
  Building2, 
  Calendar, 
  Send, 
  AlertTriangle,
  Receipt,
  User,
  Ban
} from 'lucide-react';
import { Branch, WalletType, Order, ReceiptRequestInfo, AppUser, ReceiptAnalysisResult } from '../types';
import { WALLETS, getCairoWorkDate, validateReceiptDateAgainstShift } from '../data/constants';
import { ImageScanner } from './ImageScanner';

interface ResolveReceiptModalProps {
  isOpen: boolean;
  request: ReceiptRequestInfo | null;
  onClose: () => void;
  onResolveSuccess: (resolvedOrder: Order, request: ReceiptRequestInfo) => Promise<void>;
  currentUser?: AppUser | null;
}

export const ResolveReceiptModal: React.FC<ResolveReceiptModalProps> = ({
  isOpen,
  request,
  onClose,
  onResolveSuccess,
  currentUser,
}) => {
  if (!isOpen || !request) return null;

  const defaultDate = getCairoWorkDate();
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [wallet, setWallet] = useState<WalletType | ''>('');
  const [amount, setAmount] = useState<string>('');
  const [referenceNum, setReferenceNum] = useState<string>('');
  const [receiptDate, setReceiptDate] = useState<string | null>(null);
  const [receiptTime, setReceiptTime] = useState<string | null>(null);
  const [notes, setNotes] = useState<string>(request.notes ? `طلب كول سنتر: ${request.notes}` : '');
  const [workDate, setWorkDate] = useState<string>(request.work_date || defaultDate);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDuplicate, setIsDuplicate] = useState<boolean>(false);

  const handlePhotoSelected = (dataUrl: string) => {
    setPhotoDataUrl(dataUrl);
    setErrorMsg(null);
    setIsDuplicate(false);
  };

  const handleAnalysisComplete = (result: ReceiptAnalysisResult) => {
    if (result.detected_wallet) {
      setWallet(result.detected_wallet);
    }
    if (result.amount !== undefined && result.amount > 0) {
      setAmount(result.amount.toString());
    }
    if (result.reference_num) {
      setReferenceNum(result.reference_num);
    }
    if (result.receipt_date) {
      setReceiptDate(result.receipt_date);
    }
    if (result.receipt_time) {
      setReceiptTime(result.receipt_time);
    }

    if (result.is_duplicate) {
      setIsDuplicate(true);
      setErrorMsg(result.duplicate_reason || 'تم اكتشاف تطابق مع إيصال مسجل مسبقاً!');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!photoDataUrl) {
      setErrorMsg('يرجى التقاط أو رفع صورة إشعار التحويل');
      return;
    }
    if (!wallet) {
      setErrorMsg('يرجى تحديد محفظة أو وسيلة التحويل');
      return;
    }

    const dateVal = validateReceiptDateAgainstShift(receiptDate, workDate);
    if (dateVal.isStrictReject) {
      setErrorMsg(dateVal.message);
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);

    const resolverName = currentUser?.displayName || currentUser?.username || 'الكول سنتر';

    const newOrderPayload: any = {
      order_num: request.order_num,
      branch: request.branch,
      wallet: wallet as WalletType,
      work_date: workDate,
      photo_url: photoDataUrl,
      receipt_date: receiptDate || undefined,
      receipt_time: receiptTime || undefined,
      amount: amount ? parseFloat(amount) : undefined,
      reference_num: referenceNum || undefined,
      customer_name: request.customer_name || undefined,
      notes: notes.trim() || undefined,
      user_name: `${resolverName} (توفير كول سنتر)`,
    };

    try {
      // 1. Post to Express server
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newOrderPayload),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'فشل حفظ الإيصال في السجلات');
      }

      const savedData = await res.json();
      const finalOrder: Order = savedData.order || {
        ...newOrderPayload,
        id: `ord_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        created_at: new Date().toISOString(),
        payment_seq: 1,
      };

      // 2. Call onResolveSuccess to persist to Firestore, update request status and emit chat resolution
      await onResolveSuccess(finalOrder, {
        ...request,
        status: 'resolved',
        resolved_by: resolverName,
        resolved_at: new Date().toISOString(),
        resolved_order_id: finalOrder.id,
        resolved_wallet: wallet as WalletType,
        resolved_amount: amount ? parseFloat(amount) : undefined,
        resolved_ref_num: referenceNum || undefined,
        resolved_photo_url: photoDataUrl,
      });

      onClose();
    } catch (err: any) {
      console.error('Resolve receipt error:', err);
      setErrorMsg(err.message || 'حدث خطأ أثناء اعتماد وتسجيل الإشعار');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-stone-950/85 backdrop-blur-xs animate-in fade-in overflow-y-auto"
      onClick={onClose}
    >
      <div 
        className="bg-white border border-stone-300 rounded-2xl shadow-2xl max-w-xl w-full my-auto overflow-hidden animate-in zoom-in-95 duration-150 max-h-[95vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
        dir="rtl"
      >
        {/* Header */}
        <div className="bg-stone-900 text-white px-5 py-3.5 flex items-center justify-between border-b border-stone-800 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500 text-stone-950 flex items-center justify-center font-black shadow-sm shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-black text-stone-100 text-base flex items-center gap-2">
                <span>توفير واعتماد إشعار الطلب</span>
                <span className="bg-amber-400 text-stone-950 font-black px-2 py-0.5 rounded-md text-xs font-mono">
                  #{request.order_num}
                </span>
              </h3>
              <p className="text-stone-400 text-xs font-medium">
                فرع {request.branch} • مقدم الطلب: {request.requested_by}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-stone-400 hover:text-white hover:bg-stone-800 rounded-lg transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4 font-['Cairo'] overflow-y-auto flex-1">
          
          {/* Target Order Summary Bar */}
          <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 text-xs space-y-1.5 text-amber-950">
            <div className="flex items-center justify-between font-bold">
              <span>الطلب المراد إرفاق إشعاره: <strong className="font-mono text-sm text-stone-950 font-black">#{request.order_num}</strong></span>
              <span className="bg-amber-200/80 text-amber-900 px-2 py-0.5 rounded font-black text-[10px]">
                فرع {request.branch}
              </span>
            </div>
            {request.customer_name && (
              <p className="text-stone-700"><strong>اسم العميل:</strong> {request.customer_name}</p>
            )}
            {request.notes && (
              <p className="text-stone-700"><strong>ملاحظات الطلب:</strong> {request.notes}</p>
            )}
          </div>

          {/* Scanner & Photo Upload */}
          <div className="space-y-2">
            <label className="flex items-center gap-1.5 text-xs font-black text-stone-900">
              <Sparkles className="w-4 h-4 text-red-800" />
              <span>صورة إشعار التحويل من الكول سنتر:</span>
            </label>

            <ImageScanner
              photoDataUrl={photoDataUrl}
              onPhotoSelected={handlePhotoSelected}
              onAnalysisComplete={handleAnalysisComplete}
              selectedWallet={wallet}
              onSelectWallet={setWallet}
              workDate={workDate}
              onUpdateWorkDate={setWorkDate}
            />
          </div>

          {/* Extracted Details */}
          {photoDataUrl && (
            <div className="space-y-3 pt-1 border-t border-stone-100 animate-in fade-in">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Wallet Selection */}
                <div>
                  <label className="block text-xs font-black text-stone-900 mb-1">
                    محفظة التحويل:
                  </label>
                  <select
                    value={wallet}
                    onChange={(e) => setWallet(e.target.value as WalletType)}
                    className="w-full bg-stone-50 border border-stone-300 rounded-xl px-3 py-2 text-xs font-bold text-stone-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-700"
                  >
                    <option value="">-- اختر المحفظة --</option>
                    {WALLETS.map((w) => (
                      <option key={w} value={w}>
                        {w}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Amount */}
                <div>
                  <label className="block text-xs font-black text-stone-900 mb-1">
                    المبلغ:
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      step="any"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="0.00"
                      className="w-full bg-stone-50 border border-stone-300 rounded-xl px-3 py-2 text-xs font-black font-mono text-stone-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-700"
                    />
                    <DollarSign className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-2.5" />
                  </div>
                </div>
              </div>

              {/* Reference & Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-black text-stone-900 mb-1">
                    رقم المرجع / العملية:
                  </label>
                  <input
                    type="text"
                    value={referenceNum}
                    onChange={(e) => setReferenceNum(e.target.value)}
                    placeholder="رقم مرجع الإشعار..."
                    className="w-full bg-stone-50 border border-stone-300 rounded-xl px-3 py-2 text-xs font-mono text-stone-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-700"
                  />
                </div>

                <div>
                  <label className="block text-xs font-black text-stone-900 mb-1">
                    ملاحظات إضافية:
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="ملاحظات..."
                    className="w-full bg-stone-50 border border-stone-300 rounded-xl px-3 py-2 text-xs text-stone-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-700"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Error Message */}
          {errorMsg && (
            <div className="p-3 bg-rose-50 border-2 border-rose-400 rounded-xl text-xs font-bold text-rose-950 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Actions */}
          <div className="pt-3 flex items-center justify-end gap-2 border-t border-stone-100 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl text-xs font-bold text-stone-600 hover:text-stone-900 hover:bg-stone-100 transition"
            >
              إلغاء
            </button>

            <button
              type="submit"
              disabled={isSaving || !photoDataUrl || !wallet || isDuplicate}
              className={`flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-black text-white shadow-md transition ${
                !photoDataUrl || !wallet || isDuplicate
                  ? 'bg-stone-400 cursor-not-allowed opacity-60'
                  : 'bg-gradient-to-r from-emerald-700 to-teal-800 hover:from-emerald-600 hover:to-teal-700 active:scale-95 shadow-emerald-950/30'
              }`}
            >
              {isSaving ? (
                <>
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>جاري الاعتماد والتسجيل بالسجلات...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 text-amber-300" />
                  <span>اعتماد وتسجيل الإشعار في السجلات الرسمية</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
