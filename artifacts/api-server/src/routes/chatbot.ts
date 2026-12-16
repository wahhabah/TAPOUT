import { GoogleGenAI } from "@google/genai";
import { rateLimit } from "express-rate-limit";
import { Router, type IRouter, type Response } from "express";
import { GetLatestChatConversationResponse, SendChatbotMessageBody, SendChatbotMessageResponse } from "@workspace/api-zod";
import { optionalAuth } from "../middlewares/requireAuth";
import { publicSupabase } from "../lib/supabase";
import type { SupabaseDatabaseClient } from "../lib/supabase";

const router: IRouter = Router();
const model = "gemini-4-neon";
let geminiQuotaBlockedUntil = 0;

type CatalogSnapshot = {
  stores: Array<{ name: string; category: string; location: string }>;
  products: Array<{
    name: string;
    category: string;
    description: string;
    priceCents: number;
    sizes: string[];
    colorOptions: Array<{ name: string }>;
    inStock: boolean;
    featured: boolean;
    storeName: string;
  }>;
};

const chatRateLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 15,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Please wait a few minutes before sending more messages." },
});
type ChatMessage = { role: "user" | "assistant"; content: string };
type AuthenticatedChatUser = { id: string; is_anonymous?: boolean };

function chatClientFor(res: Response): SupabaseDatabaseClient {
  return res.locals.supabase as SupabaseDatabaseClient;
}
function signedInUser(res: Response): AuthenticatedChatUser | null {
  const user = res.locals.user as AuthenticatedChatUser | undefined;
  return user && !user.is_anonymous ? user : null;
}

async function saveConversation(
  res: Response,
  userId: string,
  requestedConversationId: string | null | undefined,
  userMessage: string,
  assistantMessage: string,
): Promise<string> {
  const client = chatClientFor(res);
  let conversationId = requestedConversationId;
  if (conversationId) {
    const { data, error } = await client.from("chat_conversations")
      .select("id").eq("id", conversationId).eq("user_id", userId).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("Conversation not found");
  } else {
    const { data, error } = await client.from("chat_conversations")
      .insert({ user_id: userId, title: userMessage.slice(0, 120) })
      .select("id").single();
    if (error) throw error;
    conversationId = data.id;
  }
  if (!conversationId) throw new Error("Conversation could not be created");

  const userMessageAt = Date.now();
  const { error: messagesError } = await client.from("chat_messages").insert([
    { conversation_id: conversationId, user_id: userId, role: "user", content: userMessage, created_at: new Date(userMessageAt).toISOString() },
    { conversation_id: conversationId, user_id: userId, role: "assistant", content: assistantMessage, created_at: new Date(userMessageAt + 1).toISOString() },
  ]);
  if (messagesError) throw messagesError;
  const { error: conversationError } = await client.from("chat_conversations")
    .update({ updated_at: new Date().toISOString() }).eq("id", conversationId).eq("user_id", userId);
  if (conversationError) throw conversationError;
  return conversationId;
}

async function getCatalogSnapshot(): Promise<CatalogSnapshot> {
  const { data: storeRows, error: storeError } = await publicSupabase
    .from("stores").select("id,name,category,location").order("name");
  if (storeError) throw storeError;
  const stores = (storeRows ?? []).filter((store) =>
    ["menswear", "fashion", "clothing", "apparel", "sneakers", "mugs", "books", "grocery", "groceries"].includes(store.category.toLowerCase()),
  );
  const storeNames = new Map(stores.map((store) => [store.id, store.name]));
  const { data: productRows, error: productError } = await publicSupabase
    .from("products")
    .select("name,category,description,price_cents,sizes,color_options,in_stock,featured,store_id")
    .eq("in_stock", true)
    .order("featured", { ascending: false })
    .order("name")
    .limit(40);
  if (productError) throw productError;
  const products = (productRows ?? [])
    .filter((product) => storeNames.has(product.store_id))
    .map((product) => ({
      name: product.name,
      category: product.category,
      description: product.description,
      priceCents: product.price_cents,
      sizes: product.sizes ?? [],
      colorOptions: product.color_options ?? [],
      inStock: product.in_stock,
      featured: product.featured,
      storeName: storeNames.get(product.store_id)!,
    }));
  return { stores, products };
}

function getCatalogContext({ stores, products }: CatalogSnapshot): string {
  const storeLines = stores.map(
    (store) => `- ${store.name} (${store.category}; ${store.location})`,
  );
  const productLines = products.map((product) => {
    const colors = product.colorOptions.map((color) => color.name).join(", ");
    const sizes = product.sizes.join(", ");
    const description = product.description.slice(0, 180);
    return `- ${product.name} | store: ${product.storeName} | category: ${product.category} | price: ${(product.priceCents / 100).toFixed(2)} KWD | sizes: ${sizes || "not listed"} | colors: ${colors || "not listed"} | ${description}`;
  });

  return [
    "Current TAPOUT stores:",
    storeLines.length ? storeLines.join("\n") : "No store records are available.",
    "Current catalog sample (only use facts listed here; prices are shown in KWD):",
    productLines.length ? productLines.join("\n") : "No in-stock products are available.",
  ].join("\n");
}

