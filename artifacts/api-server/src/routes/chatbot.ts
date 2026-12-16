import { GoogleGenAI } from "@google/genai";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { rateLimit } from "express-rate-limit";
import { Router, type IRouter } from "express";
import { SendChatbotMessageBody, SendChatbotMessageResponse } from "@workspace/api-zod";
import { db, productsTable, storesTable } from "@workspace/db";

const router: IRouter = Router();
const model = "gemini-4-neon";
const apparelStoreFilter = sql`lower(${storesTable.category}) IN ('menswear', 'fashion', 'clothing', 'apparel', 'sneakers')`;

const chatRateLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 15,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Please wait a few minutes before sending more messages." },
});

async function getCatalogContext(): Promise<string> {
  const stores = await db
    .select({
      name: storesTable.name,
      category: storesTable.category,
      location: storesTable.location,
    })
    .from(storesTable)
    .where(apparelStoreFilter)
    .orderBy(asc(storesTable.name));

  const products = await db
    .select({
      name: productsTable.name,
      category: productsTable.category,
      description: productsTable.description,
      priceCents: productsTable.priceCents,
      sizes: productsTable.sizes,
      colorOptions: productsTable.colorOptions,
      inStock: productsTable.inStock,
      featured: productsTable.featured,
      storeName: storesTable.name,
    })
    .from(productsTable)
    .innerJoin(storesTable, eq(productsTable.storeId, storesTable.id))
    .where(and(apparelStoreFilter, eq(productsTable.inStock, true)))
    .orderBy(desc(productsTable.featured), asc(productsTable.name))
    .limit(40);

  const storeLines = stores.map(
    (store) => `- ${store.name} (${store.category}; ${store.location})`,
  );
  const productLines = products.map((product) => {
    const colors = product.colorOptions.map((color) => color.name).join(", ");
    const sizes = product.sizes.join(", ");
    const description = product.description.slice(0, 180);
    return `- ${product.name} | store: ${product.storeName} | category: ${product.category} | price: $${(product.priceCents / 100).toFixed(2)} USD | sizes: ${sizes || "not listed"} | colors: ${colors || "not listed"} | ${description}`;
  });

  return [
    "Current TAPOUT stores:",
    storeLines.length ? storeLines.join("\n") : "No store records are available.",
    "Current catalog sample (only use facts listed here; prices are shown in USD):",
    productLines.length ? productLines.join("\n") : "No in-stock products are available.",
  ].join("\n");
}

router.post("/chatbot/message", chatRateLimit, async (req, res): Promise<void> => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(503).json({ error: "The shopping assistant is not configured." });
    return;
  }

  const parsed = SendChatbotMessageBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const messages = parsed.data.messages.map((message) => ({
    ...message,
    content: message.content.trim(),
  }));
  const latestMessage = messages.at(-1);
  if (
    !latestMessage ||
    latestMessage.role !== "user" ||
    latestMessage.content.length === 0
  ) {
    res.status(400).json({ error: "The latest chat message must be from the user." });
    return;
  }

  try {
    const catalogContext = await getCatalogContext();
    const ai = new GoogleGenAI({ apiKey });
    const result = await ai.models.generateContent({
      model,
      contents: messages.map((message) => ({
        role: message.role === "assistant" ? "model" : "user",
        parts: [{ text: message.content }],
      })),
      config: {
        systemInstruction: [
          "You are TAPOUT's helpful shopping assistant. Answer in the same language as the latest user message, including Arabic when the user writes in Arabic.",
          "Help shoppers discover clothing and sneaker stores, products, sizes, colors, and how TAPOUT works. Use only the current catalog context supplied below; it is a sample, so never claim it includes every product.",
          "Do not invent product availability, prices, sizes, colors, store locations, or policies. If an item is not listed in the supplied context, guide the shopper to browse the TAPOUT store directory.",
          "TAPOUT lets guests browse and build a basket. Checkout submits an order, but payment remains pending; do not claim online payments are active. Exit verification is a simulated order-record check, not a physical store security system.",
          "Never ask for passwords, payment card details, API keys, or other sensitive information. Keep replies clear and concise.",
          catalogContext,
        ].join("\n\n"),
      },
    });

    const reply = result.text?.trim();
    if (!reply) {
      req.log.warn("Gemini returned an empty chatbot reply");
      res.status(502).json({ error: "The assistant could not respond right now." });
      return;
    }

    res.json(SendChatbotMessageResponse.parse({ reply }));
  } catch (error) {
    const providerError =
      error && typeof error === "object"
        ? (error as { status?: unknown; code?: unknown; message?: unknown })
        : {};
    const providerMessage =
      typeof providerError.message === "string"
        ? providerError.message.replaceAll(apiKey, "[redacted]").slice(0, 240)
        : undefined;
    req.log.warn(
      {
        errorType: error instanceof Error ? error.name : "UnknownError",
        providerStatus:
          typeof providerError.status === "number" ||
          typeof providerError.status === "string"
            ? providerError.status
            : undefined,
        providerCode:
          typeof providerError.code === "string"
            ? providerError.code.slice(0, 80)
            : undefined,
        providerMessage,
      },
      "Gemini chatbot request failed",
    );
    if (providerError.status === 429 || providerError.status === "429") {
      res.status(429).json({
        error:
          "Gemini's current usage quota is exhausted. Check the API key's usage or billing settings before trying again.",
      });
      return;
    }
    res.status(502).json({ error: "The assistant could not respond right now." });
  }
});

export default router;
