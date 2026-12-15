import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Product, Store } from "@workspace/api-client-react";

export interface GuestCartItem {
  product: Product;
  size: string;
  color: string;
  quantity: number;
}

export interface GuestCart {
  storeId: string | null;
  storeName: string | null;
  items: GuestCartItem[];
}

export interface GuestOrderItem {
  id: number;
  productId: string;
  name: string;
  imageUrl: string;
  unit: string;
  size: string;
  color: string;
  price: number;
  quantity: number;
  lineTotal: number;
  verifiedAt: string | null;
}

export interface GuestOrder {
  id: string;
  orderNumber: string;
  store: { id: string; name: string };
  status: string;
  paymentStatus: "pending" | "paid";
  subtotal: number;
  total: number;
  createdAt: string;
  items: GuestOrderItem[];
}

interface GuestData {
  cart: GuestCart;
  favoriteStoreIds: string[];
  favoriteProductIds: string[];
  orders: GuestOrder[];
}

const STORAGE_KEY = "tapout-guest-data-v1";

const emptyData: GuestData = {
  cart: { storeId: null, storeName: null, items: [] },
  favoriteStoreIds: [],
  favoriteProductIds: [],
  orders: [],
};

function loadGuestData(): GuestData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyData;
    const parsed = JSON.parse(raw) as Partial<GuestData>;
    return {
      cart: {
        storeId: parsed.cart?.storeId ?? null,
        storeName: parsed.cart?.storeName ?? null,
        items: Array.isArray(parsed.cart?.items)
          ? parsed.cart.items.map((item) => ({
              ...item,
              size: item.size ?? item.product.sizes?.[0] ?? "One Size",
              color: item.color ?? item.product.colorOptions?.[0]?.value ?? "original",
            }))
          : [],
      },
      favoriteStoreIds: Array.isArray(parsed.favoriteStoreIds)
        ? parsed.favoriteStoreIds
        : [],
      favoriteProductIds: Array.isArray(parsed.favoriteProductIds)
        ? parsed.favoriteProductIds
        : [],
      orders: Array.isArray(parsed.orders)
        ? parsed.orders.map((order) => ({
            ...order,
            items: Array.isArray(order.items)
              ? order.items.map((item) => ({
                  ...item,
                  size: item.size ?? "One Size",
                  color: item.color ?? "Original",
                }))
              : [],
          }))
        : [],
    };
  } catch {
    return emptyData;
  }
}

interface GuestStoreContextValue {
  cart: GuestCart & { itemCount: number; subtotal: number };
  favoriteStoreIds: string[];
  favoriteProductIds: string[];
  orders: GuestOrder[];
  addToCart: (product: Product, size: string, color: string, storeName?: string) => void;
  selectStore: (store: Store) => void;
  updateQuantity: (productId: string, size: string, color: string, quantity: number) => void;
  removeFromCart: (productId: string, size: string, color: string) => void;
  clearCart: () => void;
  toggleFavoriteStore: (storeId: string) => void;
  toggleFavoriteProduct: (productId: string) => void;
  checkoutGuest: () => GuestOrder | null;
}

const GuestStoreContext = createContext<GuestStoreContextValue | null>(null);

