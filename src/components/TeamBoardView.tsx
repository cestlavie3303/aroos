import React, { useState, useEffect, useRef } from 'react';
import { 
  MessageSquare, 
  Search, 
  Send, 
  Clock, 
  User, 
  Lock, 
  FileQuestion, 
  Receipt, 
  CheckCircle2, 
  ChevronRight, 
  ArrowRight, 
  Plus, 
  Trash2,
  Users,
  ShieldCheck,
  Building2,
  MoreVertical,
  X,
  AlertTriangle,
  MessageSquarePlus,
  UserPlus
} from 'lucide-react';
import { Branch, Order, TeamMessage, ReceiptRequestInfo, AppUser } from '../types';
import { 
  subscribeToTeamMessages, 
  saveTeamMessageToFirestore, 
  updateTeamMessageInFirestore,
  deleteTeamMessageFromFirestore,
  subscribeToUsers,
  saveOrderToFirestore
} from '../firestoreService';
import { 
  playMessageNotificationSound, 
  playRequestNotificationSound, 
  playMessageSentSound 
} from '../utils/audio';
import { RequestReceiptModal } from './RequestReceiptModal';
import { ResolveReceiptModal } from './ResolveReceiptModal';

export interface ActiveChatState {
  isInsideChat: boolean;
  activeUserId?: string;
  activeUsername?: string;
  activeDisplayName?: string;
  isGeneral: boolean;
}

interface TeamBoardViewProps {
  onSelectOrder: (order: Order) => void;
  onOrderCreated?: (order: Order) => void;
  currentUser?: AppUser | null;
  allOrders?: Order[];
  onActiveChatChange?: (chatState: ActiveChatState) => void;
}

// Special General Chat pseudo-user
const GENERAL_CHAT_USER: AppUser = {
  id: 'general_chat',
  username: 'general',
  displayName: 'المحادثة العامة (الفريق)',
  role: 'worker',
  branch: 'كافة الفروع',
  status: 'active',
};

