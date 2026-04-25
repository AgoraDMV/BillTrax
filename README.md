# BillTrax

BillTrax is a platform for **mining and structuring appropriations bill data** so organizations can plan with clearer, evidence-backed insight into how federal (and related) spending is framed, constrained, and distributed over time.

Appropriations language is dense, cross-referenced, and spread across bills, reports, and amendments. BillTrax is built to turn that raw legislative text into **searchable, comparable, and explainable signals**—not just PDFs and headlines—so planning teams can align strategy with what the law actually says and how it evolves.

## Who it is for

BillTrax is designed for **multiple stakeholder communities** that depend on the same appropriations reality but use it in different ways:

| Stakeholder | Typical use |
|-------------|-------------|
| **Local governments** | Grants, formula funds, pass-through timing, eligibility, and reporting burdens that affect budgets and service delivery |
| **Universities** | Research agencies, student aid, facilities, compliance, and multi-year funding assumptions tied to specific accounts and bill language |
| **Industry** | Procurement posture, program offices, set-asides, and policy direction that shape markets and partnerships |

## Getting started

### Prerequisites

- Node.js 18+
- npm 9+

### Install

```bash
npm install
```

### Environment

Create `.env.local` in the project root:

```env
AUTH_SECRET=<random string — generate with: npx auth secret>
DATABASE_URL=./billtrax.db
```

### Run in development

```bash
npm run dev
```

Opens at `http://localhost:3000`. The SQLite database (`billtrax.db`) is created automatically on first run.

### Build for production

```bash
npm run build
npm start
```

## First-time use

1. Navigate to `http://localhost:3000`
2. Click **Get started** to create an account at `/register`
3. After registering you land on the dashboard with mock bill data
4. Click any bill card to open the detail view — **Compare**, **Bill text**, and **Amendments** tabs
5. Use **Tag topic** to run a mock AI scan against the bill text
6. **Upload a bill** (stub — no file processing yet) is available from the header or dashboard

## Stack

| Layer | Choice |
|---|---|
| Framework | Next.js 15 App Router + TypeScript |
| Styling | Tailwind CSS + shadcn/ui |
| Auth | Auth.js v5 — Credentials provider, JWT sessions |
| Database | SQLite via `better-sqlite3` |
| Fonts | Fraunces (serif) · Inter (sans) · JetBrains Mono |

## Repository layout

```
src/
  app/                  Next.js App Router pages
    dashboard/          Protected routes (auth-gated)
      bills/[id]/       Bill detail — 3-tab layout with word diff
      upload/           Upload stub
  components/           Shared UI components
  lib/                  Auth helpers, mock data, diff algorithm, stage config
  types/                Shared TypeScript types
auth.ts                 Auth.js v5 config
middleware.ts           Route-level auth enforcement
docs/                   Product scope and infrastructure notes
docs-for-ai/            Context for AI-assisted development
ui-reference/           Reference UI project (design source)
```

## Contributing and contact

Contribution guidelines and a security policy will be added as the codebase matures. For early collaboration or questions, use the project's issue tracker or the contact channel your team maintains for BillTrax.

---

*BillTrax: appropriations intelligence for planning across government, academia, and industry.*
