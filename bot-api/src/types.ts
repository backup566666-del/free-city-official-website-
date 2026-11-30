export type PremiumInfo = {
  active: boolean;
  tier?: string;
  expiresAt?: string;
};

export type AiAccessInfo = {
  enabled: boolean;
  tier?: string;
};

export type BotMemberRecord = {
  discordUserId: string;
  inGuild?: boolean;
  username?: string;
  globalName?: string;
  avatarUrl?: string;
  roles: string[];
  roleIds: string[];
  xp?: number;
  level?: number;
  messageCount?: number;
  vipStatus?: string;
  premiumActive?: boolean;
  premiumTier?: string;
  premiumExpiresAt?: string;
  aiAccessEnabled?: boolean;
  aiAccessTier?: string;
  updatedAt?: string;
};

export type MemberApiResponse = {
  discordUserId: string;
  inGuild?: boolean;
  username?: string;
  globalName?: string;
  avatarUrl?: string;
  roles: string[];
  roleIds: string[];
  xp?: number;
  level?: number;
  messageCount?: number;
  vipStatus?: string;
  premium?: PremiumInfo;
  aiAccess?: AiAccessInfo;
  updatedAt?: string;
};

export interface MemberStore {
  projectId: string;
  databaseId: string;
  ping(): Promise<void>;
  getMember(discordUserId: string): Promise<BotMemberRecord | null>;
  upsertMember(discordUserId: string, record: Partial<BotMemberRecord>): Promise<BotMemberRecord>;
}