export const TeamBoardView: React.FC<TeamBoardViewProps> = ({ 
  onSelectOrder, 
  onOrderCreated, 
  currentUser,
  allOrders = [],
  onActiveChatChange
}) => {
  // Selected Colleague or General Chat (defaults to General Chat)
  const [activePrivateUser, setActivePrivateUser] = useState<AppUser>(GENERAL_CHAT_USER);

  // Users list from Firestore / API
  const [usersList, setUsersList] = useState<AppUser[]>([]);

  // Messages State
  const [messages, setMessages] = useState<TeamMessage[]>([]);
  const [msgText, setMsgText] = useState('');
  const [isPostingMsg, setIsPostingMsg] = useState(false);

  // Modals
  const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);
  const [resolvingRequest, setResolvingRequest] = useState<ReceiptRequestInfo | null>(null);
  const [isResolveModalOpen, setIsResolveModalOpen] = useState(false);

  // New Chat Modal State
  const [isNewChatModalOpen, setIsNewChatModalOpen] = useState(false);
  const [newChatSearchTerm, setNewChatSearchTerm] = useState('');
  const [newChatBranchFilter, setNewChatBranchFilter] = useState('all');

  // WhatsApp-like Deletion Modal / Action sheet
  const [messageToDelete, setMessageToDelete] = useState<TeamMessage | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Mobile View Navigation State: 'inbox' (conversation list) vs 'chat' (active chat screen)
  const [mobileActiveView, setMobileActiveView] = useState<'inbox' | 'chat'>('inbox');

  // Private Contacts Filter & Search
  const [selectedBranchFilter, setSelectedBranchFilter] = useState<string>('all');
  const [userSearchTerm, setUserSearchTerm] = useState<string>('');

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const prevUserIdRef = useRef<string | null>(null);
  const knownMessageIdsRef = useRef<Set<string>>(new Set());

  // Notify parent (App.tsx) of active conversation state for WhatsApp-style smart sound suppression
  useEffect(() => {
    if (onActiveChatChange) {
      const isGeneral = !activePrivateUser || activePrivateUser.id === 'general_chat' || activePrivateUser.username === 'general';
      const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 1024;
      const isInside = isDesktop || mobileActiveView === 'chat';

      onActiveChatChange({
        isInsideChat: isInside,
        activeUserId: activePrivateUser?.id,
        activeUsername: activePrivateUser?.username,
        activeDisplayName: activePrivateUser?.displayName,
        isGeneral,
      });
    }
  }, [activePrivateUser, mobileActiveView, onActiveChatChange]);

  // Scroll listener to know if user is reading previous messages or at the bottom
  const handleChatScroll = () => {
    if (!chatContainerRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = chatContainerRef.current;
    isNearBottomRef.current = scrollHeight - scrollTop - clientHeight < 100;
  };

  // Robust Message Merger
  const mergeAndSetMessages = (newIncoming: TeamMessage[]) => {
    if (!newIncoming || !Array.isArray(newIncoming)) return;

    const currentKnown = knownMessageIdsRef.current;
    newIncoming.forEach((m) => {
      if (m && m.id) {
        currentKnown.add(m.id);
      }
    });

    setMessages((prev) => {
      const map = new Map<string, TeamMessage>();
      // Preserve existing
      prev.forEach((m) => {
        if (m && m.id) map.set(m.id, m);
      });

      // Merge new
      newIncoming.forEach((m) => {
        if (m && m.id) {
          map.set(m.id, m);
        }
      });

      const combined = Array.from(map.values());
      combined.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
      return combined;
    });
  };

  // 1. Subscribe to Real-time Messages & Users with background polling fallback
  useEffect(() => {
    const unsubMessages = subscribeToTeamMessages(
      (firestoreMessages) => {
        if (firestoreMessages && Array.isArray(firestoreMessages) && firestoreMessages.length > 0) {
          mergeAndSetMessages(firestoreMessages);
        } else {
          fetchMessagesFromServer();
        }
      },
      () => {
        fetchMessagesFromServer();
      }
    );

    const unsubUsers = subscribeToUsers((uList) => {
      if (uList && uList.length > 0) {
        setUsersList((prev) => {
          const map = new Map<string, AppUser>();
          prev.forEach((u) => { if (u && u.id) map.set(u.id, u); });
          uList.forEach((u) => { if (u && u.id) map.set(u.id, u); });
          return Array.from(map.values());
        });
      } else {
        fetchUsersFromServer();
      }
    });

    // Initial fetch from Server
    fetchMessagesFromServer();
    fetchUsersFromServer();

    // Polling Interval (every 8s)
    const pollInterval = setInterval(() => {
      fetchMessagesFromServer();
      fetchUsersFromServer();
    }, 8000);

    return () => {
      if (typeof unsubMessages === 'function') unsubMessages();
      if (typeof unsubUsers === 'function') unsubUsers();
      clearInterval(pollInterval);
    };
  }, []);

  const fetchMessagesFromServer = async () => {
    try {
      const res = await fetch('/api/team/messages');
      if (res.ok) {
        const data = await res.json();
        if (data.messages && Array.isArray(data.messages)) {
          mergeAndSetMessages(data.messages);
        }
      }
    } catch {
      // Handled gracefully via Firestore listener fallback
    }
  };

  const fetchUsersFromServer = async () => {
    try {
      const res = await fetch('/api/users');
      if (res.ok) {
        const data = await res.json();
        if (data.users && Array.isArray(data.users)) {
          setUsersList((prev) => {
            const map = new Map<string, AppUser>();
            prev.forEach((u) => { if (u && u.id) map.set(u.id, u); });
            data.users.forEach((u: AppUser) => { if (u && u.id) map.set(u.id, u); });
            return Array.from(map.values());
          });
        }
      }
    } catch {
      // Handled gracefully via Firestore listener fallback
    }
  };

  // Current logged in user info
  const myId = currentUser?.id || currentUser?.username || 'me';
  const myName = currentUser?.displayName || currentUser?.username || 'موظف';
  const myBranch = (currentUser?.branch && currentUser?.branch !== 'كافة الفروع') ? (currentUser.branch as Branch) : 'عصافرة';

  // Other users list (excluding current user and inactive users)
  const allOtherUsers = usersList.filter(
    (u) => u.username?.toLowerCase() !== currentUser?.username?.toLowerCase() && u.status !== 'inactive'
  );

  // Last read timestamp tracker per conversation (persisted in localStorage)
  const [lastReadMap, setLastReadMap] = useState<Record<string, number>>(() => {
    try {
      const storageKey = `arous_last_read_${currentUser?.id || currentUser?.username || 'me'}`;
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        return JSON.parse(saved);
      }
    } catch {
      // fallback
    }
    // Default initialization: mark all existing conversations as read up to the app open time
    const initialMap: Record<string, number> = { general_chat: Date.now() };
    return initialMap;
  });

  // Mark a conversation as read
  const markChatAsRead = (convKey: string) => {
    if (!convKey) return;
    setLastReadMap((prev) => {
      const now = Date.now();
      const updated = { ...prev, [convKey.toLowerCase()]: now };
      try {
        const storageKey = `arous_last_read_${currentUser?.id || currentUser?.username || 'me'}`;
        localStorage.setItem(storageKey, JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  // Helper to format timestamps for chat preview
  const formatMessageTime = (isoString?: string) => {
    if (!isoString) return '';
    try {
      const d = new Date(isoString);
      const now = new Date();
      const isToday = d.toDateString() === now.toDateString();
      if (isToday) {
        return d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
      }
      return d.toLocaleDateString('ar-EG', { month: 'numeric', day: 'numeric' });
    } catch {
      return '';
    }
  };

  // Get last message with a specific user or general chat for conversation list preview
  const getLastMessageForUser = (targetUser: AppUser) => {
    const isTargetGeneral = targetUser.id === 'general_chat' || targetUser.username === 'general';
    
    const myIdStr = String(myId || '').trim().toLowerCase();
    const myUsernameStr = String(currentUser?.username || '').trim().toLowerCase();
    const myNameStr = String(myName || '').trim().toLowerCase();
    const myIds = [myIdStr, myUsernameStr, myNameStr].filter(Boolean);

    const list = messages.filter((m) => {
      if (!m) return false;

      // check deleted for me
      if (Array.isArray(m.deleted_for)) {
        if (m.deleted_for.some(delId => myIds.includes(String(delId).toLowerCase()))) return false;
      }

      if (isTargetGeneral) {
        return !m.recipient_id || m.recipient_id === 'general' || m.recipient_id === 'all';
      }

      const otherId = String(targetUser.id || '').trim().toLowerCase();
      const otherUsername = String(targetUser.username || '').trim().toLowerCase();
      const otherName = String(targetUser.displayName || '').trim().toLowerCase();

      const authorIdStr = String(m.author_id || '').trim().toLowerCase();
      const authorStr = String(m.author || '').trim().toLowerCase();
      const recipientIdStr = String(m.recipient_id || '').trim().toLowerCase();
      const recipientNameStr = String(m.recipient_name || '').trim().toLowerCase();

      const isFromMe = authorIdStr === myIdStr || authorIdStr === myUsernameStr || authorStr === myNameStr || authorStr === myUsernameStr;
      const isFromOther = authorIdStr === otherId || authorIdStr === otherUsername || authorStr === otherName || authorStr === otherUsername;

      const isToOther = recipientIdStr === otherId || recipientIdStr === otherUsername || recipientNameStr === otherName || recipientNameStr === otherUsername;
      const isToMe = recipientIdStr === myIdStr || recipientIdStr === myUsernameStr || recipientNameStr === myNameStr || recipientNameStr === myUsernameStr;

      return (isFromMe && isToOther) || (isFromOther && isToMe);
    });

    return list[0] || null;
  };

  // Get UNREAD message count for target conversation (only counts messages from others after last read)
  const getConversationUnreadCount = (targetUser: AppUser) => {
    const isTargetGeneral = targetUser.id === 'general_chat' || targetUser.username === 'general';
    const convKey = isTargetGeneral ? 'general_chat' : (targetUser.id || targetUser.username || '').toLowerCase();
    const lastRead = lastReadMap[convKey] || 0;

    // If currently viewing this chat, unread count is 0
    const isTargetSelected = activePrivateUser && (
      (isTargetGeneral && (activePrivateUser.id === 'general_chat' || activePrivateUser.username === 'general')) ||
      (!isTargetGeneral && (activePrivateUser.id === targetUser.id || activePrivateUser.username === targetUser.username))
    );
    const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 1024;
    if (isTargetSelected && (isDesktop || mobileActiveView === 'chat')) {
      return 0;
    }

    const myIdStr = String(myId || '').trim().toLowerCase();
    const myUsernameStr = String(currentUser?.username || '').trim().toLowerCase();
    const myNameStr = String(myName || '').trim().toLowerCase();
    const myIds = [myIdStr, myUsernameStr, myNameStr].filter(Boolean);

    const otherId = String(targetUser.id || '').trim().toLowerCase();
    const otherUsername = String(targetUser.username || '').trim().toLowerCase();
    const otherName = String(targetUser.displayName || '').trim().toLowerCase();

    const unreadMsgs = messages.filter((m) => {
      if (!m) return false;
      if (m.is_deleted_for_everyone) return false;
      if (Array.isArray(m.deleted_for) && m.deleted_for.some(delId => myIds.includes(String(delId).toLowerCase()))) return false;

      const authorIdStr = String(m.author_id || '').trim().toLowerCase();
      const authorStr = String(m.author || '').trim().toLowerCase();
      const isFromMe = authorIdStr === myIdStr || authorIdStr === myUsernameStr || authorStr === myNameStr || authorStr === myUsernameStr;
      
      // Messages sent by me are not unread for me
      if (isFromMe) return false;

      let isMatch = false;
      if (isTargetGeneral) {
        isMatch = !m.recipient_id || m.recipient_id === 'general' || m.recipient_id === 'all';
      } else {
        const recipientIdStr = String(m.recipient_id || '').trim().toLowerCase();
        const recipientNameStr = String(m.recipient_name || '').trim().toLowerCase();

        const isFromOther = authorIdStr === otherId || authorIdStr === otherUsername || authorStr === otherName || authorStr === otherUsername;
        const isToMe = !m.recipient_id || recipientIdStr === myIdStr || recipientIdStr === myUsernameStr || recipientNameStr === myNameStr || recipientNameStr === myUsernameStr;

        isMatch = isFromOther && isToMe;
      }

      if (!isMatch) return false;

      const msgTime = new Date(m.created_at || 0).getTime();
      return msgTime > lastRead;
    });

    return unreadMsgs.length;
  };

  // Filter other users by selected branch filter and search query
  const filteredColleagues = allOtherUsers.filter((u) => {
    // 1. Branch Category Filter
    if (selectedBranchFilter !== 'all') {
      if (selectedBranchFilter === 'admin') {
        if (u.role !== 'admin' && u.username?.toLowerCase() !== 'ahmed') return false;
      } else if (selectedBranchFilter === 'كول سنتر') {
        const isCC = u.role === 'call_center' || 
          u.branch?.includes('كول سنتر') || 
          u.displayName?.includes('كول سنتر') || 
          u.username?.toLowerCase().includes('call');
        if (!isCC) return false;
      } else {
        // Specific physical branch (عصافرة / ميامي / سان ستيفانو)
        const mainBranchMatch = u.branch === selectedBranchFilter;
        const allowedMatch = Array.isArray(u.allowed_branches) && u.allowed_branches.includes(selectedBranchFilter as Branch);
        const isAllBranches = u.branch === 'كافة الفروع';
        if (!mainBranchMatch && !allowedMatch && !isAllBranches) return false;
      }
    }

    // 2. Search Text
    if (userSearchTerm.trim()) {
      const q = userSearchTerm.trim().toLowerCase();
      const matchName = u.displayName?.toLowerCase().includes(q);
      const matchUser = u.username?.toLowerCase().includes(q);
      const matchBranch = u.branch?.toLowerCase().includes(q);
      if (!matchName && !matchUser && !matchBranch) return false;
    }

    return true;
  });

  // Sort colleagues WhatsApp-style:
  // 1. Colleagues with unread messages or recent messages first, ordered by latest message time desc
  // 2. Colleagues without messages ordered alphabetically
  const sortedColleagues = [...filteredColleagues].sort((a, b) => {
    const unreadA = getConversationUnreadCount(a);
    const unreadB = getConversationUnreadCount(b);
    if (unreadA > 0 && unreadB === 0) return -1;
    if (unreadB > 0 && unreadA === 0) return 1;

    const lastMsgA = getLastMessageForUser(a);
    const lastMsgB = getLastMessageForUser(b);
    const timeA = lastMsgA ? new Date(lastMsgA.created_at).getTime() : 0;
    const timeB = lastMsgB ? new Date(lastMsgB.created_at).getTime() : 0;

    if (timeA > 0 || timeB > 0) {
      return timeB - timeA;
    }

    return (a.displayName || '').localeCompare(b.displayName || '', 'ar');
  });

  // Always prepend General Chat at the top unless search query excludes it
  const isGeneralChatMatch = !userSearchTerm.trim() || 
    'المحادثة العامة'.includes(userSearchTerm.trim()) || 
    'الفريق'.includes(userSearchTerm.trim()) || 
    'general'.includes(userSearchTerm.trim().toLowerCase());

  const conversationList: AppUser[] = [
    ...(isGeneralChatMatch ? [GENERAL_CHAT_USER] : []),
    ...sortedColleagues
  ];

  // Filter other users for the New Chat selector modal
  const filteredNewChatEmployees = allOtherUsers.filter((u) => {
    // 1. Branch Filter
    if (newChatBranchFilter !== 'all') {
      if (newChatBranchFilter === 'admin') {
        if (u.role !== 'admin' && u.username?.toLowerCase() !== 'ahmed') return false;
      } else {
        const mainBranchMatch = u.branch === newChatBranchFilter;
        const allowedMatch = Array.isArray(u.allowed_branches) && u.allowed_branches.includes(newChatBranchFilter as Branch);
        const isAllBranches = u.branch === 'كافة الفروع';
        if (!mainBranchMatch && !allowedMatch && !isAllBranches) return false;
      }
    }

    // 2. Search query (by name)
    if (newChatSearchTerm.trim()) {
      const q = newChatSearchTerm.trim().toLowerCase();
      const matchName = u.displayName?.toLowerCase().includes(q);
      const matchBranch = u.branch?.toLowerCase().includes(q);
      if (!matchName && !matchBranch) return false;
    }

    return true;
  });

  const handleStartNewChat = (targetUser: AppUser) => {
    selectPrivateChat(targetUser);
    setIsNewChatModalOpen(false);
    setNewChatSearchTerm('');
    setNewChatBranchFilter('all');
  };

  // Branch filter counts for badges
  const getBranchCount = (filterKey: string) => {
    if (filterKey === 'all') return allOtherUsers.length + 1; // +1 for General Chat
    if (filterKey === 'admin') return allOtherUsers.filter(u => u.role === 'admin' || u.username?.toLowerCase() === 'ahmed').length;
    if (filterKey === 'كول سنتر') return allOtherUsers.filter(u => u.role === 'call_center' || u.branch?.includes('كول سنتر') || u.displayName?.includes('كول سنتر')).length;
    return allOtherUsers.filter(u => u.branch === filterKey || (Array.isArray(u.allowed_branches) && u.allowed_branches.includes(filterKey as Branch)) || u.branch === 'كافة الفروع').length;
  };

  const getBranchUnreadCount = (filterKey: string) => {
    let usersToCount: AppUser[] = [];
    if (filterKey === 'all') {
      usersToCount = [GENERAL_CHAT_USER, ...allOtherUsers];
    } else if (filterKey === 'admin') {
      usersToCount = allOtherUsers.filter(u => u.role === 'admin' || u.username?.toLowerCase() === 'ahmed');
    } else if (filterKey === 'كول سنتر') {
      usersToCount = allOtherUsers.filter(u => u.role === 'call_center' || u.branch?.includes('كول سنتر') || u.displayName?.includes('كول سنتر'));
    } else {
      usersToCount = allOtherUsers.filter(u => u.branch === filterKey || (Array.isArray(u.allowed_branches) && u.allowed_branches.includes(filterKey as Branch)) || u.branch === 'كافة الفروع');
    }
    return usersToCount.reduce((sum, u) => sum + getConversationUnreadCount(u), 0);
  };

  const isGeneralChatSelected = activePrivateUser?.id === 'general_chat' || activePrivateUser?.username === 'general';

  // Filter messages for the current active chat:
  // 1. If General Chat: messages with recipient_id === 'general' or undefined
  // 2. If Private Chat: messages between currentUser and activePrivateUser
  // Also filter out messages marked deleted for me
  const displayedMessages = messages.filter((m) => {
    if (!m) return false;

    // Check if deleted for me
    if (Array.isArray(m.deleted_for)) {
      const myIds = [myId, currentUser?.username, myName].filter(Boolean).map(s => String(s).toLowerCase());
      const isDeletedForMe = m.deleted_for.some(delId => myIds.includes(String(delId).toLowerCase()));
      if (isDeletedForMe) return false;
    }

    if (isGeneralChatSelected) {
      return !m.recipient_id || m.recipient_id === 'general' || m.recipient_id === 'all';
    }

    if (!activePrivateUser) return false;

    const otherId = String(activePrivateUser.id || '').trim().toLowerCase();
    const otherUsername = String(activePrivateUser.username || '').trim().toLowerCase();
    const otherName = String(activePrivateUser.displayName || '').trim().toLowerCase();

    const myIdStr = String(myId || '').trim().toLowerCase();
    const myUsernameStr = String(currentUser?.username || '').trim().toLowerCase();
    const myNameStr = String(myName || '').trim().toLowerCase();

    const authorIdStr = String(m.author_id || '').trim().toLowerCase();
    const authorStr = String(m.author || '').trim().toLowerCase();
    const recipientIdStr = String(m.recipient_id || '').trim().toLowerCase();
    const recipientNameStr = String(m.recipient_name || '').trim().toLowerCase();

    const isFromMe = authorIdStr === myIdStr || authorIdStr === myUsernameStr || authorStr === myNameStr || authorStr === myUsernameStr;
    const isFromOther = authorIdStr === otherId || authorIdStr === otherUsername || authorStr === otherName || authorStr === otherUsername;

    const isToOther = recipientIdStr === otherId || recipientIdStr === otherUsername || recipientNameStr === otherName || recipientNameStr === otherUsername;
    const isToMe = recipientIdStr === myIdStr || recipientIdStr === myUsernameStr || recipientNameStr === myNameStr || recipientNameStr === myUsernameStr;

    return (isFromMe && isToOther) || (isFromOther && isToMe);
  }).sort((a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime());

  // Controlled Smart Scroll
  useEffect(() => {
    const isUserChanged = prevUserIdRef.current !== activePrivateUser?.id;
    prevUserIdRef.current = activePrivateUser?.id || null;

    if (isUserChanged) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
      isNearBottomRef.current = true;
      return;
    }

    if (isNearBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [displayedMessages.length, activePrivateUser?.id]);

  // Send a regular text message directly to activePrivateUser or General Chat
  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!msgText.trim()) return;

    setIsPostingMsg(true);

    const isGeneral = isGeneralChatSelected;
    const targetRecipientId = isGeneral ? 'general' : activePrivateUser.id;
    const targetRecipientName = isGeneral ? 'المحادثة العامة' : activePrivateUser.displayName;

    const newMsg: TeamMessage = {
      id: `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      author: myName,
      author_id: myId,
      branch: myBranch,
      recipient_id: targetRecipientId,
      recipient_name: targetRecipientName,
      content: msgText.trim(),
      created_at: new Date().toISOString(),
      type: 'general',
    };

    knownMessageIdsRef.current.add(newMsg.id);

    // Play light WhatsApp-style outgoing message sent sound
    playMessageSentSound();

    try {
      setMessages((prev) => [newMsg, ...prev]);
      setMsgText('');

      await Promise.allSettled([
        saveTeamMessageToFirestore(newMsg),
        fetch('/api/team/messages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newMsg),
        }),
      ]);
    } catch (err) {
      console.error('Send message error:', err);
    } finally {
      setIsPostingMsg(false);
    }
  };

  // Submit missing receipt request
  const handleSubmitReceiptRequest = async (requestData: {
    orderNum: string;
    branch: Branch;
    workDate: string;
    customerName?: string;
    notes?: string;
    targetRecipientId?: string | 'general';
    targetRecipientName?: string;
  }) => {
    const isGeneral = isGeneralChatSelected;
    const targetId = isGeneral ? 'general' : (requestData.targetRecipientId || activePrivateUser.id);
    const targetName = isGeneral ? 'المحادثة العامة' : (requestData.targetRecipientName || activePrivateUser.displayName);

    const requestId = `req_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    
    const requestInfo: ReceiptRequestInfo = {
      id: requestId,
      order_num: requestData.orderNum,
      branch: requestData.branch,
      work_date: requestData.workDate,
      customer_name: requestData.customerName,
      notes: requestData.notes,
      status: 'pending',
      requested_by: myName,
      requested_by_id: myId,
      requested_at: new Date().toISOString(),
    };

    const newMsg: TeamMessage = {
      id: `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      author: myName,
      author_id: myId,
      branch: requestData.branch,
      recipient_id: targetId,
      recipient_name: targetName,
      content: `طلب إشعار تحويل جديد للطلب رقم #${requestData.orderNum} (فرع ${requestData.branch})`,
      created_at: new Date().toISOString(),
      type: 'receipt_request',
      receipt_request: requestInfo,
    };

    knownMessageIdsRef.current.add(newMsg.id);

    // Play light WhatsApp-style outgoing message sent sound
    playMessageSentSound();

    setMessages((prev) => [newMsg, ...prev]);

    await Promise.allSettled([
      saveTeamMessageToFirestore(newMsg),
      fetch('/api/team/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newMsg),
      }),
    ]);
  };

  // Resolve receipt request
  const handleResolveSuccess = async (resolvedOrder: Order, updatedRequest: ReceiptRequestInfo) => {
    if (onOrderCreated) {
      onOrderCreated(resolvedOrder);
    }
    await saveOrderToFirestore(resolvedOrder).catch(() => {});

    const msgIndex = messages.findIndex(
      (m) => m.receipt_request && m.receipt_request.id === updatedRequest.id
    );

    if (msgIndex !== -1) {
      const originalMsg = messages[msgIndex];
      const updatedMsg: TeamMessage = {
        ...originalMsg,
        receipt_request: updatedRequest,
        type: 'receipt_resolved',
      };

      setMessages((prev) =>
        prev.map((m) => (m.id === originalMsg.id ? updatedMsg : m))
      );

      await Promise.allSettled([
        saveTeamMessageToFirestore(updatedMsg),
        fetch(`/api/team/messages/${originalMsg.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(updatedMsg),
        }),
      ]);
    }
  };

  // Automatically mark the active conversation as read when selected or when new messages arrive while viewing it
  useEffect(() => {
    if (activePrivateUser) {
      const isGeneral = activePrivateUser.id === 'general_chat' || activePrivateUser.username === 'general';
      const convKey = isGeneral ? 'general_chat' : (activePrivateUser.id || activePrivateUser.username || '');
      if (convKey) {
        markChatAsRead(convKey);
      }
    }
  }, [activePrivateUser?.id, activePrivateUser?.username, messages.length]);

  const selectPrivateChat = (u: AppUser) => {
    setActivePrivateUser(u);
    setMobileActiveView('chat');
    const isGeneral = u.id === 'general_chat' || u.username === 'general';
    const convKey = isGeneral ? 'general_chat' : (u.id || u.username || '');
    if (convKey) {
      markChatAsRead(convKey);
    }
  };

  // WhatsApp-Style Message Deletion Handlers
  const handleOpenDeleteModal = (msg: TeamMessage, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    setMessageToDelete(msg);
  };

  // Delete for me (hide message on this user's view)
  const executeDeleteForMe = async () => {
    if (!messageToDelete) return;
    setIsDeleting(true);

    const msgId = messageToDelete.id;
    const existingDeletedFor = messageToDelete.deleted_for || [];
    const updatedDeletedFor = Array.from(new Set([...existingDeletedFor, myId, currentUser?.username || '']));

    // Update local state immediately
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId ? { ...m, deleted_for: updatedDeletedFor } : m
      )
    );

    setMessageToDelete(null);

    try {
      await Promise.allSettled([
        updateTeamMessageInFirestore(msgId, { deleted_for: updatedDeletedFor }),
        fetch(`/api/team/messages/${msgId}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'for_me', user_id: myId }),
        }),
      ]);
    } catch (err) {
      console.error('Delete for me error:', err);
    } finally {
      setIsDeleting(false);
    }
  };

  // Delete for everyone (WhatsApp style: replaced with "تم حذف الرسالة")
  const executeDeleteForEveryone = async () => {
    if (!messageToDelete) return;
    setIsDeleting(true);

    const msgId = messageToDelete.id;
    const tombstoneMsg: Partial<TeamMessage> = {
      is_deleted_for_everyone: true,
      content: 'تم حذف هذه الرسالة',
    };

    // Update local state immediately
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId ? { ...m, ...tombstoneMsg } : m
      )
    );

    setMessageToDelete(null);

    try {
      await Promise.allSettled([
        updateTeamMessageInFirestore(msgId, tombstoneMsg),
        fetch(`/api/team/messages/${msgId}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'for_everyone' }),
        }),
      ]);
    } catch (err) {
      console.error('Delete for everyone error:', err);
    } finally {
      setIsDeleting(false);
    }
  };

  // Check if currentUser is author or admin to allow "Delete for everyone"
  const canDeleteForEveryone = (msg: TeamMessage | null) => {
    if (!msg) return false;
    const authorIdStr = String(msg.author_id || '').trim().toLowerCase();
    const authorStr = String(msg.author || '').trim().toLowerCase();
    const myIdStr = String(myId || '').trim().toLowerCase();
    const myUsernameStr = String(currentUser?.username || '').trim().toLowerCase();
    const myNameStr = String(myName || '').trim().toLowerCase();

    const isAuthor = authorIdStr === myIdStr || authorIdStr === myUsernameStr || authorStr === myNameStr || authorStr === myUsernameStr;
    const isAdmin = currentUser?.role === 'admin' || currentUser?.username?.toLowerCase() === 'ahmed';

    return isAuthor || isAdmin;
  };

  return (
    <div className="max-w-6xl mx-auto space-y-4 font-['Cairo'] w-full max-w-full overflow-x-hidden" dir="rtl">
      
      {/* ========================================================================= */}
      {/* 1. MOBILE INBOX VIEW (Visible ONLY on Mobile when mobileActiveView === 'inbox') */}
      {/* ========================================================================= */}
      <div className={`${mobileActiveView === 'inbox' ? 'block lg:hidden' : 'hidden'} space-y-3`}>

        {/* Mobile Search Bar */}
        <div className="relative">
          <Search className="w-4 h-4 text-stone-400 absolute right-3.5 top-3" />
          <input
            type="text"
            value={userSearchTerm}
            onChange={(e) => setUserSearchTerm(e.target.value)}
            placeholder="بحث عن محادثة أو زميل أو فرع..."
            className="w-full bg-white border border-stone-200 rounded-2xl pr-10 pl-8 py-2.5 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-red-700 shadow-xs"
          />
          {userSearchTerm && (
            <button
              type="button"
              onClick={() => setUserSearchTerm('')}
              className="absolute left-3 top-2.5 text-xs text-stone-400 hover:text-stone-700 w-5 h-5 flex items-center justify-center rounded-full bg-stone-100"
            >
              ✕
            </button>
          )}
        </div>

        {/* Mobile Branch Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none text-xs font-bold">
          {[
            { id: 'all', label: 'الكل' },
            { id: 'عصافرة', label: 'عصافرة' },
            { id: 'ميامي', label: 'ميامي' },
            { id: 'سان ستيفانو', label: 'سان ستيفانو' },
            { id: 'كول سنتر', label: 'كول سنتر' },
            { id: 'admin', label: 'الإدارة' },
          ].map((tab) => {
            const count = getBranchCount(tab.id);
            const branchUnread = getBranchUnreadCount(tab.id);
            const isActive = selectedBranchFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedBranchFilter(tab.id)}
                className={`shrink-0 px-3 py-1.5 rounded-xl transition text-[11px] flex items-center gap-1.5 shadow-xs ${
                  isActive
                    ? 'bg-stone-900 text-amber-300 font-black'
                    : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50 font-bold'
                }`}
              >
                <span>{tab.label}</span>
                {branchUnread > 0 ? (
                  <span className="text-[9px] px-1.5 py-0.2 rounded-full font-mono font-black bg-red-800 text-white shadow-xs animate-pulse">
                    {branchUnread}
                  </span>
                ) : count > 0 ? (
                  <span className={`text-[9px] px-1.5 py-0.2 rounded-md font-mono ${
                    isActive ? 'bg-stone-800 text-amber-300' : 'bg-stone-100 text-stone-600'
                  }`}>
                    {count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Mobile Conversations List */}
        <div className="bg-white rounded-2xl border border-stone-200 shadow-sm overflow-hidden divide-y divide-stone-100 pb-2">
          <div className="px-3.5 py-2 bg-stone-50/80 border-b border-stone-100 flex items-center justify-between">
            <span className="text-[10px] font-black text-stone-500 uppercase tracking-wider">
              قائمة المحادثات ({conversationList.length}):
            </span>
            <Lock className="w-3 h-3 text-stone-400" />
          </div>

          {conversationList.map((u) => {
            const isGeneral = u.id === 'general_chat';
            const lastMsg = getLastMessageForUser(u);
            const unreadCount = getConversationUnreadCount(u);
            const hasUnread = unreadCount > 0;

            return (
              <button
                key={u.id}
                type="button"
                onClick={() => selectPrivateChat(u)}
                className={`w-full flex items-center justify-between p-3.5 hover:bg-stone-50 active:bg-stone-100 transition text-right ${
                  isGeneral 
                    ? 'bg-amber-50/40 border-r-4 border-r-amber-500' 
                    : hasUnread 
                    ? 'bg-red-50/30 border-r-4 border-r-red-800' 
                    : ''
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  {/* User Info & Last Message Snippet */}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`text-xs truncate ${
                        isGeneral 
                          ? 'font-black text-amber-950' 
                          : hasUnread 
                          ? 'font-black text-red-950 text-sm' 
                          : 'font-black text-stone-900'
                      }`}>
                        {u.displayName}
                      </span>
                      <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded ${
                        isGeneral
                          ? 'bg-amber-200/80 text-amber-950 font-black'
                          : u.role === 'admin' 
                          ? 'bg-amber-100 text-amber-900' 
                          : u.role === 'call_center'
                          ? 'bg-blue-100 text-blue-900'
                          : 'bg-stone-100 text-stone-600'
                      }`}>
                        {isGeneral ? 'مثبتة' : (u.branch || (u.role === 'admin' ? 'الإدارة' : 'كافة الفروع'))}
                      </span>
                    </div>

                    <p className={`text-[11px] truncate mt-0.5 ${
                      hasUnread ? 'text-stone-900 font-black' : 'text-stone-500 font-medium'
                    }`}>
                      {lastMsg ? (
                        <span className={lastMsg.is_deleted_for_everyone ? 'italic text-stone-400' : ''}>
                          {lastMsg.author_id === myId || lastMsg.author === myName ? 'أنت: ' : `${lastMsg.author}: `}
                          {lastMsg.content}
                        </span>
                      ) : (
                        <span className="text-stone-400 italic">انقر لبدء المحادثة...</span>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col items-end gap-1.5 shrink-0 mr-2">
                  <span className={`text-[10px] font-mono ${
                    hasUnread ? 'text-red-700 font-black' : 'text-stone-400'
                  }`}>
                    {formatMessageTime(lastMsg?.created_at)}
                  </span>
                  <div className="flex items-center gap-1">
                    {hasUnread ? (
                      <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 text-[10px] font-mono font-black rounded-full bg-red-800 text-white shadow-xs ring-2 ring-white animate-in zoom-in-75">
                        {unreadCount > 99 ? '+99' : unreadCount}
                      </span>
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-stone-400 rotate-180" />
                    )}
                  </div>
                </div>
              </button>
            );
          })}

          {conversationList.length === 0 && (
            <div className="text-center py-10 text-stone-400 space-y-2">
              <User className="w-8 h-8 mx-auto text-stone-300" />
              <p className="text-xs font-bold">لا يوجد موظفون مطابقون لهذا البحث أو الفرع.</p>
            </div>
          )}
        </div>

        {/* Mobile Floating Action Button (FAB) - Red / Brand Style */}
        <div className="fixed bottom-6 right-6 z-40 lg:hidden">
          <button
            type="button"
            onClick={() => {
              setNewChatSearchTerm('');
              setNewChatBranchFilter('all');
              setIsNewChatModalOpen(true);
            }}
            className="w-14 h-14 rounded-full bg-red-800 hover:bg-red-700 active:scale-95 text-white shadow-2xl shadow-red-950/40 flex items-center justify-center transition-all duration-200 border-2 border-amber-400/40 cursor-pointer group"
            title="بدء محادثة جديدة"
            aria-label="بدء محادثة جديدة"
          >
            <MessageSquarePlus className="w-6 h-6 text-white group-hover:scale-110 transition-transform" />
          </button>
        </div>

      </div>

      {/* ========================================================================= */}
      {/* 2. MOBILE DEDICATED CHAT VIEW (Visible ONLY on Mobile when mobileActiveView === 'chat') */}
      {/* ========================================================================= */}
      <div className={`${mobileActiveView === 'chat' ? 'block lg:hidden' : 'hidden'} space-y-3`}>
        
        {activePrivateUser && (
          <div className="bg-white rounded-2xl border border-stone-200 shadow-sm flex flex-col h-[calc(100vh-140px)] min-h-[500px] overflow-hidden">
            
            {/* Mobile Chat Screen Header */}
            <div className="bg-stone-900 text-white px-3.5 py-2.5 flex items-center justify-between border-b border-stone-800 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                {/* Back to Inbox Button */}
                <button
                  type="button"
                  onClick={() => setMobileActiveView('inbox')}
                  className="p-1.5 rounded-xl bg-stone-800 hover:bg-stone-700 active:scale-95 text-amber-300 flex items-center gap-1 text-xs font-black transition shrink-0"
                  title="العودة لقائمة المحادثات"
                >
                  <ArrowRight className="w-4 h-4" />
                  <span className="text-[11px]">المحادثات</span>
                </button>

                <div className="min-w-0">
                  <h3 className="text-xs font-black text-white truncate">
                    {activePrivateUser.displayName}
                  </h3>
                  <span className="text-[9px] text-stone-400 block truncate font-medium">
                    {isGeneralChatSelected ? 'محادثة مفتوحة لكافة الفروع' : `فرع ${activePrivateUser.branch || 'كافة الفروع'} • متصل`}
                  </span>
                </div>
              </div>
            </div>

            {/* Mobile Messages Feed */}
            <div 
              ref={chatContainerRef}
              onScroll={handleChatScroll}
              className="flex-1 p-3 overflow-y-auto space-y-2.5 bg-stone-50/60"
            >
              {displayedMessages.map((msg) => {
                const isMe = msg.author_id === myId || msg.author === myName;
                const isReceiptReq = msg.type === 'receipt_request' || msg.receipt_request;
                const reqInfo = msg.receipt_request;
                const isDeleted = msg.is_deleted_for_everyone;

                if (isReceiptReq && reqInfo) {
                  const isPending = reqInfo.status === 'pending';
                  return (
                    <div key={msg.id} className="p-3 rounded-2xl bg-white border-2 border-amber-400 shadow-sm space-y-2 text-xs">
                      <div className="flex items-center justify-between pb-1.5 border-b border-amber-100">
                        <div className="flex items-center gap-1.5">
                          <FileQuestion className="w-4 h-4 text-amber-600 shrink-0" />
                          <span className="font-black text-stone-950">
                            طلب إشعار: <strong className="font-mono text-red-800">#{reqInfo.order_num}</strong>
                          </span>
                          <span className="bg-stone-900 text-amber-300 text-[9px] font-black px-1.5 py-0.2 rounded">
                            {reqInfo.branch}
                          </span>
                        </div>
                        {isPending ? (
                          <span className="bg-amber-100 text-amber-900 text-[9px] font-black px-2 py-0.5 rounded-md">
                            معلق
                          </span>
                        ) : (
                          <span className="bg-stone-900 text-amber-300 text-[9px] font-black px-2 py-0.5 rounded-md border border-stone-700">
                            تم الاعتماد
                          </span>
                        )}
                      </div>

                      <div className="text-[11px] text-stone-600 bg-stone-50 p-2 rounded-xl space-y-0.5">
                        <p>مقدم الطلب: <strong>{reqInfo.requested_by}</strong> • وردية: <span className="font-mono">{reqInfo.work_date}</span></p>
                        {reqInfo.customer_name && <p>العميل: {reqInfo.customer_name}</p>}
                        {reqInfo.notes && <p>ملاحظات: {reqInfo.notes}</p>}
                      </div>

                      {isPending ? (
                        <button
                          type="button"
                          onClick={() => {
                            setResolvingRequest(reqInfo);
                            setIsResolveModalOpen(true);
                          }}
                          className="w-full py-2 bg-gradient-to-r from-red-800 to-red-900 hover:from-red-700 hover:to-red-800 text-white font-black rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition"
                        >
                          <Receipt className="w-3.5 h-3.5 text-amber-300" />
                          <span>توفير ورفع الإشعار</span>
                        </button>
                      ) : (
                        <div className="p-2 bg-stone-50 border border-stone-200 rounded-xl text-[11px] text-stone-900 space-y-1">
                          <p>تم توفير الإشعار بواسطة: <strong>{reqInfo.resolved_by}</strong></p>
                          {reqInfo.resolved_amount && (
                            <p className="font-bold text-red-800 font-mono">{reqInfo.resolved_amount} ج.م ({reqInfo.resolved_wallet || 'محفظة'})</p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                }

                return (
                  <div key={msg.id} className={`flex flex-col ${isMe ? 'items-start' : 'items-end'}`}>
                    <div className="flex items-center gap-1.5 mb-0.5 px-1 text-[10px]">
                      <span className="font-black text-stone-800">{isMe ? 'أنت' : msg.author}</span>
                      {msg.branch && <span className="bg-stone-200 text-stone-700 px-1 py-0.2 rounded text-[8px] font-bold">{msg.branch}</span>}
                      <span className="font-mono text-stone-400 dir-ltr">{formatMessageTime(msg.created_at)}</span>
                      {!isDeleted && (
                        <button
                          type="button"
                          onClick={(e) => handleOpenDeleteModal(msg, e)}
                          className="text-stone-300 hover:text-rose-600 p-0.5 rounded transition"
                          title="خيارات حذف الرسالة"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    <div className={`relative max-w-[85%] rounded-2xl px-3.5 py-2 text-xs font-medium leading-relaxed shadow-xs ${
                      isDeleted
                        ? 'bg-stone-100 text-stone-400 italic border border-stone-200'
                        : isMe
                        ? 'bg-red-900 text-white rounded-tr-none'
                        : 'bg-white text-stone-900 border border-stone-200 rounded-tl-none'
                    }`}>
                      {msg.content}
                    </div>
                  </div>
                );
              })}

              {displayedMessages.length === 0 && (
                <div className="h-full flex flex-col items-center justify-center text-center p-6 text-stone-400 space-y-2">
                  <MessageSquare className="w-8 h-8 stroke-1 text-stone-300" />
                  <p className="text-xs font-bold">لا توجد رسائل سابقة في هذه المحادثة.</p>
                  <p className="text-[11px]">اكتب رسالة لبدء الدردشة مع {activePrivateUser.displayName}.</p>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Mobile Bottom Message Composer */}
            <form onSubmit={handleSendMessage} className="p-2.5 bg-white border-t border-stone-200 shrink-0 flex items-center gap-2">
              <input
                type="text"
                value={msgText}
                onChange={(e) => setMsgText(e.target.value)}
                placeholder="اكتب رسالة..."
                className="flex-1 min-w-0 bg-stone-50 border border-stone-300 rounded-xl px-3 py-2 text-xs font-bold text-stone-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-700 shadow-inner"
              />

              {/* Swapped: Send button first */}
              <button
                type="submit"
                disabled={isPostingMsg || !msgText.trim()}
                className="px-3 py-2 bg-gradient-to-r from-red-800 to-rose-900 active:scale-95 disabled:opacity-50 text-white rounded-xl font-black text-xs flex items-center justify-center gap-1 shrink-0 shadow-sm cursor-pointer"
                title="إرسال الرسالة"
              >
                <Send className="w-3.5 h-3.5 text-amber-300" />
                <span>إرسال</span>
              </button>

              {/* Swapped: Request receipt button second with clear legible sizing */}
              <button
                type="button"
                onClick={() => setIsRequestModalOpen(true)}
                className="px-3 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 active:scale-95 text-amber-950 border border-amber-300 shrink-0 flex items-center gap-1.5 font-black text-xs shadow-xs cursor-pointer"
                title="طلب إشعار تحويل"
              >
                <FileQuestion className="w-4 h-4 text-amber-800" />
                <span className="whitespace-nowrap">طلب إشعار</span>
              </button>
            </form>

          </div>
        )}

      </div>

      {/* ========================================================================= */}
      {/* 3. DESKTOP DUAL-PANE VIEW (Visible on Desktop / Large Screens: lg:grid) */}
      {/* ========================================================================= */}
      <div className="hidden lg:grid lg:grid-cols-12 gap-4 items-start">
        
        {/* SIDEBAR: Contacts & Direct Conversations Directory (lg:col-span-4) */}
        <div className="lg:col-span-4 space-y-3">

          {/* Contacts Directory Card */}
          <div className="bg-white rounded-2xl border border-stone-200 shadow-sm p-3.5 space-y-3">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-stone-500" />
                <span className="text-xs font-black text-stone-900">
                  المحادثات ({conversationList.length})
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setNewChatSearchTerm('');
                  setNewChatBranchFilter('all');
                  setIsNewChatModalOpen(true);
                }}
                className="bg-red-800 hover:bg-red-700 active:scale-95 text-white px-2.5 py-1 rounded-xl text-[11px] font-black flex items-center gap-1.5 shadow-xs transition hover:shadow-sm cursor-pointer"
                title="بدء محادثة جديدة مع موظف أو فرع"
              >
                <MessageSquarePlus className="w-3.5 h-3.5 text-amber-300" />
                <span>بدء محادثة</span>
              </button>
            </div>

            {/* Quick Search for Colleagues */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute right-3 top-3" />
              <input
                type="text"
                value={userSearchTerm}
                onChange={(e) => setUserSearchTerm(e.target.value)}
                placeholder="بحث بالاسم أو الفرع..."
                className="w-full bg-stone-50 border border-stone-200 rounded-xl pr-8 pl-3 py-2 text-xs text-stone-900 placeholder:text-stone-400 focus:bg-white focus:outline-none focus:ring-1 focus:ring-red-700"
              />
              {userSearchTerm && (
                <button
                  type="button"
                  onClick={() => setUserSearchTerm('')}
                  className="absolute left-2.5 top-2.5 text-[10px] text-stone-400 hover:text-stone-700"
                >
                  ✕
                </button>
              )}
            </div>

            {/* Branch Filter Tabs */}
            <div className="flex items-center gap-1 overflow-x-auto pb-1 scrollbar-none text-[11px] font-bold">
              {[
                { id: 'all', label: 'الكل' },
                { id: 'عصافرة', label: 'عصافرة' },
                { id: 'ميامي', label: 'ميامي' },
                { id: 'سان ستيفانو', label: 'سان ستيفانو' },
                { id: 'كول سنتر', label: 'كول سنتر' },
                { id: 'admin', label: 'الإدارة' },
              ].map((tab) => {
                const count = getBranchCount(tab.id);
                const branchUnread = getBranchUnreadCount(tab.id);
                const isActive = selectedBranchFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSelectedBranchFilter(tab.id)}
                    className={`shrink-0 px-2.5 py-1.5 rounded-xl transition text-[10px] flex items-center gap-1 ${
                      isActive
                        ? 'bg-stone-900 text-amber-300 shadow-xs font-black'
                        : 'bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {branchUnread > 0 ? (
                      <span className="text-[9px] px-1.5 py-0.2 rounded-full font-mono font-black bg-red-800 text-white shadow-xs animate-pulse">
                        {branchUnread}
                      </span>
                    ) : count > 0 ? (
                      <span className={`text-[9px] px-1 py-0.2 rounded-md font-mono ${
                        isActive ? 'bg-stone-800 text-amber-300' : 'bg-stone-200 text-stone-700'
                      }`}>
                        {count}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            {/* Contacts Scrollable List */}
            <div className="space-y-1 max-h-[460px] overflow-y-auto pr-0.5">
              {conversationList.map((u) => {
                const isGeneral = u.id === 'general_chat';
                const isSelected = activePrivateUser?.id === u.id;
                const lastMsg = getLastMessageForUser(u);
                const unreadCount = getConversationUnreadCount(u);
                const hasUnread = unreadCount > 0;

                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => selectPrivateChat(u)}
                    className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs transition text-right ${
                      isSelected
                        ? 'bg-red-900 text-white shadow-xs font-black'
                        : isGeneral
                        ? 'bg-amber-50/80 hover:bg-amber-100/70 text-stone-900 border border-amber-200/80'
                        : hasUnread
                        ? 'bg-red-50/50 hover:bg-red-100/60 text-stone-900 border border-red-200/80'
                        : 'hover:bg-stone-100 text-stone-800 border border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="min-w-0 text-right">
                        <div className="flex items-center gap-1.5">
                          <span className={`block truncate leading-tight ${
                            hasUnread && !isSelected ? 'font-black text-stone-950' : 'font-bold'
                          }`}>
                            {u.displayName}
                          </span>
                          {isGeneral && !isSelected && (
                            <span className="text-[9px] font-black bg-amber-200 text-amber-950 px-1 py-0.2 rounded">
                              مثبتة
                            </span>
                          )}
                        </div>
                        <span className={`text-[10px] block truncate ${
                          isSelected 
                            ? 'text-stone-300' 
                            : hasUnread 
                            ? 'text-stone-900 font-bold' 
                            : 'text-stone-500'
                        }`}>
                          {lastMsg ? (
                            <span className={lastMsg.is_deleted_for_everyone ? 'italic text-stone-400' : ''}>
                              {lastMsg.author_id === myId || lastMsg.author === myName ? 'أنت: ' : `${lastMsg.author}: `}
                              {lastMsg.content}
                            </span>
                          ) : (
                            isGeneral ? 'المحادثة العامة لكافة الفروع' : (u.branch || (u.role === 'admin' ? 'الإدارة العامة' : 'كافة الفروع'))
                          )}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0 mr-1">
                      {lastMsg && (
                        <span className={`text-[9px] font-mono ${
                          isSelected 
                            ? 'text-stone-300' 
                            : hasUnread 
                            ? 'text-red-700 font-bold' 
                            : 'text-stone-400'
                        }`}>
                          {formatMessageTime(lastMsg.created_at)}
                        </span>
                      )}
                      {hasUnread && (
                        <span className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 text-[10px] font-mono font-black rounded-full shadow-xs animate-in zoom-in-75 ${
                          isSelected ? 'bg-amber-400 text-stone-950 font-black ring-2 ring-red-950' : 'bg-red-800 text-white ring-2 ring-white'
                        }`}>
                          {unreadCount > 99 ? '+99' : unreadCount}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}

              {conversationList.length === 0 && (
                <div className="text-center py-8 text-xs text-stone-400 space-y-1">
                  <User className="w-5 h-5 mx-auto text-stone-300" />
                  <p>لا يوجد موظفون مطابقون لهذا الفرع أو البحث.</p>
                </div>
              )}
            </div>
          </div>

        </div>

        {/* MAIN CHAT PANE: Active Conversation Window (lg:col-span-8) */}
        <div className="lg:col-span-8 space-y-3">
          
          {activePrivateUser ? (
            <div className="bg-white rounded-2xl border border-stone-200 shadow-sm overflow-hidden flex flex-col h-[650px]">
              
              {/* Desktop Chat Header */}
              <div className="p-3.5 bg-stone-900 text-white flex items-center justify-between border-b border-stone-800 shrink-0">
                <div className="flex items-center gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-black text-white">{activePrivateUser.displayName}</h3>
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                    </div>
                    <p className="text-[11px] text-stone-400 font-medium">
                      {isGeneralChatSelected ? 'محادثة الفريق العامة • كافة الفروع' : `فرع ${activePrivateUser.branch || 'كافة الفروع'} • اتصال مباشر`}
                    </p>
                  </div>
                </div>
              </div>

              {/* Desktop Messages Scroll Container */}
              <div 
                ref={chatContainerRef}
                onScroll={handleChatScroll}
                className="flex-1 p-4 overflow-y-auto space-y-3 bg-stone-50/70"
              >
                {displayedMessages.map((msg) => {
                  const isMe = msg.author_id === myId || msg.author === myName;
                  const isReceiptReq = msg.type === 'receipt_request' || msg.receipt_request;
                  const reqInfo = msg.receipt_request;
                  const isDeleted = msg.is_deleted_for_everyone;

                  // Missing Receipt Request Card
                  if (isReceiptReq && reqInfo) {
                    const isPending = reqInfo.status === 'pending';
                    return (
                      <div 
                        key={msg.id}
                        className={`p-4 rounded-2xl border-2 shadow-sm space-y-3 transition ${
                          isPending 
                            ? 'bg-amber-50/60 border-amber-400' 
                            : 'bg-stone-50 border-stone-300'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <FileQuestion className={`w-5 h-5 ${isPending ? 'text-amber-700' : 'text-stone-800'}`} />
                            <h4 className="text-xs font-black text-stone-900">
                              طلب إشعار تحويل للطلب رقم: <span className="font-mono text-red-800 text-sm">#{reqInfo.order_num}</span>
                            </h4>
                            <span className="text-[10px] font-black bg-stone-900 text-amber-300 px-2 py-0.5 rounded-md">
                              فرع {reqInfo.branch}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            {isPending ? (
                              <span className="bg-amber-500 text-stone-950 font-black text-[10px] px-2.5 py-1 rounded-full shadow-xs">
                                ⏳ قيد الانتظار
                              </span>
                            ) : (
                              <span className="bg-stone-900 text-amber-300 font-black text-[10px] px-2.5 py-1 rounded-full shadow-xs flex items-center gap-1 border border-stone-700">
                                <CheckCircle2 className="w-3 h-3 text-amber-400" />
                                <span>تم التوفير والاعتماد</span>
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={(e) => handleOpenDeleteModal(msg, e)}
                              className="text-stone-400 hover:text-rose-600 p-1 rounded transition"
                              title="خيارات الحذف"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Request Details Grid */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-white/80 p-2.5 rounded-xl border border-stone-200/80 text-xs">
                          <div>
                            <span className="text-[10px] text-stone-500 block">تاريخ الوردية:</span>
                            <span className="font-mono font-bold text-stone-800">{reqInfo.work_date}</span>
                          </div>
                          <div>
                            <span className="text-[10px] text-stone-500 block">طالب الإشعار:</span>
                            <span className="font-bold text-stone-800">{reqInfo.requested_by}</span>
                          </div>
                          {reqInfo.customer_name && (
                            <div>
                              <span className="text-[10px] text-stone-500 block">اسم العميل:</span>
                              <span className="font-bold text-stone-800">{reqInfo.customer_name}</span>
                            </div>
                          )}
                          <div>
                            <span className="text-[10px] text-stone-500 block">وقت الطلب:</span>
                            <span className="font-mono text-stone-600 text-[11px]">
                              {new Date(reqInfo.requested_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                        </div>

                        {reqInfo.notes && (
                          <p className="text-xs text-stone-700 bg-white/60 p-2 rounded-lg border border-stone-200/60">
                            <strong>ملاحظات:</strong> {reqInfo.notes}
                          </p>
                        )}

                        {/* If Resolved: Show Details & View Button */}
                        {!isPending && (
                          <div className="bg-white p-3 rounded-xl border border-stone-200 space-y-2 text-xs">
                            <div className="flex items-center justify-between flex-wrap gap-2 text-stone-900 font-medium">
                              <span>
                                تم توفير ورفع الإشعار بواسطة: <strong>{reqInfo.resolved_by}</strong> ({new Date(reqInfo.resolved_at || '').toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })})
                              </span>
                              {reqInfo.resolved_amount && (
                                <span className="font-black text-red-800 font-mono">
                                  {reqInfo.resolved_amount} ج.م ({reqInfo.resolved_wallet || 'محفظة'})
                                </span>
                              )}
                            </div>

                            {reqInfo.resolved_order_id && (
                              <button
                                type="button"
                                onClick={() => {
                                  const found = allOrders.find(o => o.id === reqInfo.resolved_order_id || o.order_num === reqInfo.order_num);
                                  if (found) {
                                    onSelectOrder(found);
                                  } else {
                                    onSelectOrder({
                                      id: reqInfo.resolved_order_id!,
                                      order_num: reqInfo.order_num,
                                      branch: reqInfo.branch,
                                      wallet: reqInfo.resolved_wallet || 'انستا باي عامر',
                                      work_date: reqInfo.work_date,
                                      payment_seq: 1,
                                      amount: reqInfo.resolved_amount,
                                      photo_url: reqInfo.resolved_photo_url || '',
                                      created_at: reqInfo.resolved_at || new Date().toISOString(),
                                    });
                                  }
                                }}
                                className="w-full sm:w-auto flex items-center justify-center gap-1.5 bg-red-800 hover:bg-red-700 active:scale-95 text-white font-black text-xs px-4 py-2 rounded-lg transition shadow-xs cursor-pointer"
                              >
                                <Receipt className="w-3.5 h-3.5 text-amber-300" />
                                <span>معاينة الإيصال المسجل بالسجلات</span>
                              </button>
                            )}
                          </div>
                        )}

                        {/* If Pending: Action Button */}
                        {isPending && (
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span className="text-[11px] text-stone-500 font-medium">
                              اضغط لتوفير ورفع صورة الإشعار وتسجيله تلقائياً بالسجلات.
                            </span>

                            <button
                              type="button"
                              onClick={() => {
                                setResolvingRequest(reqInfo);
                                setIsResolveModalOpen(true);
                              }}
                              className="flex items-center gap-1.5 bg-gradient-to-r from-red-800 to-red-900 hover:from-red-700 hover:to-red-800 active:scale-95 text-white font-black text-xs px-4 py-2 rounded-xl shadow-md transition cursor-pointer"
                            >
                              <Receipt className="w-3.5 h-3.5 text-amber-300" />
                              <span>توفير ورفع الإشعار</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  }

                  // Regular Chat Message Bubble
                  return (
                    <div 
                      key={msg.id} 
                      className={`flex flex-col ${isMe ? 'items-start' : 'items-end'} animate-in fade-in group`}
                    >
                      <div className="flex items-center gap-2 mb-1 px-1">
                        <span className="text-[11px] font-black text-stone-800">
                          {isMe ? 'أنت' : msg.author}
                        </span>
                        {msg.branch && (
                          <span className="text-[9px] font-black bg-stone-200 text-stone-700 px-1.5 py-0.2 rounded">
                            فرع {msg.branch}
                          </span>
                        )}
                        <span className="text-[10px] font-mono text-stone-400 dir-ltr">
                          {new Date(msg.created_at).toLocaleTimeString('ar-EG', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        {!isDeleted && (
                          <button
                            type="button"
                            onClick={(e) => handleOpenDeleteModal(msg, e)}
                            className="text-stone-300 hover:text-rose-600 p-0.5 rounded transition opacity-0 group-hover:opacity-100"
                            title="خيارات حذف الرسالة"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className={`relative max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-2.5 text-xs sm:text-sm font-medium leading-relaxed shadow-xs ${
                        isDeleted
                          ? 'bg-stone-100 text-stone-400 italic border border-stone-200'
                          : isMe
                          ? 'bg-red-900 text-white rounded-tr-none'
                          : 'bg-white text-stone-900 border border-stone-200 rounded-tl-none'
                      }`}>
                        {msg.content}
                      </div>
                    </div>
                  );
                })}

                {displayedMessages.length === 0 && (
                  <div className="h-full flex flex-col items-center justify-center text-center p-8 text-stone-400 space-y-2">
                    <MessageSquare className="w-10 h-10 stroke-1 text-stone-300" />
                    <p className="text-xs font-bold">لا توجد رسائل سابقة مع {activePrivateUser.displayName}.</p>
                    <p className="text-[11px]">يمكنك كتابة رسالة أو إرسال طلب إشعار تحويل مباشر.</p>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Message Composer Footer */}
              <form onSubmit={handleSendMessage} className="p-3 bg-white border-t border-stone-200 shrink-0 space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={msgText}
                    onChange={(e) => setMsgText(e.target.value)}
                    placeholder={`اكتب رسالة إلى ${activePrivateUser.displayName}...`}
                    className="flex-1 min-w-0 bg-stone-50 border border-stone-300 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-bold text-stone-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-700 shadow-inner"
                  />

                  {/* Swapped: Send button first */}
                  <button
                    type="submit"
                    disabled={isPostingMsg || !msgText.trim()}
                    className="bg-gradient-to-r from-red-800 to-rose-900 hover:from-red-700 hover:to-rose-800 active:scale-95 disabled:opacity-50 text-white p-2.5 sm:px-5 rounded-xl font-black text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-md shadow-red-950/20 transition shrink-0 cursor-pointer"
                  >
                    <Send className="w-4 h-4 text-amber-300" />
                    <span>إرسال</span>
                  </button>

                  {/* Swapped: Request Receipt button second */}
                  <button
                    type="button"
                    onClick={() => setIsRequestModalOpen(true)}
                    className="bg-amber-100 hover:bg-amber-200 active:scale-95 text-amber-950 border border-amber-300 p-2.5 sm:px-4 rounded-xl transition text-xs font-black shrink-0 flex items-center gap-1.5 shadow-xs cursor-pointer"
                    title="طلب إشعار تحويل"
                  >
                    <FileQuestion className="w-4 h-4 text-amber-800" />
                    <span className="whitespace-nowrap">طلب إشعار</span>
                  </button>
                </div>
              </form>

            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-stone-200 shadow-sm flex flex-col items-center justify-center h-[650px] p-8 text-center space-y-3">
              <div className="w-16 h-16 rounded-2xl bg-stone-100 text-stone-400 flex items-center justify-center">
                <MessageSquare className="w-8 h-8" />
              </div>
              <h3 className="text-sm font-black text-stone-800">اختر زميلاً أو المحادثة العامة للبدء</h3>
              <p className="text-xs text-stone-500 max-w-sm">
                يمكنك التصفح والبحث في القائمة الجانبية وتحديد أي زميل لبدء دردشة مباشرة أو إرسال طلب إشعار تحويل.
              </p>
            </div>
          )}

        </div>

      </div>

      {/* WhatsApp-Style Delete Options Dialog */}
      {messageToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 backdrop-blur-xs p-4 animate-in fade-in" dir="rtl">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-stone-200 space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div className="flex items-center gap-2">
                <Trash2 className="w-5 h-5 text-rose-600" />
                <h3 className="text-sm font-black text-stone-900">خيارات حذف الرسالة</h3>
              </div>
              <button
                type="button"
                onClick={() => setMessageToDelete(null)}
                className="text-stone-400 hover:text-stone-700 p-1 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 bg-stone-50 rounded-xl border border-stone-200 text-xs text-stone-700 max-h-24 overflow-y-auto">
              <span className="text-[10px] text-stone-400 block mb-1">نص الرسالة:</span>
              <p className="font-medium">{messageToDelete.content}</p>
            </div>

            <div className="space-y-2 pt-1">
              {canDeleteForEveryone(messageToDelete) && (
                <button
                  type="button"
                  onClick={executeDeleteForEveryone}
                  disabled={isDeleting}
                  className="w-full py-2.5 px-4 bg-rose-600 hover:bg-rose-700 active:scale-98 text-white font-black text-xs rounded-xl shadow-xs flex items-center justify-center gap-2 transition"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>الحذف لدى الجميع (Delete for everyone)</span>
                </button>
              )}

              <button
                type="button"
                onClick={executeDeleteForMe}
                disabled={isDeleting}
                className="w-full py-2.5 px-4 bg-stone-100 hover:bg-stone-200 active:scale-98 text-stone-800 font-bold text-xs rounded-xl border border-stone-300 flex items-center justify-center gap-2 transition"
              >
                <span>الحذف لدي فقط (Delete for me)</span>
              </button>

              <button
                type="button"
                onClick={() => setMessageToDelete(null)}
                disabled={isDeleting}
                className="w-full py-2 px-4 text-stone-500 hover:text-stone-800 font-bold text-xs rounded-xl transition"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 1: Missing Receipt Request */}
      <RequestReceiptModal
        isOpen={isRequestModalOpen}
        onClose={() => setIsRequestModalOpen(false)}
        onSubmitRequest={handleSubmitReceiptRequest}
        currentUser={currentUser}
        selectedRecipientId={activePrivateUser ? activePrivateUser.id : 'general'}
        selectedRecipientName={activePrivateUser ? activePrivateUser.displayName : undefined}
      />

      {/* Modal 2: Resolve Receipt */}
      <ResolveReceiptModal
        isOpen={isResolveModalOpen}
        request={resolvingRequest}
        onClose={() => {
          setIsResolveModalOpen(false);
          setResolvingRequest(null);
        }}
        onResolveSuccess={handleResolveSuccess}
        currentUser={currentUser}
      />

      {/* Modal 3: Start New Chat / Select Colleague Modal */}
      {isNewChatModalOpen && (
        <div className="fixed inset-0 z-50 flex flex-col sm:items-center sm:justify-center bg-stone-950/75 sm:backdrop-blur-xs sm:p-4 animate-in fade-in" dir="rtl">
          <div className="bg-white w-full h-[100dvh] sm:h-auto sm:max-h-[85vh] sm:max-w-lg rounded-none sm:rounded-3xl flex flex-col shadow-2xl sm:border sm:border-stone-200 overflow-hidden animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200">
            
            {/* Modal Header (Mobile App Bar / Dialog Header) */}
            <div className="bg-stone-900 text-white px-4 py-3 sm:py-4 flex items-center justify-between border-b border-stone-800 shrink-0 select-none">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setIsNewChatModalOpen(false)}
                  aria-label="رجوع"
                  className="sm:hidden -mr-1 p-2 rounded-xl text-stone-300 hover:text-white hover:bg-stone-800 active:scale-95 transition"
                >
                  <ArrowRight className="w-5 h-5" />
                </button>
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-red-950/80 border border-red-800/60 text-amber-300 flex items-center justify-center shadow-xs shrink-0">
                  <MessageSquarePlus className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-black text-white truncate">بدء محادثة خاصة جديدة</h3>
                  <p className="text-[10px] sm:text-xs text-stone-400 truncate">اختر زميلاً للتواصل المباشر</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsNewChatModalOpen(false)}
                className="hidden sm:flex w-8 h-8 rounded-full bg-stone-800 hover:bg-stone-700 active:scale-95 text-stone-300 items-center justify-center transition cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Search and Filters Section (Sticky Top) */}
            <div className="p-3 sm:p-3.5 bg-stone-50 border-b border-stone-200 space-y-2.5 shrink-0">
              {/* Search Bar - No autofocus so keyboard doesn't jump automatically on mobile */}
              <div className="relative">
                <Search className="w-4 h-4 text-stone-400 absolute right-3.5 top-3 pointer-events-none" />
                <input
                  type="text"
                  value={newChatSearchTerm}
                  onChange={(e) => setNewChatSearchTerm(e.target.value)}
                  placeholder="بحث باسم الزميل أو الفرع..."
                  className="w-full bg-white border border-stone-200 rounded-xl sm:rounded-2xl pr-10 pl-9 py-2.5 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-red-800 shadow-xs"
                />
                {newChatSearchTerm && (
                  <button
                    type="button"
                    onClick={() => setNewChatSearchTerm('')}
                    className="absolute left-3 top-2.5 text-xs text-stone-400 hover:text-stone-700 w-5 h-5 flex items-center justify-center rounded-full bg-stone-100 cursor-pointer"
                  >
                    ✕
                  </button>
                )}
              </div>

              {/* Branch Filter Chips */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none text-xs font-bold -mx-1 px-1">
                {[
                  { id: 'all', label: 'الكل' },
                  { id: 'عصافرة', label: 'عصافرة' },
                  { id: 'ميامي', label: 'ميامي' },
                  { id: 'سان ستيفانو', label: 'سان ستيفانو' },
                  { id: 'admin', label: 'الإدارة' },
                ].map((tab) => {
                  const isActive = newChatBranchFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setNewChatBranchFilter(tab.id)}
                      className={`shrink-0 px-3 py-1.5 rounded-xl transition text-[11px] font-bold shadow-xs cursor-pointer ${
                        isActive
                          ? 'bg-red-800 text-white font-black'
                          : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Contacts / Employees List (Scrollable taking full remaining height on mobile) */}
            <div className="flex-1 min-h-0 overflow-y-auto p-2 sm:p-3 divide-y divide-stone-100 space-y-1">
              {filteredNewChatEmployees.map((u) => {
                const isAdmin = u.role === 'admin' || u.username?.toLowerCase() === 'ahmed';
                const unreadCount = getConversationUnreadCount(u);

                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => handleStartNewChat(u)}
                    className="w-full flex items-center justify-between p-3 rounded-2xl hover:bg-stone-50 active:bg-stone-100 transition text-right group cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-black text-stone-900 text-xs sm:text-sm truncate">
                        {u.displayName}
                      </span>
                      <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-md ${
                        isAdmin
                          ? 'bg-amber-100 text-amber-900 border border-amber-300'
                          : 'bg-stone-100 text-stone-600 border border-stone-200'
                      }`}>
                        {isAdmin ? 'الإدارة العامة' : (u.branch || 'كافة الفروع')}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 mr-2">
                      {unreadCount > 0 && (
                        <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 text-[10px] font-mono font-black rounded-full bg-red-800 text-white shadow-xs ring-2 ring-white">
                          {unreadCount > 99 ? '+99' : unreadCount}
                        </span>
                      )}
                      <span className="text-xs font-bold text-red-800 bg-red-50 hover:bg-red-800 hover:text-white border border-red-200/70 px-3.5 py-1.5 rounded-xl group-hover:bg-red-800 group-hover:text-white transition">
                        محادثة
                      </span>
                    </div>
                  </button>
                );
              })}

              {/* No results */}
              {filteredNewChatEmployees.length === 0 && (
                <div className="text-center py-16 text-stone-400 space-y-2">
                  <User className="w-10 h-10 mx-auto text-stone-300" />
                  <p className="text-xs font-bold text-stone-700">لا يوجد موظف يطابق البحث</p>
                  <p className="text-[11px] text-stone-400">جرب البحث باسم آخر أو اختيار فرع مختلف</p>
                </div>
              )}
            </div>

            {/* Modal Footer (Desktop only or Clean Cancel) */}
            <div className="hidden sm:flex p-3 bg-stone-50 border-t border-stone-200 items-center justify-end shrink-0">
              <button
                type="button"
                onClick={() => setIsNewChatModalOpen(false)}
                className="px-5 py-2 bg-stone-200 hover:bg-stone-300 active:scale-95 text-stone-800 font-bold text-xs rounded-xl transition cursor-pointer"
              >
                إغلاق
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
};
