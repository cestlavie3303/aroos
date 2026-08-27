import React, { useState, useEffect, useRef } from 'react';
import { Header } from './components/Header';
import { NewOrderView } from './components/NewOrderView';
import { ReservationsView } from './components/ReservationsView';
import { OrdersListView } from './components/OrdersListView';
import { TeamBoardView, ActiveChatState } from './components/TeamBoardView';
import { UserManagementView } from './components/UserManagementView';
import { LoginScreen } from './components/LoginScreen';
import { ReceiptModal } from './components/ReceiptModal';
import { ExportModal } from './components/ExportModal';
import { Order, AppUser, GroupedOrder } from './types';
import { getCairoWorkDate } from './data/constants';
import { 
  subscribeToOrders, 
  deleteOrderFromFirestore, 
  saveOrderToFirestore,
  updateOrderReservationStatusInFirestore,
  subscribeToSingleUser,
  subscribeToTeamMessages
} from './firestoreService';
import { 
  playMessageNotificationSound, 
  playRequestNotificationSound 
} from './utils/audio';

export default function App() {
  const [currentUser, setCurrentUser] = useState<AppUser | null>(() => {
    try {
      const saved = localStorage.getItem('arous_damascus_auth_user');
      if (saved) {
        const user = JSON.parse(saved);
        if (user && user.displayName) {
          user.displayName = user.displayName.replace(/\s*\(.*?\)\s*/g, '').trim() || user.displayName;
        }
        return user;
      }
      return null;
    } catch {
      return null;
    }
  });

  const [sessionRevokedMessage, setSessionRevokedMessage] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'new' | 'reservations' | 'list' | 'team' | 'users'>('new');
  const [orders, setOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<Order | GroupedOrder | null>(null);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isCloudSynced, setIsCloudSynced] = useState<boolean>(true);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState<number>(0);

  const knownAppMessageIdsRef = useRef<Set<string>>(new Set());
  const isInitialAppMessagesLoadRef = useRef<boolean>(true);

  // Active chat state reported by TeamBoardView
  const activeChatStateRef = useRef<ActiveChatState>({
    isInsideChat: false,
    isGeneral: true,
  });

  const handleActiveChatChange = (chatState: ActiveChatState) => {
    activeChatStateRef.current = chatState;
  };

  // Reset unread count when switching to the team chat tab
  useEffect(() => {
    if (activeTab === 'team') {
      setUnreadMessagesCount(0);
    }
  }, [activeTab]);

  // Global background listener for incoming team messages & audio chime alert
  // Follows WhatsApp system: ONLY plays sound when the user is OUTSIDE the specific active conversation
  useEffect(() => {
    if (!currentUser) return;

    const currentUserId = currentUser.id;
    const currentUsername = currentUser.username?.toLowerCase();
    const currentDisplayName = currentUser.displayName?.replace(/\s*\(.*?\)\s*/g, '').trim().toLowerCase();
    const isAdmin = currentUser.role === 'admin' || currentUsername === 'ahmed';

    const unsubMessages = subscribeToTeamMessages((incomingMessages) => {
      if (!incomingMessages || !Array.isArray(incomingMessages)) return;

      let shouldPlayMessageSound = false;
      let shouldPlayRequestSound = false;
      let newOtherCount = 0;

      incomingMessages.forEach((m) => {
        if (m && m.id) {
          if (!knownAppMessageIdsRef.current.has(m.id)) {
            knownAppMessageIdsRef.current.add(m.id);

            if (!isInitialAppMessagesLoadRef.current) {
              const authorId = String(m.author_id || '').toLowerCase();
              const authorName = String(m.author || '').toLowerCase();
              const isFromMe = (currentUserId && authorId === currentUserId) ||
                               (currentUsername && (authorId === currentUsername || authorName === currentUsername)) ||
                               (currentDisplayName && authorName === currentDisplayName);

              if (!isFromMe) {
                const recipientId = String(m.recipient_id || '').toLowerCase();
                const recipientName = String(m.recipient_name || '').toLowerCase();

                const isRelevant = !m.recipient_id ||
                                   recipientId === 'general' ||
                                   recipientId === 'all' ||
                                   (currentUserId && recipientId === currentUserId) ||
                                   (currentDisplayName && recipientName === currentDisplayName) ||
                                   (currentUsername && recipientName === currentUsername) ||
                                   isAdmin;

                if (isRelevant) {
                  const isReceiptReq = m.type === 'receipt_request' || !!m.receipt_request;

                  // WhatsApp-like check:
                  // Is the user actively looking at THIS EXACT conversation right now?
                  const isWindowVisible = typeof document !== 'undefined' && document.visibilityState === 'visible';
                  let isInsideThisExactConversation = false;

                  if (isWindowVisible && activeTab === 'team' && activeChatStateRef.current.isInsideChat) {
                    const isMsgGeneral = !m.recipient_id || recipientId === 'general' || recipientId === 'all';
                    if (isMsgGeneral && activeChatStateRef.current.isGeneral) {
                      isInsideThisExactConversation = true;
                    } else if (!isMsgGeneral && !activeChatStateRef.current.isGeneral) {
                      const activeUserId = String(activeChatStateRef.current.activeUserId || '').toLowerCase();
                      const activeUsername = String(activeChatStateRef.current.activeUsername || '').toLowerCase();
                      const activeDisplayName = String(activeChatStateRef.current.activeDisplayName || '').toLowerCase();

                      if ((activeUserId && authorId === activeUserId) ||
                          (activeUsername && (authorId === activeUsername || authorName === activeUsername)) ||
                          (activeDisplayName && authorName === activeDisplayName)) {
                        isInsideThisExactConversation = true;
                      }
                    }
                  }

                  // If user is NOT inside this exact conversation (e.g. on another tab, minimized, in contact list, or in another chat):
                  if (!isInsideThisExactConversation) {
                    if (isReceiptReq) {
                      shouldPlayRequestSound = true;
                    } else {
                      shouldPlayMessageSound = true;
                    }
                  }

                  if (activeTab !== 'team' || !isInsideThisExactConversation) {
                    newOtherCount += 1;
                  }
                }
              }
            }
          }
        }
      });

      if (isInitialAppMessagesLoadRef.current && incomingMessages.length > 0) {
        isInitialAppMessagesLoadRef.current = false;
      }

      if (shouldPlayRequestSound) {
        playRequestNotificationSound();
      } else if (shouldPlayMessageSound) {
        playMessageNotificationSound();
      }

      if (newOtherCount > 0 && activeTab !== 'team') {
        setUnreadMessagesCount((prev) => prev + newOtherCount);
      }
    });

    return () => {
      if (typeof unsubMessages === 'function') unsubMessages();
    };
  }, [currentUser, activeTab]);

  const cairoToday = getCairoWorkDate();
  const pendingReservationsCount = orders.filter((o) => {
    const isRes = o.is_reservation || (o.work_date > (o.payment_shift_date || o.created_at?.slice(0, 10) || cairoToday));
    return isRes && o.reservation_status !== 'delivered';
  }).length;

  const handleLogout = (revocationReason?: string) => {
    localStorage.removeItem('arous_damascus_auth_user');
    setCurrentUser(null);
    setActiveTab('new');
    if (revocationReason) {
      setSessionRevokedMessage(revocationReason);
    }
  };

  // Real-time active session validation (instant force-logout on deactivation or deletion from another phone)
  useEffect(() => {
    if (!currentUser) return;
    if (currentUser.username?.toLowerCase() === 'ahmed') return;

    const currentUserId = currentUser.id;
    const currentUsername = currentUser.username;

    // 1. Real-time Firestore user doc listener
    const unsubDoc = subscribeToSingleUser(currentUserId, (userDoc) => {
      if (!userDoc) {
        handleLogout('تم حذف هذا الحساب نهائياً من قِبل الإدارة. تم تسجيل الخروج تلقائياً.');
      } else if (userDoc.status === 'inactive') {
        handleLogout('تم إيقاف هذا الحساب من قِبل الإدارة. تم تسجيل الخروج تلقائياً.');
      } else if (userDoc.status === 'active') {
        // Sync any updated branch permissions or display name without logging out
        const branchesChanged = JSON.stringify(userDoc.allowed_branches) !== JSON.stringify(currentUser.allowed_branches);
        const nameChanged = userDoc.displayName !== currentUser.displayName;
        const branchChanged = userDoc.branch !== currentUser.branch;
        if (branchesChanged || nameChanged || branchChanged) {
          const updatedUser: AppUser = {
            ...currentUser,
            displayName: userDoc.displayName || currentUser.displayName,
            allowed_branches: userDoc.allowed_branches || currentUser.allowed_branches,
            branch: userDoc.branch || currentUser.branch,
          };
          setCurrentUser(updatedUser);
          try {
            localStorage.setItem('arous_damascus_auth_user', JSON.stringify(updatedUser));
          } catch {}
        }
      }
    });

    // 2. Redundant heartbeat polling against server endpoint /api/auth/validate-session every 3 seconds
    const pollInterval = setInterval(async () => {
      try {
        const res = await fetch('/api/auth/validate-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: currentUserId, username: currentUsername }),
        });
        if (res.ok) {
          const data = await res.json();
          if (!data.valid) {
            handleLogout(data.message || 'تم إيقاف أو حذف هذا الحساب من قِبل الإدارة.');
          } else if (data.user) {
            const userDoc = data.user;
            const branchesChanged = JSON.stringify(userDoc.allowed_branches) !== JSON.stringify(currentUser.allowed_branches);
            const nameChanged = userDoc.displayName !== currentUser.displayName;
            if (branchesChanged || nameChanged) {
              const updatedUser: AppUser = {
                ...currentUser,
                ...userDoc,
              };
              setCurrentUser(updatedUser);
              try {
                localStorage.setItem('arous_damascus_auth_user', JSON.stringify(updatedUser));
              } catch {}
            }
          }
        }
      } catch {
        // Network blip, ignore
      }
    }, 3000);

    return () => {
      if (typeof unsubDoc === 'function') unsubDoc();
      clearInterval(pollInterval);
    };
  }, [currentUser?.id, currentUser?.username]);

  // Initialize and connect to Firestore real-time listener + local cache fallback
  useEffect(() => {
    if (!currentUser) return;

    try {
      const cached = localStorage.getItem('alex_receipt_orders_cache');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setOrders(parsed);
          setIsLoading(false);
        }
      }
    } catch {
      // ignore
    }

    // Subscribe to Firestore for real-time automatic synchronization
    const unsubscribe = subscribeToOrders(
      (firestoreOrders) => {
        if (firestoreOrders && firestoreOrders.length > 0) {
          setOrders(firestoreOrders);
          setIsCloudSynced(true);
          setIsLoading(false);
          try {
            localStorage.setItem('alex_receipt_orders_cache', JSON.stringify(firestoreOrders));
          } catch {}
        } else {
          // If Firestore is empty initially, load from server or seed
          fetchOrdersWithRetry(0);
        }
      },
      (err) => {
        console.warn('Firestore subscription notice, utilizing server API fallback:', err);
        setIsCloudSynced(false);
        fetchOrdersWithRetry(0);
      }
    );

    return () => {
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    };
  }, [currentUser]);

  const fetchOrdersWithRetry = async (retryCount = 0) => {
    setIsLoading(true);
    setFetchError(null);
    try {
      const res = await fetch('/api/orders');
      if (res.ok) {
        const data = await res.json();
        const ordList = data.orders || [];
        setOrders((prev) => {
          // Merge safely if firestore had items
          if (prev.length > 0 && ordList.length === 0) return prev;
          return ordList;
        });
        try {
          localStorage.setItem('alex_receipt_orders_cache', JSON.stringify(ordList));
        } catch {
          // ignore storage quota
        }
      } else {
        throw new Error(`خطأ في الخادم (${res.status})`);
      }
    } catch (err: any) {
      if (retryCount < 3) {
        setTimeout(() => {
          fetchOrdersWithRetry(retryCount + 1);
        }, 800 * (retryCount + 1));
      } else {
        setFetchError('تعذر جلب بيانات الإيصالات من الخادم حالياً. يرجى التحقق من الاتصال.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const fetchOrders = () => fetchOrdersWithRetry(0);

  const handleOrderCreated = async (newOrder: Order) => {
    setOrders((prev) => {
      const exists = prev.some((o) => o.id === newOrder.id);
      const updated = exists ? prev : [newOrder, ...prev];
      try {
        localStorage.setItem('alex_receipt_orders_cache', JSON.stringify(updated));
      } catch {}
      return updated;
    });

    // Also push to Firestore directly to ensure instant multi-device cloud persistence
    try {
      await saveOrderToFirestore(newOrder);
      setIsCloudSynced(true);
    } catch (err) {
      console.warn('Firestore cloud sync fallback:', err);
    }
  };

  const handleDeleteOrder = async (id: string) => {
    try {
      await fetch(`/api/orders/${id}`, { method: 'DELETE' });
      await deleteOrderFromFirestore(id).catch(() => {});
      setOrders((prev) => {
        const updated = prev.filter((o) => o.id !== id);
        try {
          localStorage.setItem('alex_receipt_orders_cache', JSON.stringify(updated));
        } catch {}
        return updated;
      });
      setSelectedOrder(null);
    } catch (err) {
      console.error('Delete order error:', err);
    }
  };

  const handleDeliverReservation = async (orderId: string, finalOrderNum?: string) => {
    try {
      const deliveredBy = currentUser?.displayName || currentUser?.username || 'موظف';
      const cleanNum = finalOrderNum?.trim();
      
      // Update locally immediately for instant feedback
      setOrders((prev) => {
        const updated = prev.map((o) => {
          if (o.id === orderId) {
            return {
              ...o,
              order_num: cleanNum ? cleanNum : o.order_num,
              reservation_status: 'delivered' as const,
              delivered_at: new Date().toISOString(),
              delivered_by: deliveredBy,
            };
          }
          return o;
        });
        try {
          localStorage.setItem('alex_receipt_orders_cache', JSON.stringify(updated));
        } catch {}
        return updated;
      });

      // Update backend server
      await fetch(`/api/orders/${orderId}/deliver`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          user_name: deliveredBy,
          order_num: cleanNum || undefined,
        }),
      }).catch((err) => console.warn('Server deliver reservation fallback:', err));

      // Update Firebase Firestore
      await updateOrderReservationStatusInFirestore(orderId, 'delivered', deliveredBy, cleanNum || undefined).catch((err) =>
        console.warn('Firestore deliver reservation fallback:', err)
      );
    } catch (err) {
      console.error('Deliver error:', err);
    }
  };

  // If not authenticated, render the branded Login Screen
  if (!currentUser) {
    return (
      <LoginScreen 
        onLoginSuccess={(user) => {
          setSessionRevokedMessage(null);
          setCurrentUser(user);
        }}
        revocationNotice={sessionRevokedMessage}
      />
    );
  }

  const isAdmin = currentUser.role === 'admin' || currentUser.username?.toLowerCase() === 'ahmed';

  return (
    <div className="min-h-screen bg-[#f5f4f0] flex flex-col font-['Cairo',sans-serif] text-stone-900 selection:bg-red-900 selection:text-amber-200">
      {/* Top App Bar with Navigation & User Status */}
      <Header
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onOpenExport={() => setIsExportModalOpen(true)}
        ordersCount={orders.length}
        reservationsCount={pendingReservationsCount}
        unreadMessagesCount={unreadMessagesCount}
        currentUser={currentUser}
        onLogout={handleLogout}
      />

      {/* Network / Connection Recovery Banner */}
      {fetchError && (
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-4">
          <div className="bg-amber-50 border border-amber-300 text-amber-950 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs sm:text-sm font-bold shadow-sm">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-600 animate-ping" />
              <span>{fetchError}</span>
            </div>
            <button
              onClick={() => fetchOrders()}
              className="bg-amber-700 hover:bg-amber-800 text-white font-black px-4 py-1.5 rounded-xl transition shadow-xs"
            >
              إعادة المحاولة
            </button>
          </div>
        </div>
      )}

      {/* Main View Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {activeTab === 'new' && (
          <NewOrderView
            onOrderCreated={handleOrderCreated}
            onNavigateToList={() => setActiveTab('list')}
            currentUser={currentUser}
          />
        )}

        {activeTab === 'reservations' && (
          <ReservationsView
            orders={orders}
            onSelectOrder={setSelectedOrder}
            onDeliverReservation={handleDeliverReservation}
            currentUser={currentUser}
          />
        )}

        {activeTab === 'list' && (
          <OrdersListView
            orders={orders}
            onSelectOrder={setSelectedOrder}
            onOpenExport={() => setIsExportModalOpen(true)}
            isLoading={isLoading}
            currentUser={currentUser}
          />
        )}

        {activeTab === 'team' && (
          <TeamBoardView 
            onSelectOrder={setSelectedOrder}
            onOrderCreated={handleOrderCreated}
            currentUser={currentUser}
            allOrders={orders}
            onActiveChatChange={handleActiveChatChange}
          />
        )}

        {activeTab === 'users' && isAdmin && (
          <UserManagementView currentUser={currentUser} />
        )}
      </main>

      {/* Receipt Full Detail Modal */}
      <ReceiptModal
        order={selectedOrder}
        allOrders={orders}
        onClose={() => setSelectedOrder(null)}
        onDeleteOrder={handleDeleteOrder}
      />

      {/* Export to Excel Modal */}
      <ExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        orders={orders}
        currentUser={currentUser}
      />

      {/* Corporate Executive Footer */}
      <footer className="py-4 border-t border-stone-200/90 bg-stone-900 text-stone-400 text-center text-xs">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-red-600"></span>
            <span className="font-bold text-stone-300"></span>
            <span className="text-stone-500"></span>
            <span className="text-stone-400"></span>
          </div>
          <span className="text-stone-500 text-[11px]">
           
          </span>
        </div>
      </footer>
    </div>
  );
}
