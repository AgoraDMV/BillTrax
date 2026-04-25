export type { BillStage } from "@/lib/stages"

export type Chamber = "house" | "senate"
export type BillType = "HR" | "S" | "HJRES" | "SJRES" | "HCONRES" | "SCONRES"

export type TopicTag = {
  id: string
  name: string
  matches: number
}

export type BillVersion = {
  id: string
  label: string
  date: string
  text: string
  isBase?: boolean
  isNew?: boolean
}

export type Amendment = {
  id: string
  number: string
  sponsor: string
  party: "D" | "R" | "I"
  date: string
  status: "Proposed" | "Adopted" | "Rejected"
  text: string
}

export type Bill = {
  id: string
  number: string
  title: string
  shortTitle: string
  congress: number
  chamber: Chamber
  billType: BillType
  sponsor: string
  introduced: string
  status: string
  stage: import("@/lib/stages").BillStage
  summary: string
  relatedBillId?: string
  previousYearBillId?: string
  versions: BillVersion[]
  topics: TopicTag[]
  amendments: Amendment[]
}

export type Note = {
  id: string
  billId?: string
  title: string
  excerpt: string
  date: string
}
