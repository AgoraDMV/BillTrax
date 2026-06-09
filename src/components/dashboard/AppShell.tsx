import Link from "next/link"
import { LayoutDashboard, Upload, ScrollText, Settings } from "lucide-react"
import { SignOutButton } from "./SignOutButton"
import { Separator } from "@/components/ui/separator"

interface AppShellProps {
  children: React.ReactNode
  userName: string
}

const navLinks = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/dashboard/upload", label: "Upload Bill", icon: Upload },
  { href: "/dashboard/settings", label: "Settings", icon: Settings },
]

export function AppShell({ children, userName }: AppShellProps) {
  return (
    <div className="flex min-h-screen bg-background">
      {/* Sidebar */}
      <aside className="hidden md:flex w-60 flex-col border-r bg-card shrink-0">
        <div className="flex items-center gap-2 px-5 py-4 border-b">
          <ScrollText className="h-5 w-5 text-primary" />
          <span className="font-semibold text-sm tracking-tight">BillTrax</span>
        </div>
        <nav className="flex-1 px-3 py-4 space-y-1">
          {navLinks.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="flex items-center gap-2.5 rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground transition-colors"
            >
              <Icon className="h-4 w-4" />
              {label}
            </Link>
          ))}
        </nav>
        <div className="px-3 pb-4 border-t pt-3">
          <p className="px-3 text-xs text-muted-foreground mb-2 truncate">{userName}</p>
          <SignOutButton />
        </div>
      </aside>

      {/* Mobile top bar */}
      <div className="flex flex-col flex-1 min-w-0">
        <header className="md:hidden flex items-center justify-between px-4 py-3 border-b bg-card">
          <div className="flex items-center gap-2">
            <ScrollText className="h-4 w-4 text-primary" />
            <span className="font-semibold text-sm">BillTrax</span>
          </div>
          <div className="flex items-center gap-2">
            {navLinks.map(({ href, label }) => (
              <Link key={href} href={href} className="text-xs text-muted-foreground hover:text-foreground">
                {label}
              </Link>
            ))}
            <Separator orientation="vertical" className="h-4" />
            <SignOutButton />
          </div>
        </header>

        <main className="flex-1 p-6 overflow-auto">
          {children}
        </main>
      </div>
    </div>
  )
}
