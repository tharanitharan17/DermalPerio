import { createFileRoute, Outlet } from "@tanstack/react-router";
import { AppLayout } from "@/components/app-layout";

export const Route = createFileRoute("/_app")({
  component: () => <AppLayout />,
});

// Note: AppLayout renders <Outlet /> itself. This shim keeps the pathless layout tidy.
export { Outlet };
