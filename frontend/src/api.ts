import type {
  AnalyzeUploadResponse,
  AssistantCommandResponse,
  AuthResponse,
  BoundingBox,
  Collection,
  DashboardSummary,
  Outfit,
  OutfitCategory,
  ProductDiscoveryResponse,
  UploadedImage,
  User,
  WishlistItem,
  WishlistStatus,
} from './types';

const TOKEN_KEY = 'lookloop_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function authMediaUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  if (!url.startsWith('/api/media/')) return url;
  const token = getStoredToken();
  if (!token) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}token=${encodeURIComponent(token)}`;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { ...init, headers });
  if (res.status === 204) {
    return undefined as T;
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const detail =
      typeof data === 'object' && data !== null && 'detail' in data
        ? String((data as { detail: unknown }).detail)
        : `Request failed (${res.status})`;
    throw new Error(detail);
  }
  return data as T;
}

export const api = {
  // Auth & Account
  signup: (payload: { name: string; email: string; password: string }) =>
    request<AuthResponse>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (payload: { email: string; password: string }) =>
    request<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  demoLogin: () =>
    request<AuthResponse>('/api/auth/demo', { method: 'POST' }),
  getAccount: () => request<User>('/api/account'),
  updateAccount: (payload: {
    name?: string;
    price_alerts_enabled?: boolean;
    email_notifications_enabled?: boolean;
  }) =>
    request<User>('/api/account', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteAccount: () =>
    request<void>('/api/account', { method: 'DELETE' }),

  // Dashboard
  getDashboard: () => request<DashboardSummary>('/api/dashboard'),

  // Collections (Vibe Folders)
  listCollections: () => request<Collection[]>('/api/collections'),
  createCollection: (name: string) =>
    request<Collection>('/api/collections', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  updateCollection: (collectionId: string, name: string) =>
    request<Collection>(`/api/collections/${collectionId}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    }),
  deleteCollection: (collectionId: string) =>
    request<void>(`/api/collections/${collectionId}`, { method: 'DELETE' }),

  // Uploads & AI
  analyzeUpload: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<AnalyzeUploadResponse>('/api/uploads/analyze', {
      method: 'POST',
      body: fd,
    });
  },
  uploadQuick: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<UploadedImage>('/api/uploads/quick', {
      method: 'POST',
      body: fd,
    });
  },
  listUploads: () => request<UploadedImage[]>('/api/uploads'),
  deleteUpload: (imageId: string) =>
    request<void>(`/api/uploads/${imageId}`, { method: 'DELETE' }),

  // Outfits
  listOutfits: (category?: string) => {
    const params = category && category !== 'All' ? `?category=${encodeURIComponent(category)}` : '';
    return request<Outfit[]>(`/api/outfits${params}`);
  },
  getOutfit: (outfitId: string) => request<Outfit>(`/api/outfits/${outfitId}`),
  createOutfit: (payload: {
    name: string;
    category?: OutfitCategory | null;
    collection_id?: string | null;
    primary_image_id?: string | null;
    budget_inr?: number | null;
    notes?: string | null;
    items: Array<{
      source_image_id?: string | null;
      category: string;
      label: string;
      color?: string | null;
      pattern?: string | null;
      style?: string | null;
      uncertain?: boolean;
      uncertainty_reason?: string | null;
      bbox?: BoundingBox | null;
      manual_crop?: boolean;
      target_budget_inr?: number | null;
      selected_wishlist_item_id?: string | null;
    }>;
  }) =>
    request<Outfit>('/api/outfits', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateOutfit: (
    outfitId: string,
    payload: {
      name?: string;
      category?: OutfitCategory | null;
      clear_category?: boolean;
      collection_id?: string | null;
      clear_collection?: boolean;
      budget_inr?: number | null;
      clear_budget?: boolean;
      notes?: string;
    }
  ) =>
    request<Outfit>(`/api/outfits/${outfitId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  lockLowestBundle: (outfitId: string) =>
    request<Outfit>(`/api/outfits/${outfitId}/lock-lowest`, { method: 'POST' }),
  duplicateOutfit: (outfitId: string) =>
    request<Outfit>(`/api/outfits/${outfitId}/duplicate`, { method: 'POST' }),
  deleteOutfit: (outfitId: string) =>
    request<void>(`/api/outfits/${outfitId}`, { method: 'DELETE' }),

  // Outfit Items
  addOutfitItem: (
    outfitId: string,
    payload: {
      source_image_id?: string | null;
      category: string;
      label: string;
      color?: string | null;
      pattern?: string | null;
      style?: string | null;
      uncertain?: boolean;
      uncertainty_reason?: string | null;
      bbox?: BoundingBox | null;
      manual_crop?: boolean;
      target_budget_inr?: number | null;
      selected_wishlist_item_id?: string | null;
    }
  ) =>
    request<Outfit>(`/api/outfits/${outfitId}/items`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateOutfitItem: (
    outfitId: string,
    itemId: string,
    payload: {
      category?: string;
      label?: string;
      color?: string | null;
      pattern?: string | null;
      style?: string | null;
      uncertain?: boolean;
      uncertainty_reason?: string | null;
      bbox?: BoundingBox | null;
      manual_crop?: boolean;
      target_budget_inr?: number | null;
      clear_target_budget?: boolean;
      selected_wishlist_item_id?: string | null;
      clear_selected_product?: boolean;
    }
  ) =>
    request<Outfit>(`/api/outfits/${outfitId}/items/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  duplicateOutfitItem: (outfitId: string, itemId: string) =>
    request<Outfit>(`/api/outfits/${outfitId}/items/${itemId}/duplicate`, {
      method: 'POST',
    }),
  reorderOutfitItems: (outfitId: string, itemIds: string[]) =>
    request<Outfit>(`/api/outfits/${outfitId}/items/reorder`, {
      method: 'POST',
      body: JSON.stringify({ item_ids: itemIds }),
    }),
  deleteOutfitItem: (outfitId: string, itemId: string) =>
    request<Outfit>(`/api/outfits/${outfitId}/items/${itemId}`, {
      method: 'DELETE',
    }),

  // Product Discovery
  searchProducts: (params: {
    q: string;
    category?: string | null;
    color?: string | null;
    pattern?: string | null;
    style?: string | null;
    max_price_inr?: number | null;
  }) => {
    const sp = new URLSearchParams();
    if (params.q) sp.set('q', params.q);
    if (params.category) sp.set('category', params.category);
    if (params.color) sp.set('color', params.color);
    if (params.pattern) sp.set('pattern', params.pattern);
    if (params.style) sp.set('style', params.style);
    if (params.max_price_inr !== undefined && params.max_price_inr !== null) {
      sp.set('max_price_inr', String(params.max_price_inr));
    }
    return request<ProductDiscoveryResponse>(`/api/products/search?${sp.toString()}`);
  },

  // Wishlist
  listWishlist: (status?: string) => {
    const params = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : '';
    return request<WishlistItem[]>(`/api/wishlist${params}`);
  },
  saveToWishlist: (payload: {
    product_id: string;
    status?: WishlistStatus;
    target_price_inr?: number | null;
    outfit_ids?: string[];
    outfit_item_id?: string | null;
    recorded_amount_inr?: number | null;
    notes?: string | null;
  }) =>
    request<WishlistItem>('/api/wishlist', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  addManualProduct: (payload: {
    title: string;
    retailer: string;
    url: string;
    image_url?: string | null;
    price_inr?: number | null;
    availability?: string;
    category?: string | null;
    color?: string | null;
    pattern?: string | null;
    style?: string | null;
    target_price_inr?: number | null;
    status?: WishlistStatus;
    outfit_ids?: string[];
    outfit_item_id?: string | null;
    recorded_amount_inr?: number | null;
    notes?: string | null;
  }) =>
    request<WishlistItem>('/api/wishlist/manual', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateWishlistItem: (
    wishlistItemId: string,
    payload: {
      status?: WishlistStatus;
      target_price_inr?: number | null;
      clear_target_price?: boolean;
      notes?: string;
      recorded_amount_inr?: number | null;
      outfit_ids?: string[];
      price_inr?: number | null;
      availability?: string;
    }
  ) =>
    request<WishlistItem>(`/api/wishlist/${wishlistItemId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteWishlistItem: (wishlistItemId: string) =>
    request<void>(`/api/wishlist/${wishlistItemId}`, { method: 'DELETE' }),

  // Nila AI Command
  assistantCommand: (payload: {
    command: string;
    image_id?: string | null;
    active_outfit_id?: string | null;
    active_collection_id?: string | null;
  }) =>
    request<AssistantCommandResponse>('/api/assistant/command', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
