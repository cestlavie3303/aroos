import React, { useState } from 'react';
import { 
  FileQuestion, 
  X, 
  Send, 
  Building2, 
  Calendar, 
  Hash, 
  User, 
  FileText,
  AlertCircle
} from 'lucide-react';
import { Branch, AppUser } from '../types';
import { BRANCHES, getCairoWorkDate, getUserAllowedBranches } from '../data/constants';

interface RequestReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmitRequest: (requestData: {
    orderNum: string;
    branch: Branch;
    workDate: string;
    customerName?: string;
    notes?: string;
    targetRecipientId?: string | 'general';
    targetRecipientName?: string;
  }) => Promise<void>;
  currentUser?: AppUser | null;
  selectedRecipientId?: string | 'general';
  selectedRecipientName?: string;
}

export const RequestReceiptModal: React.FC<RequestReceiptModalProps> = ({
  isOpen,
  onClose,
  onSubmitRequest,
  currentUser,
  selectedRecipientId = 'general',
  selectedRecipientName,
}) => {
  const allowedBranches = getUserAllowedBranches(currentUser);
  const defaultDate = getCairoWorkDate();

  const [orderNum, setOrderNum] = useState('');
  const [branch, setBranch] = useState<Branch>(allowedBranches[0] || 'عصافرة');
  const [workDate, setWorkDate] = useState(defaultDate);
  const [customerName, setCustomerName] = useState('');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const isPrivateTarget = selectedRecipientId && selectedRecipientId !== 'general' && selectedRecipientName;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderNum.trim()) {
      setErrorMsg('يرجى إدخال رقم الطلب / الأوردر');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      await onSubmitRequest({
        orderNum: orderNum.trim(),
        branch,
        workDate,
        customerName: customerName.trim() || undefined,
        notes: notes.trim() || undefined,
        targetRecipientId: selectedRecipientId,
        targetRecipientName: selectedRecipientName,
      });
      // Reset form
      setOrderNum('');
      setCustomerName('');
      setNotes('');
      onClose();
    } catch (err: any) {
      console.error('Error submitting receipt request:', err);
      setErrorMsg(err.message || 'حدث خطأ أثناء إرسال الطلب');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/80 backdrop-blur-xs animate-in fade-in"
      onClick={onClose}
    >
      <div 
        className="bg-white border border-stone-300 rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
        dir="rtl"
      >
        {/* Header */}
        <div className="bg-stone-900 text-white px-5 py-4 flex items-center justify-between border-b border-stone-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500 text-stone-950 flex items-center justify-center font-black shadow-sm shrink-0">
              <FileQuestion className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-black text-stone-100 text-base">
                طلب إشعار تحويل من الكول سنتر
              </h3>
              <p className="text-amber-300 text-xs font-bold">
                {isPrivateTarget
                  ? `وجهة الطلب: محادثة خاصة مع ${selectedRecipientName}`
                  : 'وجهة الطلب: الدردشة العامة (للكول سنتر وكافة الفروع)'}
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

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 font-['Cairo']">
          {/* Target Info Notice */}
          <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-center gap-2">
            <span className="font-black">📍 الوجهة:</span>
            <span>
              {isPrivateTarget
                ? `سيتم إرسال هذا الطلب مباشرة داخل محادثتك مع (${selectedRecipientName}).`
                : 'سيتم بث هذا الطلب في الدردشة العامة ليراه موظفو الكول سنتر فوراً.'}
            </span>
          </div>

          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs font-bold text-rose-900 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* 1. Order Number */}
          <div>
            <label className="block text-xs font-black text-stone-900 mb-1.5 flex items-center gap-1">
              <Hash className="w-3.5 h-3.5 text-red-800" />
              <span>رقم الطلب / الأوردر <span className="text-red-600">*</span>:</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              value={orderNum}
              onChange={(e) => {
                setOrderNum(e.target.value.replace(/\D/g, ''));
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="مثال: 45012..."
              className="w-full bg-stone-50 border-2 border-stone-300 rounded-xl px-3.5 py-2.5 text-sm font-black font-mono text-stone-950 focus:bg-white focus:border-red-700 focus:outline-none transition shadow-inner"
            />
          </div>

          {/* 2. Branch & Shift Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-black text-stone-900 mb-1.5 flex items-center gap-1">
                <Building2 className="w-3.5 h-3.5 text-red-800" />
                <span>الفرع:</span>
              </label>
              <select
                value={branch}
                onChange={(e) => setBranch(e.target.value as Branch)}
                className="w-full bg-stone-50 border border-stone-300 rounded-xl px-3 py-2.5 text-xs font-bold text-stone-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-700"
              >
                {BRANCHES.map((b) => (
                  <option key={b} value={b}>
                    فرع {b}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-black text-stone-900 mb-1.5 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-red-800" />
                <span>تاريخ الوردية:</span>
              </label>
              <input
                type="date"
                value={workDate}
                onChange={(e) => setWorkDate(e.target.value)}
                className="w-full bg-stone-50 border border-stone-300 rounded-xl px-3 py-2 text-xs font-mono font-bold text-stone-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-700"
              >
              </input>
            </div>
          </div>

          {/* 3. Customer Name (Optional) */}
          <div>
            <label className="block text-xs font-black text-stone-900 mb-1.5 flex items-center gap-1">
              <User className="w-3.5 h-3.5 text-stone-600" />
              <span>اسم العميل / رقم الهاتف (اختياري):</span>
            </label>
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="اسم العميل إن توفر لتسهيل البحث..."
              className="w-full bg-stone-50 border border-stone-300 rounded-xl px-3.5 py-2 text-xs font-bold text-stone-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-700"
            />
          </div>

          {/* 4. Notes */}
          <div>
            <label className="block text-xs font-black text-stone-900 mb-1.5 flex items-center gap-1">
              <FileText className="w-3.5 h-3.5 text-stone-600" />
              <span>ملاحظات للكول سنتر (المبلغ المتوقع أو وقت التحويل):</span>
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="مثال: العميل حول انستاباي 250ج ومستعجل..."
              className="w-full bg-stone-50 border border-stone-300 rounded-xl px-3.5 py-2 text-xs font-medium text-stone-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-700 resize-none"
            />
          </div>

          {/* Actions */}
          <div className="pt-2 flex items-center justify-end gap-2 border-t border-stone-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-bold text-stone-600 hover:text-stone-900 hover:bg-stone-100 transition"
            >
              إلغاء
            </button>

            <button
              type="submit"
              disabled={isSubmitting || !orderNum.trim()}
              className="flex items-center gap-2 bg-gradient-to-r from-red-800 to-rose-900 hover:from-red-700 hover:to-rose-800 active:scale-95 disabled:opacity-50 text-white text-xs font-black px-6 py-2.5 rounded-xl shadow-md shadow-red-950/30 transition"
            >
              {isSubmitting ? (
                <span>جاري الإرسال...</span>
              ) : (
                <>
                  <Send className="w-4 h-4 text-amber-300" />
                  <span>إرسال الطلب للكول سنتر</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
