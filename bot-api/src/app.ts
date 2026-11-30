import { createHash, timingSafeEqual } from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import type { DiscordDmEmbed, DiscordDmSendInput, DiscordGuildLookup } from "./discord.js";
import type { BotMemberRecord, MemberApiResponse, MemberStore } from "./types.js";

const DISCORD_ID_PATTERN = /^\d{15,25}$/;

function sha256Digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function keysMatch(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  return timingSafeEqual(sha256Digest(provided), sha256Digest(expected));
}

function extractApiKey(req: Request): string {
  const headerVal = req.header("x-api-key");
  return typeof headerVal === "string" ? headerVal.trim() : "";
}

function mergeMemberResponse(
  discordUserId: string,
  stored: BotMemberRecord | null,
  liveDiscord: Awaited<ReturnType<DiscordGuildLookup["fetchMember"]>>,
): MemberApiResponse {
  const inGuild = liveDiscord?.inGuild ?? stored?.inGuild;
  const username = liveDiscord?.username ?? stored?.username;
  const globalName = liveDiscord?.globalName ?? stored?.globalName;
  const avatarUrl = liveDiscord?.avatarUrl ?? stored?.avatarUrl;

  const roleIds =
    liveDiscord && liveDiscord.roleIds.length > 0 ? liveDiscord.roleIds : (stored?.roleIds ?? []);
  const roles =
    liveDiscord && liveDiscord.roles.length > 0 ? liveDiscord.roles : (stored?.roles ?? []);

  const premium =
    stored?.premiumActive !== undefined || stored?.premiumTier || stored?.premiumExpiresAt
      ? {
          active: stored?.premiumActive === true,
          ...(stored?.premiumTier ? { tier: stored.premiumTier } : {}),
          ...(stored?.premiumExpiresAt ? { expiresAt: stored.premiumExpiresAt } : {}),
        }
      : undefined;

  const aiAccess =
    stored?.aiAccessEnabled !== undefined || stored?.aiAccessTier
      ? {
          enabled: stored?.aiAccessEnabled === true,
          ...(stored?.aiAccessTier ? { tier: stored.aiAccessTier } : {}),
        }
      : undefined;

  return {
    discordUserId,
    ...(inGuild !== undefined ? { inGuild } : {}),
    ...(username ? { username } : {}),
    ...(globalName ? { globalName } : {}),
    ...(avatarUrl ? { avatarUrl } : {}),
    roles,
    roleIds,
    ...(stored?.xp !== undefined ? { xp: stored.xp } : {}),
    ...(stored?.level !== undefined ? { level: stored.level } : {}),
    ...(stored?.messageCount !== undefined ? { messageCount: stored.messageCount } : {}),
    ...(stored?.vipStatus ? { vipStatus: stored.vipStatus } : {}),
    ...(premium ? { premium } : {}),
    ...(aiAccess ? { aiAccess } : {}),
    ...(stored?.updatedAt ? { updatedAt: stored.updatedAt } : {}),
  };
}

