import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Order, Product, Store } from "@workspace/api-client-react";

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

export type GuestOrder = Omit<Order, "checkoutUrl" | "paymentEmail"> & {
  paymentEmail?: string | null;
  guestAccessToken: string;
};

interface GuestData {
  cart: GuestCart;
  favoriteStoreIds: string[];
  favoriteProductIds: string[];
  orders: GuestOrder[];
}

const emptyData: GuestData = {
  cart: { storeId: null, storeName: null, items: [] },
  favoriteStoreIds: [],
  favoriteProductIds: [],
  orders: [],
};

const guestStorageKey = "tapout_guest_state_v1";

function receiptFields(order: Order): Omit<Order, "checkoutUrl"> {
  const receipt = { ...order };
  delete receipt.checkoutUrl;
  return receipt;
}

function loadGuestData(): GuestData {
  if (typeof window === "undefined") return emptyData;
  try {
    const stored = window.localStorage.getItem(guestStorageKey);
    if (!stored) return emptyData;
    const parsed = JSON.parse(stored) as Partial<GuestData>;
    return {
      cart: parsed.cart ?? emptyData.cart,
      favoriteStoreIds: Array.isArray(parsed.favoriteStoreIds) ? parsed.favoriteStoreIds : [],
      favoriteProductIds: Array.isArray(parsed.favoriteProductIds) ? parsed.favoriteProductIds : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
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
  addGuestOrder: (order: Order, guestAccessToken: string) => void;
  updateGuestOrder: (order: Order) => void;
}

const GuestStoreContext = createContext<GuestStoreContextValue | null>(null);

export function GuestStoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<GuestData>(loadGuestData);

  useEffect(() => {
    try {
      const persistable: GuestData = {
        ...data,
        orders: data.orders.map((order) => {
          const savedOrder = { ...order };
          delete savedOrder.paymentEmail;
          return savedOrder;
        }),
      };
      window.localStorage.setItem(guestStorageKey, JSON.stringify(persistable));
    } catch {
      // The in-memory guest session remains usable if browser storage is unavailable.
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

  const addGuestOrder = useCallback((order: Order, guestAccessToken: string) => {
    const receipt = receiptFields(order);
    setData((prev) => ({
      ...prev,
      cart: { storeId: null, storeName: null, items: [] },
      orders: [
        { ...receipt, guestAccessToken },
        ...prev.orders.filter((existing) => existing.id !== order.id),
      ],
    }));
  }, []);

  const updateGuestOrder = useCallback((order: Order) => {
    const receipt = receiptFields(order);
    setData((prev) => ({
      ...prev,
      orders: prev.orders.map((existing) =>
        existing.id === order.id
          ? {
              ...receipt,
              guestAccessToken: existing.guestAccessToken,
              ...(order.checkoutMessage ? { checkoutMessage: order.checkoutMessage } : {}),
            }
          : existing,
      ),
    }));
  }, []);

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
      addGuestOrder,
      updateGuestOrder,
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
    addGuestOrder,
    updateGuestOrder,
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
