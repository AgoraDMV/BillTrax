export default function DashboardLoading() {
  return (
    <div className="min-h-screen bg-background">
      <div className="border-b border-border/70 bg-card/50 h-[57px] animate-pulse" />
      <main className="mx-auto max-w-6xl px-6 py-10 animate-pulse space-y-6">
        <div className="h-8 w-48 rounded-lg bg-muted" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-40 rounded-xl bg-muted" />
          ))}
        </div>
        <div className="h-64 rounded-xl bg-muted" />
      </main>
    </div>
  )
}
