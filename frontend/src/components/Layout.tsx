import { useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  Building2,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { auth } from "../lib/api";
import { Button, Card, CardContent } from "./ui";
import { cn } from "@/lib/utils";

const NAV: { to: string; label: string; icon: LucideIcon; end: boolean }[] = [
  { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/players", label: "Players", icon: Users, end: false },
  { to: "/quizzes", label: "Quizzes", icon: ListChecks, end: false },
];

export default function Layout() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);

  function logout() {
    auth.clear();
    navigate("/login");
  }

  function requestLogout() {
    setOpen(false);
    setConfirmLogout(true);
  }

  const links = (
    <nav className="flex flex-col gap-1">
      {NAV.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          onClick={() => setOpen(false)}
          className={({ isActive }) =>
            cn(
              "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
              isActive
                ? "bg-secondary text-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-foreground"
            )
          }
        >
          <item.icon className="size-4 shrink-0" />
          {item.label}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-screen">
      {/* Sidebar (desktop) */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col gap-6 border-r bg-card p-4 lg:flex">
        <Brand />
        {links}
        <div className="mt-auto border-t pt-4">
          <LogoutButton onClick={requestLogout} />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile top bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b bg-card/80 px-5 py-3 backdrop-blur lg:hidden">
          <Brand small />
          <button
            onClick={() => setOpen((o) => !o)}
            className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            aria-label="Menu"
          >
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </header>

        {open && (
          <div className="border-b bg-card px-5 py-4 lg:hidden">
            {links}
            <div className="mt-4 border-t pt-4">
              <LogoutButton onClick={requestLogout} />
            </div>
          </div>
        )}

        <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-8 lg:px-8">
          <Outlet />
        </main>
      </div>

      {/* Sign out confirm */}
      {confirmLogout && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-5">
          <Card className="w-full max-w-md">
            <CardContent className="p-6">
              <h3 className="text-lg font-semibold text-foreground">
                Sign out?
              </h3>
              <p className="mt-2 text-sm text-muted-foreground">
                You'll need to log in again to access the admin dashboard.
              </p>
              <div className="mt-6 flex justify-end gap-3">
                <Button
                  variant="outline"
                  onClick={() => setConfirmLogout(false)}
                >
                  Cancel
                </Button>
                <Button onClick={logout}>Sign out</Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

function Brand({ small }: { small?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex size-9 items-center justify-center rounded-md bg-primary text-primary-foreground">
        <Building2 className="size-5" />
      </div>
      <div className="leading-tight">
        <p className="text-sm font-semibold text-foreground">Estate Builder</p>
        {!small && (
          <p className="text-xs text-muted-foreground">Admin Dashboard</p>
        )}
      </div>
    </div>
  );
}

function LogoutButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
    >
      <LogOut className="size-4" />
      Sign out
    </button>
  );
}
