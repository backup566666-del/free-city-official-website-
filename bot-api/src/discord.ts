const DISCORD_API = "https://discord.com/api/v10";

export type DiscordBotEnrichment = {
  inGuild: boolean;
  username?: string;
  globalName?: string;
  avatarUrl?: string;
  roleIds: string[];
  roles: string[];
};

export type DiscordDmEmbedField = {
  name: string;
  value: string;
  inline?: boolean;
};

export type DiscordDmEmbed = {
  title?: string;
  description?: string;
  color?: number;
  fields?: DiscordDmEmbedField[];
  footer?: { text: string };
  timestamp?: string;
};

export type DiscordDmSendInput = {
  discordUserId: string;
  content?: string;
  embeds?: DiscordDmEmbed[];
};

export type DiscordDmSendResult =
  | { ok: true; status: "sent"; messageId?: string }
  | { ok: false; status: "not_configured" | "dm_disabled" | "error"; message: string };

export interface DiscordGuildLookup {
  isConfigured(): boolean;
  fetchMember(discordUserId: string): Promise<DiscordBotEnrichment | null>;
  sendDirectMessage?: (input: DiscordDmSendInput) => Promise<DiscordDmSendResult>;
}

function discordAvatarUrl(discordUserId: string, avatarHash: string | null | undefined): string {
  if (avatarHash) {
    const ext = avatarHash.startsWith("a_") ? "gif" : "png";
    return `https://cdn.discordapp.com/avatars/${discordUserId}/${avatarHash}.${ext}?size=128`;
  }
  let index = 0;
  try {
    index = Number((BigInt(discordUserId) >> 22n) % 6n);
  } catch {
    index = 0;
  }
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

export function createDiscordGuildLookup(): DiscordGuildLookup {
  const token = (process.env["DISCORD_BOT_TOKEN"] ?? "").trim();
  const guildId = (process.env["DISCORD_GUILD_ID"] ?? "").trim();

  let cachedRoles: { map: Map<string, string>; expiresAtMs: number } | null = null;

  async function getGuildRoleNames(): Promise<Map<string, string>> {
    if (cachedRoles && cachedRoles.expiresAtMs > Date.now()) {
      return cachedRoles.map;
    }
    const res = await fetch(`${DISCORD_API}/guilds/${encodeURIComponent(guildId)}/roles`, {
      headers: { Authorization: `Bot ${token}` },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      return cachedRoles?.map ?? new Map<string, string>();
    }
    const list = (await res.json()) as Array<{ id?: string; name?: string }>;
    const map = new Map<string, string>();
    for (const role of list) {
      if (
        typeof role.id === "string" &&
        typeof role.name === "string" &&
        role.name !== "@everyone"
      ) {
        map.set(role.id, role.name);
      }
    }
    cachedRoles = { map, expiresAtMs: Date.now() + 5 * 60_000 };
    return map;
  }

  return {
    isConfigured() {
      return Boolean(token && guildId);
    },
    async fetchMember(discordUserId: string): Promise<DiscordBotEnrichment | null> {
      if (!token || !guildId) return null;

      const res = await fetch(
        `${DISCORD_API}/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(discordUserId)}`,
        {
          headers: { Authorization: `Bot ${token}` },
          signal: AbortSignal.timeout(6000),
        },
      );

      if (res.status === 404) {
        return { inGuild: false, roleIds: [], roles: [] };
      }
      if (!res.ok) {
        return null;
      }

      const body = (await res.json()) as {
        roles?: unknown;
        nick?: string | null;
        user?: {
          id?: string;
          username?: string;
          global_name?: string | null;
          avatar?: string | null;
        };
      };

      const roleIds = Array.isArray(body.roles)
        ? body.roles.filter((r): r is string => typeof r === "string")
        : [];
      const roleMap = await getGuildRoleNames();
      const roles = roleIds
        .map((id) => roleMap.get(id))
        .filter((name): name is string => Boolean(name));

      const username = body.user?.username;
      const globalName = body.nick ?? body.user?.global_name ?? undefined;
      const avatarUrl = discordAvatarUrl(discordUserId, body.user?.avatar);

      return {
        inGuild: true,
        ...(username ? { username } : {}),
        ...(globalName ? { globalName } : {}),
        avatarUrl,
        roleIds,
        roles,
      };
    },
    async sendDirectMessage(input: DiscordDmSendInput): Promise<DiscordDmSendResult> {
      if (!token) {
        return {
          ok: false,
          status: "not_configured",
          message: "DISCORD_BOT_TOKEN is not configured on bot-api.",
        };
      }

      try {
        const channelRes = await fetch(`${DISCORD_API}/users/@me/channels`, {
          method: "POST",
          headers: {
            Authorization: `Bot ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ recipient_id: input.discordUserId }),
          signal: AbortSignal.timeout(6000),
        });

        const channelText = await channelRes.text();
        let channelJson: { id?: string; code?: number; message?: string } = {};
        try {
          channelJson = channelText ? (JSON.parse(channelText) as typeof channelJson) : {};
        } catch {
          channelJson = {};
        }

        if (!channelRes.ok || !channelJson.id) {
          if (channelJson.code === 50007 || channelRes.status === 403) {
            return {
              ok: false,
              status: "dm_disabled",
              message: "User has Discord Direct Messages disabled for this server.",
            };
          }
          return {
            ok: false,
            status: "error",
            message:
              channelJson.message || `Discord DM channel creation failed (${channelRes.status}).`,
          };
        }

        const messageRes = await fetch(
          `${DISCORD_API}/channels/${encodeURIComponent(channelJson.id)}/messages`,
          {
            method: "POST",
            headers: {
              Authorization: `Bot ${token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              ...(input.content ? { content: input.content } : {}),
              ...(input.embeds && input.embeds.length > 0 ? { embeds: input.embeds } : {}),
            }),
            signal: AbortSignal.timeout(6000),
          },
        );

        const messageText = await messageRes.text();
        let messageJson: { id?: string; code?: number; message?: string } = {};
        try {
          messageJson = messageText ? (JSON.parse(messageText) as typeof messageJson) : {};
        } catch {
          messageJson = {};
        }

        if (!messageRes.ok) {
          if (messageJson.code === 50007 || messageRes.status === 403) {
            return {
              ok: false,
              status: "dm_disabled",
              message: "Cannot send messages to this user (DMs closed or blocked).",
            };
          }
          return {
            ok: false,
            status: "error",
            message:
              messageJson.message || `Discord DM message send failed (${messageRes.status}).`,
          };
        }

        return {
          ok: true,
          status: "sent",
          ...(messageJson.id ? { messageId: messageJson.id } : {}),
        };
      } catch (err) {
        return {
          ok: false,
          status: "error",
          message: err instanceof Error ? err.message : "Failed to reach Discord REST API.",
        };
      }
    },
  };
}
