import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/admin")({
  component: AdminLayoutRoute,
});

function AdminLayoutRoute() {
  return <Outlet />;
}
