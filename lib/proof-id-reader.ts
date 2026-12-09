import "server-only";
import Anthropic from "@anthropic-ai/sdk";

/**
 * Reads a broker account / client ID from a student's verification picture
 * so it can go through the same automatic broker check as a typed ID.
 *
 * Returns null when nothing usable is found, when ANTHROPIC_API_KEY is not
 * set, or when the call fails: the picture then stays with the mentor for a
 * manual check, which is today's behaviour.
 */

import {
  type ProofImageMediaType,
  normalizeDetectedAccountId,
} from "./proof-id-format";

export {
  normalizeDetectedAccountId,
  proofMediaTypeFromPath,
  type ProofImageMediaType,
} from "./proof-id-format";

const SYSTEM_PROMPT = `You read screenshots that trading students upload to prove they opened a broker account.
Find the broker account ID shown in the picture: the client ID, account number, MT4/MT5 login or trading account number.
Answer only with JSON that matches the schema. If no account ID is clearly visible, or there are several and you cannot tell which is the client ID, set account_id to null. Never guess digits that are cut off or unreadable.`;

const OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    account_id: {
      type: ["string", "null"],
      description: "The account or client ID exactly as shown, digits only, or null.",
    },
  },
  required: ["account_id"],
  additionalProperties: false,
} as const;

export async function readBrokerIdFromImage(params: {
  image: ArrayBuffer;
  mediaType: ProofImageMediaType;
  brokerName: string | null;
}): Promise<string | null> {
  if (!process.env.ANTHROPIC_API_KEY) return null;

  const client = new Anthropic({ timeout: 25_000, maxRetries: 1 });
  const brokerHint = params.brokerName
    ? `The academy's broker is ${params.brokerName}.`
    : "";

  try {
    const response = await client.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 1024,
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: OUTPUT_SCHEMA },
      },
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image",
              source: {
                type: "base64",
                media_type: params.mediaType,
                data: Buffer.from(params.image).toString("base64"),
              },
            },
            {
              type: "text",
              text: `${brokerHint} What is the broker account ID in this picture?`.trim(),
            },
          ],
        },
      ],
    });

    if (response.stop_reason !== "end_turn") return null;
    const text = response.content
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("");
    const parsed = JSON.parse(text) as { account_id?: unknown };
    return normalizeDetectedAccountId(parsed.account_id);
  } catch (error) {
    if (error instanceof Anthropic.APIError) {
      console.error(`Proof ID reader: API error ${error.status}`);
    } else {
      console.error("Proof ID reader failed:", error);
    }
    return null;
  }
}
