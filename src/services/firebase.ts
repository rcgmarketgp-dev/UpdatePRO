import { initializeApp, getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const firebaseApp =
  getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);

function createFirestoreDb(): Firestore {
  try {
    if (typeof window !== 'undefined') {
      return initializeFirestore(
        firebaseApp,
        {
          experimentalForceLongPolling: true,
          ignoreUndefinedProperties: true,
        },
        firebaseConfig.firestoreDatabaseId
      );
    }
  } catch {
    // Fall back to existing Firestore instance if already initialized (e.g. HMR)
  }
  return getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);
}

export const db = createFirestoreDb();
export const auth = getAuth(firebaseApp);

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
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatFriendlyFirestoreError(err: unknown): {
  message: string;
  upgradeUrl?: string;
} {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes("Free daily read units per project")) {
    return {
      message:
        'سهمیه خواندن روزانه رایگان پایگاه‌داده Firestore تکمیل شده است و فردا بازنشانی می‌شود.',
      upgradeUrl: `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`,
    };
  }
  if (raw.toLowerCase().includes('quota exceeded')) {
    return {
      message:
        'سهمیه استفاده روزانه Firestore به پایان رسیده است. لطفاً پس از بازنشانی روزانه دوباره تلاش کنید.',
    };
  }
  if (raw.includes('Missing or insufficient permissions')) {
    return {
      message: 'دسترسی کافی برای انجام این عملیات در Firestore وجود ندارد.',
    };
  }
  return {
    message: 'خطا در همگام‌سازی بلادرنگ با Firestore.',
  };
}

export async function testConnection(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined' && typeof navigator !== 'undefined' && navigator.onLine === false) {
  window.addEventListener(
    'online',
    () => {
      void testConnection();
    },
    { once: true }
  );
} else {
  void testConnection();
}