function sanitizeSyncBody(body: unknown): Partial<BotMemberRecord> | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const raw = body as Record<string, unknown>;
  const update: Partial<BotMemberRecord> = {};

  if (typeof raw["inGuild"] === "boolean") update.inGuild = raw["inGuild"];
  if (typeof raw["username"] === "string" && raw["username"].trim()) {
    update.username = raw["username"].trim().slice(0, 100);
  }
  if (typeof raw["globalName"] === "string" && raw["globalName"].trim()) {
    update.globalName = raw["globalName"].trim().slice(0, 100);
  }
  if (typeof raw["avatarUrl"] === "string" && raw["avatarUrl"].trim()) {
    update.avatarUrl = raw["avatarUrl"].trim().slice(0, 500);
  }
  if (Array.isArray(raw["roles"])) {
    update.roles = raw["roles"]
      .filter((r): r is string => typeof r === "string" && r.trim().length > 0)
      .map((r) => r.trim().slice(0, 100))
      .slice(0, 50);
  }
  if (Array.isArray(raw["roleIds"])) {
    update.roleIds = raw["roleIds"]
      .filter((r): r is string => typeof r === "string" && r.trim().length > 0)
      .map((r) => r.trim().slice(0, 64))
      .slice(0, 50);
  }
  if (typeof raw["xp"] === "number" && Number.isFinite(raw["xp"]) && raw["xp"] >= 0) {
    update.xp = raw["xp"];
  }
  if (typeof raw["level"] === "number" && Number.isFinite(raw["level"]) && raw["level"] >= 0) {
    update.level = raw["level"];
  }
  if (
    typeof raw["messageCount"] === "number" &&
    Number.isFinite(raw["messageCount"]) &&
    raw["messageCount"] >= 0
  ) {
    update.messageCount = raw["messageCount"];
  }
  if (typeof raw["vipStatus"] === "string" && raw["vipStatus"].trim()) {
    update.vipStatus = raw["vipStatus"].trim().slice(0, 100);
  }
  if (raw["premium"] && typeof raw["premium"] === "object" && !Array.isArray(raw["premium"])) {
    const prem = raw["premium"] as Record<string, unknown>;
    if (typeof prem["active"] === "boolean") update.premiumActive = prem["active"];
    if (typeof prem["tier"] === "string" && prem["tier"].trim()) {
      update.premiumTier = prem["tier"].trim().slice(0, 100);
    }
    if (typeof prem["expiresAt"] === "string" && prem["expiresAt"].trim()) {
      update.premiumExpiresAt = prem["expiresAt"].trim().slice(0, 64);
    }
  }
  if (typeof raw["premiumActive"] === "boolean") update.premiumActive = raw["premiumActive"];
  if (typeof raw["premiumTier"] === "string" && raw["premiumTier"].trim()) {
    update.premiumTier = raw["premiumTier"].trim().slice(0, 100);
  }
  if (typeof raw["premiumExpiresAt"] === "string" && raw["premiumExpiresAt"].trim()) {
    update.premiumExpiresAt = raw["premiumExpiresAt"].trim().slice(0, 64);
  }
  if (raw["aiAccess"] && typeof raw["aiAccess"] === "object" && !Array.isArray(raw["aiAccess"])) {
    const ai = raw["aiAccess"] as Record<string, unknown>;
    if (typeof ai["enabled"] === "boolean") update.aiAccessEnabled = ai["enabled"];
    if (typeof ai["tier"] === "string" && ai["tier"].trim()) {
      update.aiAccessTier = ai["tier"].trim().slice(0, 100);
    }
  }
  if (typeof raw["aiAccessEnabled"] === "boolean") update.aiAccessEnabled = raw["aiAccessEnabled"];
  if (typeof raw["aiAccessTier"] === "string" && raw["aiAccessTier"].trim()) {
    update.aiAccessTier = raw["aiAccessTier"].trim().slice(0, 100);
  }

  return update;
}

