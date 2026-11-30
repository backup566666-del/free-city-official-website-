import type { Auth } from "firebase/auth";
import firebaseConfig from "../../firebase-applet-config.json";

export const DEFAULT_FIREBASE_AUTH_DOMAIN = firebaseConfig.authDomain;
const SAME_ORIGIN_PROXY_STORAGE_KEY = "fc_use_same_origin_auth_proxy";

function readConfiguredEnvAuthDomain(): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const raw = env?.["VITE_FIREBASE_AUTH_DOMAIN"]?.trim();
  return raw || "";
}

export function resolveInitialAuthDomain(): string {
  const configured = readConfiguredEnvAuthDomain();
  if (configured) {
    return configured.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  }
  if (typeof window !== "undefined") {
    try {
      if (
        window.sessionStorage.getItem(SAME_ORIGIN_PROXY_STORAGE_KEY) === "1" &&
        window.location.host
      ) {
        return window.location.host;
      }
    } catch {
      // Ignore storage access errors in restricted frames.
    }
  }
  return DEFAULT_FIREBASE_AUTH_DOMAIN;
}

export function isSameOriginAuthProxyActive(auth: Pick<Auth, "config">): boolean {
  if (typeof window === "undefined") return false;
  const activeDomain = auth?.config?.authDomain;
  if (activeDomain && window.location.host && activeDomain === window.location.host) {
    return true;
  }
  try {
    return window.sessionStorage.getItem(SAME_ORIGIN_PROXY_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setSameOriginAuthProxyActive(auth: Pick<Auth, "config">, enabled: boolean): string {
  const nextDomain =
    enabled && typeof window !== "undefined" && window.location.host
      ? window.location.host
      : readConfiguredEnvAuthDomain() || DEFAULT_FIREBASE_AUTH_DOMAIN;

  if (typeof window !== "undefined") {
    try {
      if (enabled) {
        window.sessionStorage.setItem(SAME_ORIGIN_PROXY_STORAGE_KEY, "1");
      } else {
        window.sessionStorage.removeItem(SAME_ORIGIN_PROXY_STORAGE_KEY);
      }
    } catch {
      // Ignore storage access errors.
    }
  }

  if (auth?.config && typeof auth.config === "object") {
    (auth.config as { authDomain?: string }).authDomain = nextDomain;
  }
  return nextDomain;
}

export function syncAuthDomainOnLoad(auth: Pick<Auth, "config">): string {
  const target = resolveInitialAuthDomain();
  if (auth?.config && typeof auth.config === "object") {
    (auth.config as { authDomain?: string }).authDomain = target;
  }
  return target;
}

export async function probeDefaultFirebaseAuthReachable(): Promise<boolean> {
  if (typeof window === "undefined" || typeof fetch !== "function") return true;
  if (/jsdom/i.test(window.navigator?.userAgent ?? "")) return true;
  try {
    await fetch(`https://${DEFAULT_FIREBASE_AUTH_DOMAIN}/__/auth/handler`, {
      mode: "no-cors",
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    return true;
  } catch {
    return false;
  }
}
