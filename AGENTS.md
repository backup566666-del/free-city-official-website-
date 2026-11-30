<!-- LOVABLE:BEGIN -->

> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.

<!-- LOVABLE:END -->

## Project rules

- Site chrome (fixed city backdrop, header, footer, toaster) lives in `src/routes/__root.tsx`; pages render only their content. Why: keeps the fixed background consistent across every page.
- Unsupplied external links (e.g. Discord invite) live in `src/lib/site-links.ts`; empty values show a "coming soon" toast. Why: one place to drop in real URLs.
- Sign-in is Google-only via Lovable Cloud's managed broker (`lovable.auth.signInWithOAuth`); OAuth returns to the public `/login`, which forwards signed-in users to `/dashboard`. Why: OAuth must land on a public route before the session exists.
- Members-only pages live under `src/routes/_authenticated/` (client-side gate redirecting to `/login`). Why: the session is in browser storage, so the server can't check it.
- `public.profiles` is filled only by a database trigger on account create/update; members can read their own row and never write it. Why: profile data must come from Google, not user input.