export function createBotApiApp(options: {
  store: MemberStore;
  discord?: DiscordGuildLookup;
  getExpectedApiKey?: () => string;
}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb" }));

  const getApiKey =
    options.getExpectedApiKey ?? (() => (process.env["FREE_CITY_BOT_API_KEY"] ?? "").trim());

  function requireApiKey(req: Request, res: Response, next: NextFunction) {
    const expected = getApiKey();
    if (!expected) {
      res.status(503).json({ error: "Server API key is not configured." });
      return;
    }

    const provided = extractApiKey(req);
    if (!provided || !keysMatch(provided, expected)) {
      res.status(401).json({ error: "Unauthorized: invalid or missing x-api-key header." });
      return;
    }
    next();
  }

  // Unauthenticated Cloud Run startup/liveness check
  app.get("/readyz", (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.status(200).json({ ok: true, service: "free-city-bot-api" });
  });

  // Authenticated health check verifying x-api-key and Firebase Firestore connectivity
  app.get("/health", requireApiKey, async (_req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      await options.store.ping();
      res.status(200).json({
        ok: true,
        service: "free-city-bot-api",
        firestore: {
          connected: true,
          projectId: options.store.projectId,
          databaseId: options.store.databaseId,
        },
        discordBotConfigured: options.discord?.isConfigured() ?? false,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      console.error("Firestore health probe failed:", err instanceof Error ? err.message : err);
      res.status(503).json({
        ok: false,
        service: "free-city-bot-api",
        error: "Firestore connectivity check failed.",
      });
    }
  });

  app.get("/api/members/:discordUserId", requireApiKey, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const discordUserId = String(req.params["discordUserId"] ?? "").trim();
    if (!DISCORD_ID_PATTERN.test(discordUserId)) {
      res.status(400).json({ error: "Invalid Discord user ID format." });
      return;
    }

    try {
      const [stored, liveDiscord] = await Promise.all([
        options.store.getMember(discordUserId),
        options.discord?.isConfigured()
          ? options.discord.fetchMember(discordUserId)
          : Promise.resolve(null),
      ]);

      if (!stored && (!liveDiscord || !liveDiscord.inGuild)) {
        res.status(404).json({ error: "Discord member record not found." });
        return;
      }

      res.status(200).json(mergeMemberResponse(discordUserId, stored, liveDiscord));
    } catch (err) {
      console.error("Member lookup error:", err instanceof Error ? err.message : err);
      res.status(500).json({ error: "Failed to load Discord member data." });
    }
  });

  // Allows the Discord bot worker to sync member stats/roles/Premium/AI access into Firestore
  app.put("/api/members/:discordUserId", requireApiKey, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const discordUserId = String(req.params["discordUserId"] ?? "").trim();
    if (!DISCORD_ID_PATTERN.test(discordUserId)) {
      res.status(400).json({ error: "Invalid Discord user ID format." });
      return;
    }

    const sanitized = sanitizeSyncBody(req.body);
    if (!sanitized) {
      res.status(400).json({ error: "Invalid JSON payload." });
      return;
    }

    try {
      const saved = await options.store.upsertMember(discordUserId, sanitized);
      res.status(200).json(mergeMemberResponse(discordUserId, saved, null));
    } catch (err) {
      console.error("Member upsert error:", err instanceof Error ? err.message : err);
      res.status(500).json({ error: "Failed to store Discord member data." });
    }
  });

  function sanitizeDmBody(body: unknown): DiscordDmSendInput | null {
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;
    const raw = body as Record<string, unknown>;
    const discordUserId =
      typeof raw["discordUserId"] === "string" ? raw["discordUserId"].trim() : "";
    if (!DISCORD_ID_PATTERN.test(discordUserId)) return null;

    const content =
      typeof raw["content"] === "string" && raw["content"].trim()
        ? raw["content"].trim().slice(0, 2000)
        : undefined;

    const embeds: DiscordDmEmbed[] = [];
    if (Array.isArray(raw["embeds"])) {
      for (const item of raw["embeds"].slice(0, 3)) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const e = item as Record<string, unknown>;
        const embed: DiscordDmEmbed = {};
        if (typeof e["title"] === "string" && e["title"].trim()) {
          embed.title = e["title"].trim().slice(0, 256);
        }
        if (typeof e["description"] === "string" && e["description"].trim()) {
          embed.description = e["description"].trim().slice(0, 4000);
        }
        if (typeof e["color"] === "number" && Number.isFinite(e["color"])) {
          embed.color = Math.max(0, Math.min(0xffffff, Math.floor(e["color"])));
        }
        if (typeof e["timestamp"] === "string" && e["timestamp"].trim()) {
          embed.timestamp = e["timestamp"].trim().slice(0, 64);
        }
        if (
          e["footer"] &&
          typeof e["footer"] === "object" &&
          typeof (e["footer"] as Record<string, unknown>)["text"] === "string"
        ) {
          embed.footer = {
            text: String((e["footer"] as Record<string, unknown>)["text"])
              .trim()
              .slice(0, 500),
          };
        }
        if (Array.isArray(e["fields"])) {
          embed.fields = e["fields"]
            .slice(0, 15)
            .filter(
              (f): f is Record<string, unknown> =>
                Boolean(f) && typeof f === "object" && !Array.isArray(f),
            )
            .map((f) => ({
              name: typeof f["name"] === "string" ? f["name"].trim().slice(0, 256) : "Info",
              value: typeof f["value"] === "string" ? f["value"].trim().slice(0, 1024) : "—",
              ...(typeof f["inline"] === "boolean" ? { inline: f["inline"] } : {}),
            }));
        }
        embeds.push(embed);
      }
    }

    if (!content && embeds.length === 0) return null;
    return {
      discordUserId,
      ...(content ? { content } : {}),
      ...(embeds.length > 0 ? { embeds } : {}),
    };
  }

  app.post("/api/dm/send", requireApiKey, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const payload = sanitizeDmBody(req.body);
    if (!payload) {
      res.status(400).json({
        ok: false,
        status: "error",
        error: "Valid discordUserId and message content or embeds are required.",
      });
      return;
    }

    if (!options.discord?.sendDirectMessage) {
      res.status(503).json({
        ok: false,
        status: "not_configured",
        message: "Discord bot client is not configured on bot-api.",
      });
      return;
    }

    try {
      const result = await options.discord.sendDirectMessage(payload);
      if (result.ok) {
        res.status(200).json(result);
        return;
      }
      const statusCode =
        result.status === "not_configured" ? 503 : result.status === "dm_disabled" ? 422 : 502;
      res.status(statusCode).json(result);
    } catch (err) {
      console.error("Discord DM send error:", err instanceof Error ? err.message : err);
      res.status(500).json({
        ok: false,
        status: "error",
        message: "Failed to dispatch Discord Direct Message.",
      });
    }
  });

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found." });
  });

  return app;
}
