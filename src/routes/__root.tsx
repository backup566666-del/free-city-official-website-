import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { onAuthStateChanged } from "firebase/auth";
import { useEffect, useRef, type ReactNode } from "react";
import { auth } from "@/lib/firebase";

import appCss from "../styles.css?url";
import { Toaster } from "@/components/ui/sonner";
import { FreeCityAiWidget } from "@/components/ai/FreeCityAiWidget";
import { CityBackground } from "@/components/site/CityBackground";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/SiteFooter";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

const CHUNK_RELOAD_KEY = "freecity_chunk_reload_at";

function isDynamicImportFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return (
    message.includes("Failed to fetch dynamically imported module") ||
    message.includes("Importing a module script failed") ||
    message.includes("Outdated Optimize Dep")
  );
}

function trySingleChunkReload(event?: Event): boolean {
  if (typeof window === "undefined") return false;
  try {
    const last = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? "0");
    if (Date.now() - last < 15_000) return false;
    if (event && typeof event.preventDefault === "function") {
      event.preventDefault();
    }
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

let chunkHandlersInstalled = false;

function installGlobalChunkErrorHandlers() {
  if (typeof window === "undefined" || chunkHandlersInstalled) return;
  chunkHandlersInstalled = true;

  window.addEventListener("vite:preloadError", (event) => {
    trySingleChunkReload(event);
  });

  window.addEventListener("unhandledrejection", (event) => {
    if (isDynamicImportFailure(event.reason)) {
      trySingleChunkReload(event);
    }
  });

  window.addEventListener("error", (event) => {
    if (isDynamicImportFailure(event.error ?? event.message)) {
      trySingleChunkReload(event);
    }
  });
}

if (typeof window !== "undefined") {
  installGlobalChunkErrorHandlers();
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  const isChunkError = isDynamicImportFailure(error);

  useEffect(() => {
    if (isChunkError) {
      trySingleChunkReload();
    }
  }, [isChunkError]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              if (isChunkError) {
                window.location.reload();
                return;
              }
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    // Replace these placeholders with the app's name and description when first building the app.
    // Each content route, / included, must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "theme-color", content: "#0b0a14" },
      { title: "Free City Organization — Open-World Roleplay Community" },
      {
        name: "description",
        content:
          "Enter Free City Roleplay. Build your character, discover the city, meet people and create your own story.",
      },
      { name: "author", content: "Free City Organization" },
      { property: "og:title", content: "Free City Organization" },
      {
        property: "og:description",
        content: "Your city. Your story. An open-world RPG roleplay community.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@600;700;800;900&family=Manrope:wght@400;500;600;700&family=Google+Sans:wght@500&display=swap",
      },
    ],
    scripts: [{ src: "/chunk-recovery.js" }],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  const previousUidRef = useRef<string | null | undefined>(undefined);
  const isDashboardRoute = useRouterState({
    select: (state) =>
      state.location.pathname === "/dashboard" ||
      state.location.pathname.startsWith("/dashboard/") ||
      state.location.pathname === "/admin" ||
      state.location.pathname.startsWith("/admin/") ||
      state.location.pathname === "/project-team" ||
      state.location.pathname.startsWith("/project-team/"),
  });

  // One app-wide listener: refresh route guards and data when the signed-in identity changes.
  useEffect(() => {
    const handlePreloadError = () => {
      trySingleChunkReload();
    };
    window.addEventListener("vite:preloadError", handlePreloadError);

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      const nextUid = user?.uid ?? null;
      if (previousUidRef.current === undefined) {
        previousUidRef.current = nextUid;
        return;
      }
      if (previousUidRef.current !== nextUid) {
        previousUidRef.current = nextUid;
        if (!nextUid) {
          void queryClient.cancelQueries().then(() => {
            queryClient.removeQueries();
          });
        }
        router.invalidate();
        if (nextUid) queryClient.invalidateQueries();
      }
    });
    return () => {
      window.removeEventListener("vite:preloadError", handlePreloadError);
      unsubscribe();
    };
  }, [router, queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <CityBackground />
      {!isDashboardRoute && <SiteHeader />}
      <main className="relative">
        <Outlet />
      </main>
      {!isDashboardRoute && <SiteFooter />}
      <FreeCityAiWidget />
      <Toaster position="bottom-center" />
    </QueryClientProvider>
  );
}