function buildFallbackReply(message: string, catalog: CatalogSnapshot): string {
  const question = message.toLocaleLowerCase();
  const isArabic = /[\u0600-\u06ff]/.test(message);
  const has = (...terms: string[]) => terms.some((term) => question.includes(term));

  if (
    has("how does tapout work", "how tapout works", "how do i shop", "how can i shop") ||
    has(
      "كيف يعمل tapout",
      "كيف أستخدم tapout",
      "كيف استخدم tapout",
      "كيف أتسوق",
      "كيف اتسوق",
      "كيف أشتري",
      "كيف اشتري",
    ) ||
    (has("tapout") && has("work", "shop"))
  ) {
    return isArabic
      ? "تصفّح متاجر TAPOUT، افتح المنتج، اختر اللون والمقاس المتاحين، ثم أضفه إلى السلة. ينشئ إتمام الطلب طلبك وإيصالاً رقمياً، لكن الدفع يبقى معلّقاً لأن الدفع الإلكتروني غير مفعّل حالياً. يمكن للزائر التسوق كضيف، ثم إنشاء حساب من الجلسة نفسها للاحتفاظ بالسلة والطلبات."
      : "Browse TAPOUT stores, open a product, choose an available color and size, and add it to your basket. Checkout creates an order and digital receipt, but payment stays pending because online payments are not enabled. Guests can shop first, then create an account from the same session to keep their basket and orders.";
  }

  if (
    has(
      "payment", "pay", "checkout", "billing",
      "الدفع", "ادفع", "الدفع الإلكتروني", "الدفع الالكتروني", "إتمام الطلب", "اتمام الطلب",
    )
  ) {
    return isArabic
      ? "يمكنك إرسال طلب تسوّق والحصول على إيصال رقمي، لكن الدفع الإلكتروني غير مفعّل حالياً. لذلك تبقى حالة الدفع معلّقة."
      : "You can submit a shopping order and receive a digital receipt, but online payment is not enabled yet. New orders remain pending payment.";
  }

  if (has("guest", "without an account", "without account", "زائر", "بدون حساب")) {
    return isArabic
      ? "يمكنك تصفّح المتاجر والمنتجات وإضافة المنتجات إلى سلتك كزائر. تُحفظ سلتك وطلباتك في Supabase ضمن جلسة الزائر، ويمكنك إنشاء حساب للاحتفاظ بها."
      : "You can browse stores and add products to your basket as a guest. Your basket and orders are stored in Supabase under your guest session; create an account to keep them.";
  }

  if (has("store", "stores", "shop", "shops", "متجر", "متاجر", "المتاجر")) {
    const stores = catalog.stores.slice(0, 5);
    if (!stores.length) {
      return isArabic
        ? "لا أستطيع تحميل قائمة المتاجر حالياً. جرّب فتح صفحة المتاجر في TAPOUT."
        : "I can’t load the store list right now. Please open the Stores page in TAPOUT.";
    }
    const list = stores
      .map((store) => `${store.name} — ${store.category}, ${store.location}`)
      .join("\n");
    return isArabic
      ? `إليك بعض المتاجر المتاحة في TAPOUT:\n${list}\n\nافتح صفحة المتاجر لاستعراض القائمة كاملة.`
      : `Here are some stores in TAPOUT:\n${list}\n\nOpen the Stores page to browse the full directory.`;
  }

  if (has("exit verification", "exit check", "security check", "التحقق عند الخروج")) {
    return isArabic
      ? "فحص الخروج في TAPOUT تجريبي ويعتمد على حالة الطلب والتحقق من المنتجات. لا يتصل حالياً بنظام دفع أو نقطة بيع أو مستشعر خروج فعلي."
      : "TAPOUT’s exit check is a demo based on order and item-verification records. It is not connected to a payment gateway, store POS, or physical exit sensor.";
  }

  const stopWords = new Set([
    "about", "available", "best", "can", "could", "do", "does", "find", "for",
    "from", "have", "help", "i", "in", "is", "it", "looking", "me", "my",
    "of", "on", "please", "recommend", "show", "some", "the", "there", "want",
    "what", "with", "you", "your", "under", "below", "less", "than", "price",
    "size", "sizes", "color", "colors", "shop", "shops", "product", "products",
    "mug", "mugs", "cup", "cups", "book", "books", "grocery", "groceries",
    "أريد", "اريد", "ابحث", "أبحث", "عن", "في", "هل", "لديكم", "مقاس", "مقاسات",
    "لون", "ألوان", "الوان", "ما", "ماذا", "من", "مع", "لو", "سمحت",
  ]);
  const translatedColors = [
    { alias: "أبيض", value: "white" },
    { alias: "ابيض", value: "white" },
    { alias: "أزرق", value: "blue" },
    { alias: "ازرق", value: "blue" },
    { alias: "أسود", value: "black" },
    { alias: "اسود", value: "black" },
    { alias: "أخضر", value: "green" },
    { alias: "اخضر", value: "green" },
    { alias: "بيج", value: "beige" },
    { alias: "كحلي", value: "navy" },
  ]
    .filter(({ alias }) => question.includes(alias))
    .map(({ value }) => value);
  const queryTerms = question
    .replace(/[^\p{L}\p{N}\s.-]/gu, " ")
    .split(/\s+/)
    .filter((term) => term.length > 2 && !stopWords.has(term));
  const terms = [...queryTerms, ...translatedColors];
  const budget = question.match(/(?:under|below|less than)\s*\$?\s*(\d+(?:\.\d+)?)/);
  const budgetValue = budget ? Number(budget[1]) : null;
  const productIntent = has(
    "product", "products", "shirt", "shirts", "shoe", "shoes", "sneaker",
    "sneakers", "dress", "dresses", "pants", "trousers", "jacket", "coat",
    "mug", "mugs", "cup", "cups", "book", "books", "grocery", "groceries",
    "clothing", "apparel", "size", "sizes", "color", "colors", "price",
    "find", "looking for", "recommend", "show me", "كم سعر", "مقاس", "لون",
    "قميص", "قمصان", "تيشيرت", "حذاء", "أحذية", "احذية", "ملابس",
    "بنطال", "بنطلون", "جاكيت", "فستان", "فساتين", "معطف",
    "كوب", "أكواب", "اكواب", "كتاب", "كتب", "بقالة", "خضار",
    "ابحث", "أبحث", "أريد", "اريد", "اعرض",
  );
  const categoryHint = [
    { aliases: ["shirt", "shirts", "قميص", "قمصان", "تيشيرت"], pattern: /shirt|polo|overshirt|tee/i },
    { aliases: ["shoe", "shoes", "sneaker", "sneakers", "حذاء", "أحذية", "احذية"], pattern: /shoe|sneaker|trainer/i },
    { aliases: ["dress", "dresses", "فستان", "فساتين"], pattern: /dress/i },
    { aliases: ["pants", "trousers", "بنطال", "بنطلون"], pattern: /pant|trouser|chino/i },
    { aliases: ["jacket", "coat", "جاكيت", "معطف"], pattern: /jacket|coat|outerwear/i },
    { aliases: ["mug", "mugs", "cup", "cups", "كوب", "أكواب", "اكواب"], pattern: /mug|cup|drinkware/i },
    { aliases: ["book", "books", "كتاب", "كتب"], pattern: /book|reading/i },
    { aliases: ["grocery", "groceries", "بقالة", "خضار"], pattern: /grocery|groceries|produce|food|pantry/i },
  ].find(({ aliases }) => aliases.some((alias) => question.includes(alias)));
  const matches = catalog.products
    .map((product) => {
      const searchable = [
        product.name,
        product.category,
        product.description,
        product.storeName,
        ...product.sizes,
        ...product.colorOptions.map((color) => color.name),
      ].join(" ").toLocaleLowerCase();
      const score = terms.reduce(
        (total, term) => total + (searchable.includes(term) ? 1 : 0),
        0,
      ) + (categoryHint && categoryHint.pattern.test(`${product.name} ${product.category}`) ? 3 : 0);
      return { product, score };
    })
    .filter(({ product, score }) => {
      const withinBudget = budgetValue === null || product.priceCents / 100 <= budgetValue;
      return withinBudget && (score > 0 || (productIntent && terms.length === 0));
    })
    .sort((a, b) => b.score - a.score || Number(b.product.featured) - Number(a.product.featured))
    .slice(0, 3)
    .map(({ product }) => {
      const sizes = product.sizes.length ? product.sizes.join(", ") : "not listed";
      const colors = product.colorOptions.map((color) => color.name).join(", ") || "not listed";
      return `- ${product.name} at ${product.storeName} — ${(product.priceCents / 100).toFixed(2)} KWD; sizes: ${sizes}; colors: ${colors}`;
    });

  if (productIntent && matches.length) {
    const itemList = matches.join("\n");
    return isArabic
      ? `وجدت هذه الخيارات المتوفرة في الكتالوج الحالي:\n${itemList.replaceAll("; sizes:", "؛ المقاسات:").replaceAll("; colors:", "؛ الألوان:")}\n\nيمكنك فتح المنتج في TAPOUT لرؤية تفاصيله.`
      : `Here are matching in-stock items from the current catalog:\n${itemList}\n\nOpen a product in TAPOUT to see its details.`;
  }

  return isArabic
    ? "أستطيع مساعدتك في العثور على متاجر الأزياء والأحذية والأكواب والكتب والبقالة، ومقارنة المنتجات والأسعار."
    : "I can help you find fashion, sneaker, mug, book, and grocery stores, compare products, and check prices.";
}

