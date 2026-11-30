// Client-side RBAC session query helper for Member, Administrator, and Project Team routing.
import type { User } from "firebase/auth";
import type { CallerRbacContext } from "./rbac";

export type RbacMeResponse = {
  ok: true;
  rbac: CallerRbacContext;
};

export async function fetchRbacMe(user: User): Promise<CallerRbacContext> {
  const token = await user.getIdToken();
  const res = await fetch("/api/rbac/me", {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || `Failed to verify account access (${res.status}).`);
  }
  const body = (await res.json()) as RbacMeResponse;
  return body.rbac;
}
