import Link from "next/link"
import { Landmark } from "lucide-react"

export function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle: string
  children: React.ReactNode
}) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      {/* Branded left panel (desktop only) */}
      <div className="relative hidden overflow-hidden bg-primary text-primary-foreground lg:block">
        <div className="absolute inset-0 bg-grain opacity-20" />
        <div className="relative flex h-full flex-col justify-between p-12">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-md bg-gold text-gold-foreground">
              <Landmark className="h-5 w-5" />
            </span>
            <span className="font-serif text-lg font-semibold">Bill Trax</span>
          </Link>
          <div className="max-w-md">
            <h2 className="font-serif text-4xl leading-tight">
              The workspace for the people reading the bill.
            </h2>
            <p className="mt-4 text-primary-foreground/70">
              Compare versions, follow amendments, and tag topics that matter — all powered by AI.
            </p>
          </div>
          <div className="text-xs uppercase tracking-[0.18em] text-primary-foreground/50">
            119th Congress
          </div>
        </div>
      </div>

      {/* Form panel */}
      <div className="flex items-center justify-center px-6 py-16">
        <div className="w-full max-w-sm">
          <Link href="/" className="mb-8 inline-flex items-center gap-2 lg:hidden">
            <Landmark className="h-5 w-5 text-primary" />
            <span className="font-serif text-lg font-semibold">Bill Trax</span>
          </Link>
          <h1 className="font-serif text-3xl font-semibold">{title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{subtitle}</p>
          <div className="mt-8">{children}</div>
        </div>
      </div>
    </div>
  )
}
