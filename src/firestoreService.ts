import { 
  collection, 
  doc, 
  setDoc, 
  deleteDoc, 
  onSnapshot, 
  query, 
  orderBy, 
  limit, 
  getDocFromServer
} from 'firebase/firestore';
import { db } from './firebase';
import { Order, TeamMessage } from './types';

export const ORDERS_COLLECTION = 'orders';
export const MESSAGES_COLLECTION = 'team_messages';
export const USERS_COLLECTION = 'users';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errMsg = error instanceof Error ? error.message : String(error);
  const errInfo: FirestoreErrorInfo = {
    error: errMsg,
    operationType,
    path,
  };
  console.warn('Firestore Operation Notice:', JSON.stringify(errInfo));
  return errInfo;
}

/**
 * Validates connection to Firestore backend
 */
export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, '_health', 'ping'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.info('Firestore operating in offline cache mode.');
    }
    return false;
  }
}

/**
 * Subscribe to real-time updates for orders from Firebase Firestore
 */
export function subscribeToOrders(
  onOrdersUpdated: (orders: Order[]) => void,
  onError?: (err: any) => void
) {
  try {
    const q = query(collection(db, ORDERS_COLLECTION), orderBy('created_at', 'desc'), limit(1000));
    return onSnapshot(
      q,
      (snapshot) => {
        const list: Order[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as Order;
          list.push({
            ...data,
            id: docSnap.id,
          });
        });
        onOrdersUpdated(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, ORDERS_COLLECTION);
        if (onError) onError(error);
      }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, ORDERS_COLLECTION);
    if (onError) onError(err);
    return () => {};
  }
}

/**
 * Save an order to Firebase Firestore directly
 */
export async function saveOrderToFirestore(order: Order): Promise<void> {
  const path = `${ORDERS_COLLECTION}/${order.id}`;
  try {
    const docRef = doc(db, ORDERS_COLLECTION, order.id);
    await setDoc(docRef, order, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

/**
 * Mark reservation as delivered in Firebase Firestore
 */
export async function updateOrderReservationStatusInFirestore(
  orderId: string, 
  status: 'pending' | 'delivered',
  deliveredBy?: string,
  orderNum?: string
): Promise<void> {
  const path = `${ORDERS_COLLECTION}/${orderId}`;
  try {
    const docRef = doc(db, ORDERS_COLLECTION, orderId);
    const updateData: any = {
      reservation_status: status,
      delivered_at: status === 'delivered' ? new Date().toISOString() : null,
      delivered_by: deliveredBy || null,
    };
    if (orderNum && orderNum.trim()) {
      updateData.order_num = orderNum.trim();
    }
    await setDoc(docRef, updateData, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

/**
 * Delete an order from Firebase Firestore
 */
export async function deleteOrderFromFirestore(orderId: string): Promise<void> {
  const path = `${ORDERS_COLLECTION}/${orderId}`;
  try {
    const docRef = doc(db, ORDERS_COLLECTION, orderId);
    await deleteDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
    throw error;
  }
}

/**
 * Subscribe to team and chat messages in real-time
 */
export function subscribeToTeamMessages(
  onMessagesUpdated: (messages: TeamMessage[]) => void,
  onError?: (err: any) => void
) {
  try {
    const q = query(collection(db, MESSAGES_COLLECTION), orderBy('created_at', 'desc'), limit(500));
    return onSnapshot(
      q,
      (snapshot) => {
        const list: TeamMessage[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as TeamMessage;
          list.push({
            ...data,
            id: docSnap.id,
          });
        });
        onMessagesUpdated(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, MESSAGES_COLLECTION);
        if (onError) onError(error);
      }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, MESSAGES_COLLECTION);
    if (onError) onError(err);
    return () => {};
  }
}

/**
 * Post a new team message to Firestore
 */
export async function saveTeamMessageToFirestore(message: TeamMessage): Promise<void> {
  const path = `${MESSAGES_COLLECTION}/${message.id}`;
  try {
    const docRef = doc(db, MESSAGES_COLLECTION, message.id);
    await setDoc(docRef, message, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

/**
 * Update an existing team message (e.g. resolve a receipt request)
 */
export async function updateTeamMessageInFirestore(messageId: string, updates: Partial<TeamMessage>): Promise<void> {
  const path = `${MESSAGES_COLLECTION}/${messageId}`;
  try {
    const docRef = doc(db, MESSAGES_COLLECTION, messageId);
    await setDoc(docRef, updates, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

/**
 * Delete a team message from Firestore
 */
export async function deleteTeamMessageFromFirestore(messageId: string): Promise<void> {
  const path = `${MESSAGES_COLLECTION}/${messageId}`;
  try {
    const docRef = doc(db, MESSAGES_COLLECTION, messageId);
    await deleteDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
    throw error;
  }
}

/**
 * Subscribe to users updates in Firestore
 */
export function subscribeToUsers(
  onUsersUpdated: (users: any[]) => void,
  onError?: (err: any) => void
) {
  try {
    const colRef = collection(db, USERS_COLLECTION);
    return onSnapshot(
      colRef,
      (snapshot) => {
        const list: any[] = [];
        snapshot.forEach((docSnap) => {
          list.push({
            ...docSnap.data(),
            id: docSnap.id,
          });
        });
        list.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
        onUsersUpdated(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, USERS_COLLECTION);
        if (onError) onError(error);
      }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, USERS_COLLECTION);
    if (onError) onError(err);
    return () => {};
  }
}

/**
 * Subscribe to a single user document for real-time status and instant deactivation/deletion detection
 */
export function subscribeToSingleUser(
  userId: string,
  onUserUpdate: (user: any | null) => void,
  onError?: (err: any) => void
) {
  if (!userId) return () => {};
  try {
    const docRef = doc(db, USERS_COLLECTION, userId);
    return onSnapshot(
      docRef,
      (docSnap) => {
        if (docSnap.exists()) {
          onUserUpdate({
            ...docSnap.data(),
            id: docSnap.id,
          });
        } else {
          // Document deleted in Firestore
          onUserUpdate(null);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `${USERS_COLLECTION}/${userId}`);
        if (onError) onError(error);
      }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `${USERS_COLLECTION}/${userId}`);
    if (onError) onError(err);
    return () => {};
  }
}

/**
 * Save user to Firestore
 */
export async function saveUserToFirestore(user: any): Promise<void> {
  const path = `${USERS_COLLECTION}/${user.id}`;
  try {
    const docRef = doc(db, USERS_COLLECTION, user.id);
    await setDoc(docRef, user, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

/**
 * Delete user from Firestore
 */
export async function deleteUserFromFirestore(userId: string): Promise<void> {
  const path = `${USERS_COLLECTION}/${userId}`;
  try {
    const docRef = doc(db, USERS_COLLECTION, userId);
    await deleteDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
    throw error;
  }
}

