import { useQuery } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import {
  bootstrapMemberAccountOnServer,
  fetchUserProfile,
  syncUserProfile,
  type UserProfileDoc,
} from "@/lib/firebase";

export function profileInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function useMemberProfile(user: User) {
  return useQuery<UserProfileDoc>({
    queryKey: ["profile", user.uid, user.emailVerified],
    queryFn: async () => {
      if (!user.emailVerified) {
        await bootstrapMemberAccountOnServer(user);
        return {
          uid: user.uid,
          email: user.email ?? "",
          ...(user.displayName ? { fullName: user.displayName } : {}),
          ...(user.photoURL ? { avatarUrl: user.photoURL } : {}),
          createdAt: user.metadata.creationTime ?? "",
          updatedAt: user.metadata.lastSignInTime ?? "",
        };
      }
      let profile = await fetchUserProfile(user.uid);
      if (!profile) {
        await Promise.all([syncUserProfile(user), bootstrapMemberAccountOnServer(user)]);
        profile = await fetchUserProfile(user.uid);
      }
      return (
        profile ?? {
          uid: user.uid,
          email: user.email ?? "",
          ...(user.displayName ? { fullName: user.displayName } : {}),
          ...(user.photoURL ? { avatarUrl: user.photoURL } : {}),
          createdAt: user.metadata.creationTime ?? "",
          updatedAt: user.metadata.lastSignInTime ?? "",
        }
      );
    },
  });
}