export function GuestStoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<GuestData>(loadGuestData);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Ignore storage quota errors
    }
  }, [data]);

  const selectStore = useCallback((store: Store) => {
    setData((prev) => ({
      ...prev,
      cart:
        prev.cart.storeId === store.id
          ? { ...prev.cart, storeName: store.name }
          : { storeId: store.id, storeName: store.name, items: [] },
    }));
  }, []);

  const addToCart = useCallback((product: Product, size: string, color: string, storeName?: string) => {
    setData((prev) => {
      const sameStore = prev.cart.storeId === product.storeId;
      const baseItems = sameStore ? prev.cart.items : [];
      const existing = baseItems.find((i) => i.product.id === product.id && i.size === size && i.color === color);
      const nextItems = existing
        ? baseItems.map((i) =>
            i.product.id === product.id && i.size === size && i.color === color ? { ...i, quantity: i.quantity + 1 } : i,
          )
        : [...baseItems, { product, size, color, quantity: 1 }];
      return {
        ...prev,
        cart: {
          storeId: product.storeId,
          storeName:
            storeName ?? (sameStore ? prev.cart.storeName : null) ?? product.storeId,
          items: nextItems,
        },
      };
    });
  }, []);

  const updateQuantity = useCallback((productId: string, size: string, color: string, quantity: number) => {
    setData((prev) => {
      const nextItems =
        quantity <= 0
          ? prev.cart.items.filter((i) => i.product.id !== productId || i.size !== size || i.color !== color)
          : prev.cart.items.map((i) =>
              i.product.id === productId && i.size === size && i.color === color ? { ...i, quantity } : i,
            );
      return { ...prev, cart: { ...prev.cart, items: nextItems } };
    });
  }, []);

  const removeFromCart = useCallback((productId: string, size: string, color: string) => {
    setData((prev) => ({
      ...prev,
      cart: {
        ...prev.cart,
        items: prev.cart.items.filter((i) => i.product.id !== productId || i.size !== size || i.color !== color),
      },
    }));
  }, []);

  const clearCart = useCallback(() => {
    setData((prev) => ({
      ...prev,
      cart: { storeId: null, storeName: null, items: [] },
    }));
  }, []);

  const toggleFavoriteStore = useCallback((storeId: string) => {
    setData((prev) => {
      const exists = prev.favoriteStoreIds.includes(storeId);
      return {
        ...prev,
        favoriteStoreIds: exists
          ? prev.favoriteStoreIds.filter((id) => id !== storeId)
          : [...prev.favoriteStoreIds, storeId],
      };
    });
  }, []);

  const toggleFavoriteProduct = useCallback((productId: string) => {
    setData((prev) => {
      const exists = prev.favoriteProductIds.includes(productId);
      return {
        ...prev,
        favoriteProductIds: exists
          ? prev.favoriteProductIds.filter((id) => id !== productId)
          : [...prev.favoriteProductIds, productId],
      };
    });
  }, []);

  const checkoutGuest = useCallback((): GuestOrder | null => {
    if (!data.cart.storeId || data.cart.items.length === 0) return null;
    const subtotal = data.cart.items.reduce(
      (sum, item) => sum + item.product.price * item.quantity,
      0,
    );
    const id = `guest-${Date.now()}`;
    const orderNumber = `TAP-G${String(Date.now()).slice(-6)}`;
    const order: GuestOrder = {
      id,
      orderNumber,
      store: {
        id: data.cart.storeId,
        name: data.cart.storeName ?? data.cart.storeId,
      },
      status: "submitted",
      paymentStatus: "pending",
      subtotal,
      total: subtotal,
      createdAt: new Date().toISOString(),
      items: data.cart.items.map((item, idx) => {
        const selectedColor = item.product.colorOptions.find((option) => option.value === item.color);
        return {
          id: idx + 1,
          productId: item.product.id,
          name: item.product.name,
          imageUrl: selectedColor?.imageUrl ?? item.product.imageUrl,
          unit: item.product.unit,
          size: item.size,
          color: selectedColor?.name ?? "Original",
          price: item.product.price,
          quantity: item.quantity,
          lineTotal: item.product.price * item.quantity,
          verifiedAt: null,
        };
      }),
    };
    setData((prev) => ({
      ...prev,
      cart: { storeId: null, storeName: null, items: [] },
      orders: [order, ...prev.orders],
    }));
    return order;
  }, [data.cart]);

  const value = useMemo<GuestStoreContextValue>(() => {
    const itemCount = data.cart.items.reduce((sum, i) => sum + i.quantity, 0);
    const subtotal = data.cart.items.reduce(
      (sum, i) => sum + i.product.price * i.quantity,
      0,
    );
    return {
      cart: { ...data.cart, itemCount, subtotal },
      favoriteStoreIds: data.favoriteStoreIds,
      favoriteProductIds: data.favoriteProductIds,
      orders: data.orders,
      addToCart,
      selectStore,
      updateQuantity,
      removeFromCart,
      clearCart,
      toggleFavoriteStore,
      toggleFavoriteProduct,
      checkoutGuest,
    };
  }, [
    data,
    addToCart,
    selectStore,
    updateQuantity,
    removeFromCart,
    clearCart,
    toggleFavoriteStore,
    toggleFavoriteProduct,
    checkoutGuest,
  ]);

  return (
    <GuestStoreContext.Provider value={value}>
      {children}
    </GuestStoreContext.Provider>
  );
}

export function useGuestStore() {
  const ctx = useContext(GuestStoreContext);
  if (!ctx) {
    throw new Error("useGuestStore must be used inside GuestStoreProvider.");
  }
  return ctx;
}
