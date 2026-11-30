import { getApp, getApps, initializeApp } from "firebase/app";
import { GoogleAuthProvider, getAuth, type User } from "firebase/auth";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  initializeFirestore,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Firestore,
} from "firebase/firestore";
import firebaseConfig from "../../firebase-applet-config.json";
import { resolveInitialAuthDomain } from "./auth-domain";
import type {
  DeliveryOrderRecord,
  OrderDeliveryStatus,
  PaymentReceiptRecord,
  PlayerIdentityRecord,
} from "./topup-system";

const app =
  getApps().length > 0
    ? getApp()
    : initializeApp({
        ...firebaseConfig,
        authDomain: resolveInitialAuthDomain(),
      });

function createFirestoreDb(): Firestore {
  if (typeof window === "undefined" || typeof initializeFirestore !== "function") {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId,
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreDb();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

export async function getFirebaseStorage() {
  const { getStorage } = await import("firebase/storage");
  return getStorage(app);
}

export async function uploadMemberStorageFile(params: {
  uid: string;
  file: File;
  folder?: "avatars" | "documents";
}): Promise<string> {
  const { getDownloadURL, ref, uploadBytes } = await import("firebase/storage");
  const storage = await getFirebaseStorage();
  const safeName = params.file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || "upload";
  const prefix = params.folder === "documents" ? "doc" : "avatar";
  const storageRef = ref(storage, `users/${params.uid}/${prefix}_${Date.now()}_${safeName}`);
  await uploadBytes(storageRef, params.file, {
    contentType: params.file.type || "application/octet-stream",
  });
  return await getDownloadURL(storageRef);
}

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null | undefined;
    email?: string | null | undefined;
    emailVerified?: boolean | null | undefined;
    isAnonymous?: boolean | null | undefined;
    tenantId?: string | null | undefined;
    providerInfo?: {
      providerId?: string | null | undefined;
      email?: string | null | undefined;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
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
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function isUnavailableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error ? String((error as { code: unknown }).code) : "";
  const message = error instanceof Error ? error.message : String(error);
  return (
    code === "unavailable" ||
    message.includes("client is offline") ||
    message.includes("Could not reach Cloud Firestore backend")
  );
}

type FirestoreRestValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { nullValue: null }
  | { arrayValue: { values?: FirestoreRestValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreRestValue> } };

function decodeRestValue(value: FirestoreRestValue): unknown {
  if ("stringValue" in value) return value.stringValue;
  if ("timestampValue" in value) return value.timestampValue;
  if ("booleanValue" in value) return value.booleanValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return value.doubleValue;
  if ("nullValue" in value) return null;
  if ("arrayValue" in value) return (value.arrayValue.values ?? []).map(decodeRestValue);
  if ("mapValue" in value) {
    const out: Record<string, unknown> = {};
    for (const [k, child] of Object.entries(value.mapValue.fields ?? {})) {
      out[k] = decodeRestValue(child);
    }
    return out;
  }
  return undefined;
}

function decodeRestFields<T extends Record<string, unknown>>(
  fields?: Record<string, FirestoreRestValue>,
): T {
  const out: Record<string, unknown> = {};
  if (!fields) return out as T;
  for (const [key, value] of Object.entries(fields)) {
    out[key] = decodeRestValue(value);
  }
  return out as T;
}

function firestoreRestDocumentsBase(): string {
  const databaseId = firebaseConfig.firestoreDatabaseId || "(default)";
  return `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${databaseId}/documents`;
}

async function getRestAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  const currentUser = auth.currentUser;
  if (currentUser && typeof currentUser.getIdToken === "function") {
    try {
      const token = await currentUser.getIdToken();
      if (token) headers["Authorization"] = `Bearer ${token}`;
    } catch {
      // Proceed without token for public queries (e.g., published events).
    }
  }
  return headers;
}

async function restGetDoc<T extends Record<string, unknown>>(
  collectionName: string,
  docId: string,
  path: string,
): Promise<T | null> {
  const url = `${firestoreRestDocumentsBase()}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
  const headers = await getRestAuthHeaders();
  const res = await fetch(url, { headers });
  if (res.status === 404) return null;
  if (res.status === 403) {
    if (!auth?.currentUser) return null;
    handleFirestoreError(
      new Error("Missing or insufficient permissions."),
      OperationType.GET,
      path,
    );
  }
  if (!res.ok) {
    throw new Error(`Firestore request failed (${res.status}).`);
  }
  const body = (await res.json()) as { fields?: Record<string, FirestoreRestValue> };
  return decodeRestFields<T>(body.fields);
}

async function restRunQuery<T extends Record<string, unknown>>(
  collectionName: string,
  fieldPath: string,
  value: string | boolean,
  path: string,
): Promise<Array<T & { id: string }>> {
  const url = `${firestoreRestDocumentsBase()}:runQuery?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
  const headers = {
    ...(await getRestAuthHeaders()),
    "Content-Type": "application/json",
  };
  const restVal = typeof value === "boolean" ? { booleanValue: value } : { stringValue: value };
  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collectionName }],
        where: {
          fieldFilter: {
            field: { fieldPath },
            op: "EQUAL",
            value: restVal,
          },
        },
      },
    }),
  });
  if (res.status === 403) {
    if (!auth?.currentUser) return [];
    handleFirestoreError(
      new Error("Missing or insufficient permissions."),
      OperationType.LIST,
      path,
    );
  }
  if (!res.ok) {
    throw new Error(`Firestore query failed (${res.status}).`);
  }
  const rows = (await res.json()) as Array<{
    document?: { name?: string; fields?: Record<string, FirestoreRestValue> };
  }>;
  return rows
    .filter((row) => Boolean(row.document?.fields))
    .map((row) => {
      const fullName = row.document?.name ?? "";
      const id = fullName.split("/").pop() ?? "";
      return { id, ...decodeRestFields<T>(row.document?.fields) };
    });
}

