import { Link, useRouterState } from "@tanstack/react-router";
import {
  LayoutDashboard, Users, UserPlus, ClipboardCheck, FileSignature, Stethoscope, Fingerprint,
  Cpu, ClipboardList, ChartBar, TrendingUp, Database, Brain, LineChart, FileText, UserMinus,
  ScrollText, HardDriveDownload, ShieldCheck, Settings, Activity, Scale, LifeBuoy, LogOut, FlaskConical,
} from "lucide-react";
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarGroupLabel,
  SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarFooter,
} from "@/components/ui/sidebar";
import { useAuth } from "@/lib/auth";
import { getRoleDisplayName, type Role } from "@/lib/types";

type Item = { title: string; url: string; icon: any; roles: Role[] };

const ALL: Role[] = ["PrincipalInvestigator", "Researcher", "Dentist", "Statistician", "Administrator"];

const sections: { label: string; items: Item[] }[] = [
  { label: "Overview", items: [
    { title: "Dashboard", url: "/dashboard", icon: LayoutDashboard, roles: ALL },
  ]},
  { label: "Participants", items: [
    { title: "Participant list", url: "/participants", icon: Users, roles: ALL },
    { title: "Register participant", url: "/participants/new", icon: UserPlus, roles: ["Researcher","PrincipalInvestigator"] },
    { title: "Eligibility screening", url: "/eligibility", icon: ClipboardCheck, roles: ["Researcher","PrincipalInvestigator"] },
    { title: "Informed consent", url: "/consent", icon: FileSignature, roles: ["Researcher","PrincipalInvestigator"] },
    { title: "Periodontal assessment", url: "/periodontal", icon: Stethoscope, roles: ["Researcher","PrincipalInvestigator"] },
    { title: "Fingerprint processing", url: "/fingerprint", icon: Fingerprint, roles: ["Researcher","PrincipalInvestigator"] },
    { title: "Extracted features", url: "/features", icon: Cpu, roles: ["Researcher","PrincipalInvestigator","Statistician"] },
    { title: "Participant result", url: "/result", icon: FlaskConical, roles: ["Dentist","PrincipalInvestigator","Researcher"] },
    { title: "Record review", url: "/review", icon: ClipboardList, roles: ["PrincipalInvestigator","Dentist","Researcher"] },
    { title: "Withdrawal management", url: "/withdrawal", icon: UserMinus, roles: ["PrincipalInvestigator","Researcher"] },
  ]},
  { label: "Research analysis", items: [
    { title: "Statistical analysis", url: "/analysis/statistics", icon: ChartBar, roles: ALL },
    { title: "Correlation analysis", url: "/analysis/correlation", icon: TrendingUp, roles: ALL },
    { title: "Dataset management", url: "/dataset", icon: Database, roles: ["Researcher","PrincipalInvestigator","Statistician"] },
    { title: "Model training", url: "/model/train", icon: Brain, roles: ["Researcher","PrincipalInvestigator","Statistician"] },
    { title: "Model performance", url: "/model/performance", icon: LineChart, roles: ALL },
    { title: "Reports & exports", url: "/reports", icon: FileText, roles: ALL },
  ]},
  { label: "Administration", items: [
    { title: "Audit logs", url: "/admin/audit", icon: ScrollText, roles: ["Administrator","PrincipalInvestigator"] },
    { title: "Backup & recovery", url: "/admin/backup", icon: HardDriveDownload, roles: ["Administrator","PrincipalInvestigator"] },
    { title: "Users & roles", url: "/admin/users", icon: ShieldCheck, roles: ["Administrator"] },
    { title: "System settings", url: "/admin/settings", icon: Settings, roles: ["Administrator"] },
    { title: "Security monitoring", url: "/admin/security", icon: Activity, roles: ["Administrator","PrincipalInvestigator"] },
  ]},
  { label: "Information", items: [
    { title: "Ethics & privacy", url: "/ethics", icon: Scale, roles: ALL },
    { title: "Help & user guide", url: "/help", icon: LifeBuoy, roles: ALL },
  ]},
];

export function AppSidebar() {
  const { user, logout } = useAuth();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="flex items-center gap-2 px-2 py-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
            <Fingerprint className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-sidebar-foreground">DermalPerio Study</div>
            <div className="truncate text-xs text-sidebar-foreground/70">Local research console</div>
          </div>
        </div>
      </SidebarHeader>
      <SidebarContent>
        {sections.map((section) => {
          const visible = section.items.filter((i) => !!user && i.roles.includes(user.role));
          if (!visible.length) return null;
          return (
            <SidebarGroup key={section.label}>
              <SidebarGroupLabel>{section.label}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {visible.map((item) => (
                    <SidebarMenuItem key={item.url}>
                      <SidebarMenuButton asChild isActive={pathname === item.url || pathname.startsWith(item.url + "/")}>
                        <Link to={item.url}>
                          <item.icon />
                          <span>{item.title}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          );
        })}
      </SidebarContent>
      <SidebarFooter>
        <div className="px-2 pb-2">
          {user && (
            <div className="mb-2 rounded-md bg-sidebar-accent/60 px-2 py-2 text-xs text-sidebar-accent-foreground">
              <div className="truncate font-medium">{user.fullName}</div>
              <div className="truncate text-sidebar-foreground/70">{getRoleDisplayName(user.role)}</div>
            </div>
          )}
          <button
            onClick={logout}
            className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-xs text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          >
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
