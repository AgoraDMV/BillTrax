import Link from "next/link"
import { Landmark } from "lucide-react"

export function MarketingNav() {
  return (
    <header className="border-b border-border/70 bg-card/50">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
        <Link href="/" className="flex items-center gap-2 font-serif text-xl font-semibold">
          <Landmark className="h-5 w-5 text-gold" /> BillTrax
        </Link>
        <nav className="flex items-center gap-6 text-sm">
          <Link href="/bills" className="text-muted-foreground hover:text-foreground">
            Browse bills
          </Link>
          <Link href="/how-it-works" className="text-muted-foreground hover:text-foreground">
            How it works
          </Link>
          <Link href="/login" className="text-muted-foreground hover:text-foreground">
            Sign in
          </Link>
          <Link
            href="/register"
            className="rounded-md bg-primary px-3 py-1.5 text-primary-foreground hover:opacity-90"
          >
            Get started free
          </Link>
        </nav>
      </div>
    </header>
  )
}