async function restListDocs<T extends Record<string, unknown>>(
  collectionName: string,
  path: string,
): Promise<Array<T & { id: string }>> {
  const url = `${firestoreRestDocumentsBase()}/${encodeURIComponent(collectionName)}?pageSize=100&key=${encodeURIComponent(firebaseConfig.apiKey)}`;
  const headers = await getRestAuthHeaders();
  const res = await fetch(url, { headers });
  if (res.status === 404) return [];
  if (res.status === 403) {
    if (!auth?.currentUser) return [];
    handleFirestoreError(
      new Error("Missing or insufficient permissions."),
      OperationType.LIST,
      path,
    );
  }
  if (!res.ok) {
    throw new Error(`Firestore list failed (${res.status}).`);
  }
  const body = (await res.json()) as {
    documents?: Array<{ name?: string; fields?: Record<string, FirestoreRestValue> }>;
  };
  return (body.documents ?? [])
    .filter((docItem) => Boolean(docItem.fields))
    .map((docItem) => {
      const fullName = docItem.name ?? "";
      const id = fullName.split("/").pop() ?? "";
      return { id, ...decodeRestFields<T>(docItem.fields) };
    });
}

async function testConnection() {
  if (typeof window === "undefined") return;
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      try {
        const res = await fetch(
          `${firestoreRestDocumentsBase()}/test/connection?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
        );
        if (res.ok || res.status === 403 || res.status === 404) {
          return;
        }
      } catch {
        // Fall through when Firestore REST endpoint is also unreachable.
      }
      console.error("Please check your Firebase configuration.");
    }
  }
}
void testConnection();

export type MemberBadgeGrantDoc = {
  badgeId: string;
  awardedAt: string;
  awardedBy?: string;
  reason?: string;
};

export type ProfileBannerTheme =
  "coastal_skyline" | "chopper_ops" | "penthouse_garage" | "vip_vault" | "sunset_metro";

export type UserProfileDoc = {
  uid: string;
  email: string;
  fullName?: string;
  avatarUrl?: string;
  aboutMe?: string;
  bannerTheme?: ProfileBannerTheme;
  role?: string;
  awardedBadges?: MemberBadgeGrantDoc[];
  createdAt: Timestamp | string;
  updatedAt: Timestamp | string;
};

export type CommunityEventDoc = {
  id: string;
  title: string;
  description: string;
  startsAt: string;
  location?: string;
  published: boolean;
  createdBy: string;
  createdAt: Timestamp | string;
  updatedAt: Timestamp | string;
};

export type MemberApplicationDoc = {
  id: string;
  userId: string;
  characterName: string;
  discordHandle: string;
  backstory: string;
  status: "pending" | "approved" | "rejected";
  createdAt: Timestamp | string;
  updatedAt: Timestamp | string;
};

export type BotSyncStatus = "not_configured" | "synced" | "not_found" | "error";

export type DiscordConnectionDoc = {
  userId: string;
  discordUserId: string;
  freeCityPlayerId?: string;
  username: string;
  globalName?: string;
  avatarUrl?: string;
  guildStatus: "unknown" | "member" | "not_member" | "reconnect_required";
  guildPending: boolean;
  roleIds?: string[];
  roles?: string[];
  level?: number;
  xp?: number;
  messageCount?: number;
  vipStatus?: string;
  premiumActive?: boolean;
  premiumTier?: string;
  premiumExpiresAt?: string;
  aiAccessEnabled?: boolean;
  aiAccessTier?: string;
  guildJoinedAt?: string;
  guildCheckedAt?: Timestamp | string;
  botSyncedAt?: Timestamp | string;
  botSyncStatus?: BotSyncStatus;
  connectedAt: Timestamp | string;
  updatedAt: Timestamp | string;
};

export type PaymentTransactionDoc = {
  id: string;
  reference: string;
  userId: string;
  discordUserId?: string;
  freeCityPlayerId?: string;
  inGameAccountId?: string;
  orderId?: string;
  receiptId?: string;
  email: string;
  packageId: string;
  packageName: string;
  catalogType?: "fc_topup" | "vip_subscription";
  vipAction?: "subscribe" | "renew" | "upgrade";
  fcAmount: number;
  amountMinor: number;
  currency: "NGN" | "GHS" | "KES" | "ZAR" | "USD";
  playerIdentifier: string;
  paymentMethod:
    "paystack_google_pay" | "paystack_card_bank" | "paystack_all" | "paystack_ussd_mobile";
  provider: "paystack";
  providerChannel?: string;
  status: "pending" | "successful" | "failed" | "refunded";
  deliveryStatus: "pending_verification" | "awaiting_game_ledger" | "delivered" | "not_applicable";
  orderDeliveryStatus?: OrderDeliveryStatus;
  deliveryDeadline?: Timestamp | string;
  deliveredAt?: Timestamp | string;
  refundedAt?: Timestamp | string;
  createdAt: Timestamp | string;
  updatedAt: Timestamp | string;
  verifiedAt?: Timestamp | string;
};

const envOwnerUid = (
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.[
    "VITE_FREE_CITY_OWNER_UID"
  ] ?? ""
).trim();
const envOwnerEmail = (
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.[
    "VITE_FREE_CITY_OWNER_EMAIL"
  ] ?? ""
)
  .trim()
  .toLowerCase();

export const OWNER_UID = envOwnerUid;
export const ADMIN_EMAIL = envOwnerEmail || "freecity354@gmail.com";
export const OWNER_EMAIL = ADMIN_EMAIL;

export function isDesignatedOwnerUser(
  user: Pick<User, "uid" | "email" | "emailVerified"> | null | undefined,
): boolean {
  if (!user || user.emailVerified !== true) return false;
  if (user.email?.trim().toLowerCase() !== OWNER_EMAIL) return false;
  if (OWNER_UID) {
    return user.uid?.trim() === OWNER_UID;
  }
  return Boolean(user.uid?.trim());
}

export function isAdminUser(
  user: Pick<User, "uid" | "email" | "emailVerified"> | null | undefined,
  profile?: Pick<UserProfileDoc, "role"> | null,
): boolean {
  if (!user || user.emailVerified !== true) return false;
  if (isDesignatedOwnerUser(user)) return true;
  return profile?.role === "administrator";
}

export function formatFirestoreDate(value: unknown): string {
  if (!value) return "—";
  if (value instanceof Timestamp) {
    return value
      .toDate()
      .toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
  }
  if (
    typeof value === "object" &&
    value !== null &&
    "toDate" in value &&
    typeof (value as { toDate: unknown }).toDate === "function"
  ) {
    return (value as { toDate: () => Date })
      .toDate()
      .toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
  }
  if (typeof value === "string") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString(undefined, {
        year: "numeric",
        month: "long",
        day: "numeric",
      });
    }
  }
  return "—";
}

function toMillis(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (
    typeof value === "object" &&
    value !== null &&
    "toMillis" in value &&
    typeof (value as { toMillis: unknown }).toMillis === "function"
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? 0 : ms;
  }
  return 0;
}

export type ServerBootstrapResponse = {
  ok: boolean;
  uid?: string;
  firestoreAdminConfigured?: boolean;
  profilePersisted?: boolean;
  identityPersisted?: boolean;
  freeCityPlayerId?: string;
  isPermanent?: boolean;
};

export async function bootstrapMemberAccountOnServer(
  user: User,
  overrides?: { fullName?: string; avatarUrl?: string },
): Promise<ServerBootstrapResponse | null> {
  if (typeof window === "undefined") return null;
  if (!user || typeof user.getIdToken !== "function") return null;
  try {
    const idToken = await user.getIdToken();
    if (!idToken) return null;
    const fullName = overrides?.fullName?.trim() || user.displayName?.trim() || undefined;
    const avatarUrl = overrides?.avatarUrl?.trim() || user.photoURL?.trim() || undefined;
    const res = await fetch("/api/auth/bootstrap", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...(fullName ? { fullName } : {}),
        ...(avatarUrl ? { avatarUrl } : {}),
      }),
    });
    if (!res.ok) return null;
    return (await res.json()) as ServerBootstrapResponse;
  } catch {
    return null;
  }
}

export async function syncUserProfile(user: User): Promise<void> {
  if (!user.email) return;

  // Always request server-side profile & Player UID bootstrap if signed in (safe for unverified email signups too).
  void bootstrapMemberAccountOnServer(user);

  if (!user.emailVerified) return;
  const path = `users/${user.uid}`;
  const ref = doc(db, "users", user.uid);

  const fullName = user.displayName?.trim().slice(0, 120);
  const avatarUrl = user.photoURL?.trim().slice(0, 1000);
  const email = user.email.trim().slice(0, 254);

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email,
        role: "citizen",
        awardedBadges: [
          {
            badgeId: "citizen",
            awardedAt: new Date().toISOString(),
            awardedBy: "system",
            reason: "Default Free City registration badge",
          },
        ],
        ...(fullName ? { fullName } : {}),
        ...(avatarUrl ? { avatarUrl } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData =
        typeof existing.data === "function"
          ? (existing.data() as Partial<UserProfileDoc> | undefined)
          : undefined;
      await updateDoc(ref, {
        email,
        ...(!existingData?.fullName && fullName ? { fullName } : {}),
        ...(!existingData?.avatarUrl && avatarUrl ? { avatarUrl } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    if (isUnavailableError(error)) {
      return;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateMemberCustomProfile(
  uid: string,
  input: {
    fullName: string;
    aboutMe: string;
    bannerTheme: ProfileBannerTheme;
  },
): Promise<void> {
  const path = `users/${uid}`;
  const fullName = input.fullName.trim().slice(0, 120);
  const aboutMe = input.aboutMe.trim().slice(0, 400);
  const bannerTheme = input.bannerTheme;

  if (fullName.length < 2) {
    throw new Error("Display name must be at least 2 characters.");
  }

  try {
    await updateDoc(doc(db, "users", uid), {
      fullName,
      aboutMe,
      bannerTheme,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

async function getSignedInAuthUser(): Promise<User | null> {
  if (typeof auth?.authStateReady === "function") {
    await auth.authStateReady();
  }
  return auth?.currentUser ?? null;
}

export async function fetchUserProfile(uid: string): Promise<UserProfileDoc | null> {
  const path = `users/${uid}`;
  const currentUser = await getSignedInAuthUser();
  if (!currentUser) return null;
  try {
    const snap = await getDoc(doc(db, "users", uid));
    return snap.exists() ? (snap.data() as UserProfileDoc) : null;
  } catch (error) {
    if (!auth?.currentUser) return null;
    if (isUnavailableError(error)) {
      return await restGetDoc<UserProfileDoc>("users", uid, path);
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchDiscordConnection(uid: string): Promise<DiscordConnectionDoc | null> {
  const path = `discordConnections/${uid}`;
  const currentUser = await getSignedInAuthUser();
  if (!currentUser) return null;
  try {
    const snap = await getDoc(doc(db, "discordConnections", uid));
    return snap.exists() ? (snap.data() as DiscordConnectionDoc) : null;
  } catch (error) {
    if (!auth?.currentUser) return null;
    if (isUnavailableError(error)) {
      return await restGetDoc<DiscordConnectionDoc>("discordConnections", uid, path);
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchPublishedEvents(): Promise<CommunityEventDoc[]> {
  const path = "events";
  try {
    const q = query(collection(db, "events"), where("published", "==", true));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<CommunityEventDoc, "id">) }))
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  } catch (error) {
    if (isUnavailableError(error)) {
      const items = await restRunQuery<Omit<CommunityEventDoc, "id">>(
        "events",
        "published",
        true,
        path,
      );
      return items.sort((a, b) => String(a.startsAt ?? "").localeCompare(String(b.startsAt ?? "")));
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function publishCommunityEvent(
  uid: string,
  input: { title: string; description: string; startsAt: string; location?: string },
): Promise<string> {
  const path = "events";
  const title = input.title.trim().slice(0, 140);
  const description = input.description.trim().slice(0, 2000);
  const startsAt = input.startsAt.trim().slice(0, 64);
  const location = input.location?.trim().slice(0, 160);

  if (title.length < 2) throw new Error("Event title must be at least 2 characters.");
  if (description.length < 5) throw new Error("Event description must be at least 5 characters.");
  if (startsAt.length < 4) throw new Error("Please enter an event date/time.");

  try {
    const docRef = await addDoc(collection(db, "events"), {
      title,
      description,
      startsAt,
      ...(location ? { location } : {}),
      published: true,
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchMemberApplications(uid: string): Promise<MemberApplicationDoc[]> {
  const path = "applications";
  const currentUser = await getSignedInAuthUser();
  if (!currentUser) return [];
  try {
    const q = query(collection(db, "applications"), where("userId", "==", uid));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<MemberApplicationDoc, "id">) }))
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (error) {
    if (!auth?.currentUser) return [];
    if (isUnavailableError(error)) {
      const items = await restRunQuery<Omit<MemberApplicationDoc, "id">>(
        "applications",
        "userId",
        uid,
        path,
      );
      return items.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function submitMemberApplication(
  uid: string,
  input: { characterName: string; discordHandle: string; backstory: string },
): Promise<string> {
  const path = "applications";
  const characterName = input.characterName.trim().slice(0, 80);
  const discordHandle = input.discordHandle.trim().slice(0, 80);
  const backstory = input.backstory.trim().slice(0, 2000);

  if (characterName.length < 2) throw new Error("Character name must be at least 2 characters.");
  if (discordHandle.length < 2) throw new Error("Discord handle must be at least 2 characters.");
  if (backstory.length < 20) throw new Error("Character backstory must be at least 20 characters.");

  try {
    const docRef = await addDoc(collection(db, "applications"), {
      userId: uid,
      characterName,
      discordHandle,
      backstory,
      status: "pending",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchMemberPaymentTransactions(
  uid: string,
): Promise<PaymentTransactionDoc[]> {
  const path = "paymentTransactions";
  const currentUser = await getSignedInAuthUser();
  if (!currentUser) return [];
  try {
    const q = query(collection(db, "paymentTransactions"), where("userId", "==", uid));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentTransactionDoc, "id">) }))
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (error) {
    if (!auth?.currentUser) return [];
    if (isUnavailableError(error)) {
      const items = await restRunQuery<Omit<PaymentTransactionDoc, "id">>(
        "paymentTransactions",
        "userId",
        uid,
        path,
      );
      return items.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllUserProfilesForAdmin(): Promise<UserProfileDoc[]> {
  const path = "users";
  try {
    const snap = await getDocs(collection(db, "users"));
    return snap.docs.map((d) => ({ ...(d.data() as UserProfileDoc), uid: d.id }));
  } catch (error) {
    if (isUnavailableError(error)) {
      const items = await restListDocs<UserProfileDoc>("users", path);
      return items.map((item) => ({ ...item, uid: item.uid || item.id }));
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateMemberRoleAndBadgesClient(
  targetUid: string,
  payload: { role: string; awardedBadges: MemberBadgeGrantDoc[] },
): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, "users", targetUid), {
      role: payload.role,
      awardedBadges: payload.awardedBadges,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchMemberPlayerIdentity(uid: string): Promise<PlayerIdentityRecord | null> {
  const path = `playerIdentities/${uid}`;
  try {
    const snap = await getDoc(doc(db, "playerIdentities", uid));
    return snap.exists() ? (snap.data() as PlayerIdentityRecord) : null;
  } catch (error) {
    if (isUnavailableError(error)) {
      return await restGetDoc<PlayerIdentityRecord>("playerIdentities", uid, path);
    }
    return null;
  }
}

export async function fetchMemberDeliveryOrders(uid: string): Promise<DeliveryOrderRecord[]> {
  const path = "deliveryOrders";
  try {
    const q = query(collection(db, "deliveryOrders"), where("userId", "==", uid));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...(d.data() as DeliveryOrderRecord), orderId: d.id }))
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (error) {
    if (isUnavailableError(error)) {
      const items = await restRunQuery<DeliveryOrderRecord>("deliveryOrders", "userId", uid, path);
      return items
        .map((item) => ({ ...item, orderId: item.orderId || item.id }))
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
    }
    return [];
  }
}

export async function fetchMemberPaymentReceipts(uid: string): Promise<PaymentReceiptRecord[]> {
  const path = "paymentReceipts";
  try {
    const q = query(collection(db, "paymentReceipts"), where("userId", "==", uid));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...(d.data() as PaymentReceiptRecord), paymentReference: d.id }))
      .sort((a, b) => toMillis(b.issuedAt) - toMillis(a.issuedAt));
  } catch (error) {
    if (isUnavailableError(error)) {
      const items = await restRunQuery<PaymentReceiptRecord>(
        "paymentReceipts",
        "userId",
        uid,
        path,
      );
      return items
        .map((item) => ({ ...item, paymentReference: item.paymentReference || item.id }))
        .sort((a, b) => toMillis(b.issuedAt) - toMillis(a.issuedAt));
    }
    return [];
  }
}
