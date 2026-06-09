import { MarketingNav } from "@/components/marketing-nav"
import { FileText, GitCompare, Bell, Sparkles } from "lucide-react"

export const metadata = {
  title: "How It Works — BillTrax",
}

const steps = [
  {
    icon: <FileText className="h-6 w-6" />,
    title: "1. Bills enter the catalog",
    body: "Every bill ingested from Congress.gov is available to everyone — no login required. Versions are stored as structured XML so every word and provision is trackable.",
  },
  {
    icon: <GitCompare className="h-6 w-6" />,
    title: "2. Compare any two versions",
    body: "Select a base version and a new version. BillTrax highlights every addition, deletion, and moved section — down to the funding line.",
  },
  {
    icon: <Bell className="h-6 w-6" />,
    title: "3. Subscribe to track changes",
    body: "Create a free account to subscribe to bills, set your baseline, add notes, and organize topics of interest for your team.",
  },
  {
    icon: <Sparkles className="h-6 w-6" />,
    title: "4. Intelligence layer (coming soon)",
    body: "AI-powered topic tagging surfaces every passage relevant to your mission — funding accounts, program offices, policy riders, and more.",
  },
]

export default function HowItWorksPage() {
  return (
    <div className="min-h-screen bg-background">
      <MarketingNav />
      <main className="mx-auto max-w-3xl px-6 py-20">
        <h1 className="font-serif text-5xl font-semibold leading-tight">How BillTrax works</h1>
        <p className="mt-4 text-lg text-muted-foreground">
          Appropriations intelligence for planning teams, researchers, and advocacy organizations.
        </p>

        <ol className="mt-16 space-y-12">
          {steps.map((s) => (
            <li key={s.title} className="flex gap-6">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border bg-secondary text-primary">
                {s.icon}
              </div>
              <div>
                <h2 className="font-serif text-2xl font-semibold">{s.title}</h2>
                <p className="mt-2 text-muted-foreground">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </main>
    </div>
  )
}
