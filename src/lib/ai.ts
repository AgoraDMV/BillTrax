import { generateText, generateObject, streamObject, parsePartialJson } from "ai"
import { createAnthropic } from "@ai-sdk/anthropic"
import { createOpenAI } from "@ai-sdk/openai"

export { generateText, generateObject, streamObject, parsePartialJson }

export function getModel() {
  const provider = process.env.AI_PROVIDER ?? "anthropic"
  const modelId = process.env.AI_MODEL ?? "claude-sonnet-4-6"
  const apiKey = process.env.AI_API_KEY

  if (provider === "openai" || provider === "deepseek") {
    return createOpenAI({
      baseURL: process.env.AI_BASE_URL ?? undefined,
      apiKey,
    })(modelId)
  }

  return createAnthropic({ apiKey })(modelId)
}
