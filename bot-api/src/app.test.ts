import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { createBotApiApp } from "./app.js";
import type { DiscordGuildLookup } from "./discord.js";
import type { BotMemberRecord, MemberStore } from "./types.js";

function createMemoryStore(
  initial: Record<string, BotMemberRecord> = {},
  failPing = false,
): MemberStore {
  const rows = new Map<string, BotMemberRecord>(Object.entries(initial));
  return {
    projectId: "gen-lang-client-0996936501",
    databaseId: "ai-studio-freecityofficial-22368aa9-6f38-41ed-9166-6aaa1378b2ef",
    async ping() {
      if (failPing) throw new Error("Firestore unavailable");
    },
    async getMember(discordUserId) {
      return rows.get(discordUserId) ?? null;
    },
    async upsertMember(discordUserId, record) {
      const next: BotMemberRecord = {
        ...(rows.get(discordUserId) ?? { discordUserId, roles: [], roleIds: [] }),
        ...record,
        discordUserId,
        roles: record.roles ?? rows.get(discordUserId)?.roles ?? [],
        roleIds: record.roleIds ?? rows.get(discordUserId)?.roleIds ?? [],
        updatedAt: new Date().toISOString(),
      };
      rows.set(discordUserId, next);
      return next;
    },
  };
}

async function withServer(
  options: Parameters<typeof createBotApiApp>[0],
  fn: (baseUrl: string) => Promise<void>,
) {
  const app = createBotApiApp(options);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
}

