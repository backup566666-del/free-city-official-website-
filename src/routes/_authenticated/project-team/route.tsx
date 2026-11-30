import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/project-team")({
  component: ProjectTeamLayoutRoute,
});

function ProjectTeamLayoutRoute() {
  return <Outlet />;
}
