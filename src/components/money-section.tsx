import { MoneyBillCard, type MoneyBillCardProps } from "./money-bill-card"

export function MoneySection({
  title,
  description,
  bills,
  showKind = false,
  emptyHint,
}: {
  title: string
  description?: string
  bills: MoneyBillCardProps[]
  showKind?: boolean
  emptyHint?: string
}) {
  return (
    <section className="mb-12" aria-label={title}>
      <header className="mb-4">
        <h2 className="font-serif text-2xl font-semibold">{title}</h2>
        {description && (
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        )}
      </header>
      {bills.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card/50 px-6 py-8 text-center text-sm text-muted-foreground">
          {emptyHint ?? "Nothing here right now."}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {bills.map((b) => (
            <MoneyBillCard key={b.id} bill={b} showKind={showKind} />
          ))}
        </div>
      )}
    </section>
  )
}