test("GET /readyz responds 200 without authentication for Cloud Run probes", async () => {
  await withServer(
    { store: createMemoryStore(), getExpectedApiKey: () => "secret-key" },
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/readyz`);
      assert.equal(res.status, 200);
      const body = (await res.json()) as { ok: boolean };
      assert.equal(body.ok, true);
    },
  );
});

test("GET /health rejects missing or wrong x-api-key and succeeds with valid key + Firestore ping", async () => {
  await withServer(
    { store: createMemoryStore(), getExpectedApiKey: () => "super-secret-bot-key" },
    async (baseUrl) => {
      const unauth = await fetch(`${baseUrl}/health`);
      assert.equal(unauth.status, 401);

      const wrong = await fetch(`${baseUrl}/health`, {
        headers: { "x-api-key": "wrong-key" },
      });
      assert.equal(wrong.status, 401);

      const valid = await fetch(`${baseUrl}/health`, {
        headers: { "x-api-key": "super-secret-bot-key" },
      });
      assert.equal(valid.status, 200);
      const body = (await valid.json()) as {
        ok: boolean;
        firestore: { connected: boolean; projectId: string };
      };
      assert.equal(body.ok, true);
      assert.equal(body.firestore.connected, true);
      assert.equal(body.firestore.projectId, "gen-lang-client-0996936501");
    },
  );
});

test("GET /api/members/:discordUserId validates auth, ID format, 404, and Firestore + Discord merge", async () => {
  const store = createMemoryStore({
    "123456789012345678": {
      discordUserId: "123456789012345678",
      inGuild: true,
      roles: ["Citizen"],
      roleIds: ["111"],
      xp: 2500,
      level: 10,
      messageCount: 410,
      premiumActive: true,
      premiumTier: "VIP Gold",
      aiAccessEnabled: true,
      aiAccessTier: "Plus",
    },
  });

  const discord: DiscordGuildLookup = {
    isConfigured: () => true,
    async fetchMember(discordUserId) {
      if (discordUserId !== "123456789012345678") return { inGuild: false, roleIds: [], roles: [] };
      return {
        inGuild: true,
        username: "citizen_rp",
        globalName: "Citizen RP",
        roleIds: ["111", "222"],
        roles: ["Citizen", "VIP"],
      };
    },
  };

  await withServer(
    { store, discord, getExpectedApiKey: () => "super-secret-bot-key" },
    async (baseUrl) => {
      const unauth = await fetch(`${baseUrl}/api/members/123456789012345678`);
      assert.equal(unauth.status, 401);

      const badId = await fetch(`${baseUrl}/api/members/not-a-snowflake`, {
        headers: { "x-api-key": "super-secret-bot-key" },
      });
      assert.equal(badId.status, 400);

      const missing = await fetch(`${baseUrl}/api/members/999999999999999999`, {
        headers: { "x-api-key": "super-secret-bot-key" },
      });
      assert.equal(missing.status, 404);

      const okRes = await fetch(`${baseUrl}/api/members/123456789012345678`, {
        headers: { "x-api-key": "super-secret-bot-key" },
      });
      assert.equal(okRes.status, 200);
      const data = (await okRes.json()) as Record<string, unknown>;
      assert.equal(data["xp"], 2500);
      assert.equal(data["level"], 10);
      assert.equal(data["messageCount"], 410);
      assert.deepEqual(data["roles"], ["Citizen", "VIP"]);
      assert.deepEqual(data["premium"], { active: true, tier: "VIP Gold" });
      assert.deepEqual(data["aiAccess"], { enabled: true, tier: "Plus" });
    },
  );
});

test("PUT /api/members/:discordUserId upserts member data into Firestore store when authorized", async () => {
  const store = createMemoryStore();
  await withServer({ store, getExpectedApiKey: () => "super-secret-bot-key" }, async (baseUrl) => {
    const putRes = await fetch(`${baseUrl}/api/members/555555555555555555`, {
      method: "PUT",
      headers: {
        "x-api-key": "super-secret-bot-key",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        inGuild: true,
        roles: ["Citizen"],
        xp: 120,
        level: 2,
        messageCount: 15,
        premium: { active: false },
        aiAccess: { enabled: true, tier: "Starter" },
      }),
    });
    assert.equal(putRes.status, 200);

    const getRes = await fetch(`${baseUrl}/api/members/555555555555555555`, {
      headers: { "x-api-key": "super-secret-bot-key" },
    });
    assert.equal(getRes.status, 200);
    const body = (await getRes.json()) as Record<string, unknown>;
    assert.equal(body["xp"], 120);
    assert.equal(body["level"], 2);
    assert.deepEqual(body["aiAccess"], { enabled: true, tier: "Starter" });
  });
});

test("POST /api/dm/send validates auth, payload, successful DM delivery, and closed DMs", async () => {
  const sentPayloads: Array<{ discordUserId: string; title?: string }> = [];
  const discord: DiscordGuildLookup = {
    isConfigured: () => true,
    async fetchMember() {
      return null;
    },
    async sendDirectMessage(input) {
      if (input.discordUserId === "222222222222222222") {
        return {
          ok: false,
          status: "dm_disabled",
          message: "User has Discord Direct Messages disabled.",
        };
      }
      sentPayloads.push({
        discordUserId: input.discordUserId,
        title: input.embeds?.[0]?.title,
      });
      return { ok: true, status: "sent", messageId: "msg-9001" };
    },
  };

  await withServer(
    { store: createMemoryStore(), discord, getExpectedApiKey: () => "super-secret-bot-key" },
    async (baseUrl) => {
      const unauth = await fetch(`${baseUrl}/api/dm/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          discordUserId: "123456789012345678",
          content: "Test",
        }),
      });
      assert.equal(unauth.status, 401);

      const badPayload = await fetch(`${baseUrl}/api/dm/send`, {
        method: "POST",
        headers: {
          "x-api-key": "super-secret-bot-key",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ discordUserId: "invalid" }),
      });
      assert.equal(badPayload.status, 400);

      const okRes = await fetch(`${baseUrl}/api/dm/send`, {
        method: "POST",
        headers: {
          "x-api-key": "super-secret-bot-key",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          discordUserId: "123456789012345678",
          embeds: [{ title: "PAYMENT SUCCESSFUL!", description: "Receipt attached" }],
        }),
      });
      assert.equal(okRes.status, 200);
      const okJson = (await okRes.json()) as { ok: boolean; status: string; messageId?: string };
      assert.equal(okJson.ok, true);
      assert.equal(okJson.status, "sent");
      assert.equal(okJson.messageId, "msg-9001");
      assert.equal(sentPayloads[0]?.title, "PAYMENT SUCCESSFUL!");

      const dmClosedRes = await fetch(`${baseUrl}/api/dm/send`, {
        method: "POST",
        headers: {
          "x-api-key": "super-secret-bot-key",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          discordUserId: "222222222222222222",
          content: "Receipt",
        }),
      });
      assert.equal(dmClosedRes.status, 422);
      const dmClosedJson = (await dmClosedRes.json()) as { ok: boolean; status: string };
      assert.equal(dmClosedJson.ok, false);
      assert.equal(dmClosedJson.status, "dm_disabled");
    },
  );
});