router.use(optionalAuth);

router.get("/chatbot/conversations/latest", async (_req, res): Promise<void> => {
  const user = signedInUser(res);
  if (!user) {
    res.json(GetLatestChatConversationResponse.parse({ conversationId: null, messages: [] }));
    return;
  }
  const client = chatClientFor(res);
  const { data: conversation, error: conversationError } = await client
    .from("chat_conversations")
    .select("id")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (conversationError) throw conversationError;
  if (!conversation) {
    res.json(GetLatestChatConversationResponse.parse({ conversationId: null, messages: [] }));
    return;
  }
  const { data: rows, error: messagesError } = await client
    .from("chat_messages")
    .select("role,content")
    .eq("conversation_id", conversation.id)
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(16);
  if (messagesError) throw messagesError;
  res.json(GetLatestChatConversationResponse.parse({
    conversationId: conversation.id,
    messages: (rows ?? []).reverse(),
  }));
});

router.post("/chatbot/message", chatRateLimit, async (req, res): Promise<void> => {
  const apiKey = process.env.GEMINI_API_KEY;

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
  const user = signedInUser(res);
  let contextMessages: ChatMessage[] = messages;
  if (user && parsed.data.conversationId) {
    const client = chatClientFor(res);
    const { data: conversation, error: conversationError } = await client
      .from("chat_conversations")
      .select("id")
      .eq("id", parsed.data.conversationId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (conversationError) throw conversationError;
    if (!conversation) {
      res.status(404).json({ error: "Conversation not found" });
      return;
    }
    const { data: rows, error: messagesError } = await client
      .from("chat_messages")
      .select("role,content")
      .eq("conversation_id", conversation.id)
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(15);
    if (messagesError) throw messagesError;
    contextMessages = [...(rows ?? []).reverse() as ChatMessage[], latestMessage];
  }

  let catalog: CatalogSnapshot = { stores: [], products: [] };
  try {
    catalog = await getCatalogSnapshot();
  } catch (error) {
    req.log.warn(
      { errorType: error instanceof Error ? error.name : "UnknownError" },
      "Could not load catalog for chatbot",
    );
  }

  const fallbackQuery = [
    ...contextMessages.slice(0, -1).filter((message) => message.role === "user").slice(-1),
    latestMessage,
  ]
    .map((message) => message.content)
    .join(" ");
  const respondWithReply = async (reply: string): Promise<void> => {
    const safeReply = reply.length > 1200 ? `${reply.slice(0, 1197)}...` : reply;
    let conversationId: string | null = null;
    if (user) {
      try {
        conversationId = await saveConversation(
          res,
          user.id,
          parsed.data.conversationId,
          latestMessage.content,
          safeReply,
        );
      } catch (error) {
        req.log.error(
          { errorType: error instanceof Error ? error.name : "UnknownError" },
          "Could not save chatbot conversation",
        );
        res.status(503).json({ error: "The reply could not be saved. Please try again." });
        return;
      }
    }
    res.json(SendChatbotMessageResponse.parse({ reply: safeReply, conversationId }));
  };
  const useCatalogFallback = async () => {
    const reply = buildFallbackReply(fallbackQuery, catalog);
    await respondWithReply(reply);
  };

  if (!apiKey || Date.now() < geminiQuotaBlockedUntil) {
    await useCatalogFallback();
    return;
  }

  try {
    const catalogContext = getCatalogContext(catalog);
    const ai = new GoogleGenAI({ apiKey });
    const result = await ai.models.generateContent({
      model,
      contents: contextMessages.map((message) => ({
        role: message.role === "assistant" ? "model" : "user",
        parts: [{ text: message.content }],
      })),
      config: {
        systemInstruction: [
          "You are TAPOUT's helpful shopping assistant. Answer in the same language as the latest user message, including Arabic when the user writes in Arabic.",
          "Help shoppers discover fashion, sneaker, mug, book, and grocery stores, products, and how TAPOUT works. Use only the current catalog context supplied below; it is a sample, so never claim it includes every product.",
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

    await respondWithReply(reply);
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
      geminiQuotaBlockedUntil = Date.now() + 5 * 60 * 1000;
    }
    await useCatalogFallback();
  }
});

export default router;
