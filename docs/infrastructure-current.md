# BillTrax — current infrastructure (scaffold plan)

> **Source of this snapshot:** Agent session output describing work in progress (“Scaffolding project…”), with phases listed as below. Treat phase checkmarks in the original log as **point-in-time**; update this file when phases complete or the plan changes.

The BillTrax web application is being brought up in **ordered scaffold phases**. Infrastructure is understood as progressing through:

| Phase | Description |
|-------|-------------|
| **Phase A** | Scaffold **Next.js** + **Tailwind CSS** + **shadcn/ui** (component primitives and styling conventions). |
| **Phase B** | **Database** and **authentication** (persistence and user/session model). |
| **Phase C** | **TypeScript types** and **mock data** (contracts and UI-ready fixtures before live ingestion). |
| **Phase D** | **Components** (reusable UI building on Phase A conventions). |
| **Phase E** | **Pages** (routes and flows: marketing, auth, dashboard, bill detail, compare, etc.). |

Together, these phases define the **current intended stack shape** for the product-facing app: a Next.js front end with Tailwind and shadcn-style UI, backed by a database and auth layer, with typed domain data and mocks feeding components and pages.

For product scope and audiences, see [SCOPE.md](./SCOPE.md). For AI-oriented doc indexes, see [../docs-for-ai/INVENTORY.md](../docs-for-ai/INVENTORY.md).
