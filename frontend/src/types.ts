export type OutfitCategory = 'College' | 'Casual' | 'Party' | 'Vacation' | 'Formal';

export type WishlistStatus =
  | 'want_to_buy'
  | 'already_own'
  | 'purchased'
  | 'looking_for_alternative';

export interface BoundingBox {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}

export interface User {
  id: string;
  email: string;
  name: string;
  currency: string;
  price_alerts_enabled: boolean;
  email_notifications_enabled: boolean;
  created_at: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface Collection {
  id: string;
  name: string;
  sort_order: number;
  outfit_count: number;
  created_at: string;
}

export interface UploadedImage {
  id: string;
  original_filename: string;
  content_type: string;
  file_size: number;
  width: number;
  height: number;
  image_url: string;
  ai_status: string;
  ai_summary?: string | null;
  created_at: string;
}

export interface DetectedItemDraft {
  category: string;
  label: string;
  color?: string | null;
  pattern?: string | null;
  style?: string | null;
  uncertain: boolean;
  uncertainty_reason?: string | null;
  bbox?: BoundingBox | null;
  crop_url?: string | null;
}

export interface AnalyzeUploadResponse {
  image: UploadedImage;
  suggested_name: string;
  suggested_category?: OutfitCategory | null;
  detected_items: DetectedItemDraft[];
  ai_warning?: string | null;
}

export interface Product {
  id: string;
  title: string;
  retailer: string;
  url: string;
  image_url?: string | null;
  price_inr?: number | null;
  currency: string;
  price_status: 'verified_current' | 'cached' | 'user_entered' | 'unverified_search' | string;
  availability: string;
  category?: string | null;
  color?: string | null;
  pattern?: string | null;
  style?: string | null;
  source_attribution: string;
  last_checked_at: string;
}

export interface StoreFinding {
  product: Product;
  app: string;
  price_inr: number;
  rate_tier: 'min' | 'mid' | 'max';
  rate_label: string;
  delivery_note: string;
  is_selected: boolean;
}

export interface SearchResultCard {
  product: Product;
  group: 'closest_match' | 'cheapest_alternative' | 'best_value' | 'retailer_search';
  group_label: string;
  match_reason: string;
  similarity_score: number;
}

export interface ProductDiscoveryResponse {
  query_summary: string;
  closest_match: SearchResultCard[];
  cheapest_alternative: SearchResultCard[];
  best_value: SearchResultCard[];
  retailer_search_links: SearchResultCard[];
  disclaimer: string;
}

export interface Purchase {
  id: string;
  recorded_amount_inr: number;
  purchased_at: string;
  notes?: string | null;
}

export interface LinkedOutfitRef {
  id: string;
  name: string;
  category?: string | null;
}

export interface WishlistItem {
  id: string;
  status: WishlistStatus;
  target_price_inr?: number | null;
  price_alert_triggered: boolean;
  notes?: string | null;
  saved_at: string;
  updated_at: string;
  product: Product;
  purchase?: Purchase | null;
  linked_outfits: LinkedOutfitRef[];
}

export interface OutfitItem {
  id: string;
  outfit_id: string;
  source_image_id?: string | null;
  source_image_url?: string | null;
  sort_order: number;
  category: string;
  label: string;
  color?: string | null;
  pattern?: string | null;
  style?: string | null;
  uncertain: boolean;
  uncertainty_reason?: string | null;
  bbox?: BoundingBox | null;
  crop_url?: string | null;
  preview_image_url?: string | null;
  target_budget_inr?: number | null;
  selected_wishlist_item_id?: string | null;
  selected_wishlist_item?: WishlistItem | null;
  store_findings: StoreFinding[];
  user_corrected: boolean;
  created_at: string;
}

export interface OutfitBudgetSummary {
  overall_budget_inr?: number | null;
  total_estimated_cost_inr: number;
  amount_spent_inr: number;
  pending_cost_inr: number;
  budget_delta_inr?: number | null;
  total_items: number;
  completed_items: number;
  owned_items: number;
  purchased_items: number;
  pending_items: number;
  unassigned_items: number;
  completion_percent: number;
  summary_message: string;
  calculation_explanation: string;
}

export interface Outfit {
  id: string;
  name: string;
  category?: OutfitCategory | null;
  collection_id?: string | null;
  collection_name?: string | null;
  primary_image_id?: string | null;
  primary_image_url?: string | null;
  budget_inr?: number | null;
  notes?: string | null;
  items: OutfitItem[];
  linked_wishlist_items: WishlistItem[];
  budget_summary: OutfitBudgetSummary;
  created_at: string;
  updated_at: string;
}

export interface DashboardSummary {
  total_outfits: number;
  total_wishlist_items: number;
  total_pending_cost_inr: number;
  total_spent_inr: number;
  price_alerts_count: number;
  recent_outfits: Outfit[];
  recent_uploads: UploadedImage[];
}

export interface AssistantCommandResponse {
  reply: string;
  action: string;
  created_outfit_id?: string | null;
  updated_outfit_id?: string | null;
  collection_id?: string | null;
  filter_max_budget?: number | null;
  reset_filters: boolean;
  tags: string[];
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  attachmentName?: string;
  attachmentThumbUrl?: string;
  tags?: string[];
}

export const ITEM_CATEGORIES = [
  'Top',
  'Bottom',
  'Dress / One-piece',
  'Outerwear',
  'Footwear',
  'Bag',
  'Jewellery',
  'Scarf',
  'Accessory',
  'Uncertain',
] as const;

export const OUTFIT_CATEGORIES: OutfitCategory[] = [
  'College',
  'Casual',
  'Party',
  'Vacation',
  'Formal',
];

export const WISHLIST_STATUS_META: Record<
  WishlistStatus,
  { label: string; badgeClass: string }
> = {
  want_to_buy: {
    label: 'Want to buy',
    badgeClass: 'bg-[#E9DEF8] text-[#4D3D6D] border-[#BCAAD8]/60',
  },
  already_own: {
    label: 'Already own',
    badgeClass: 'bg-[#95F8A7] text-[#00210A] border-[#006D30]/20',
  },
  purchased: {
    label: 'Purchased',
    badgeClass: 'bg-[#392B51] text-[#FEF7FF] border-[#392B51]',
  },
  looking_for_alternative: {
    label: 'Looking for alternative',
    badgeClass: 'bg-[#FFDCC3] text-[#2F1500] border-[#904D00]/20',
  },
};

export function formatINR(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value);
}

export function getOutfitMinTotal(outfit: Outfit): number {
  return outfit.items.reduce((sum, item) => {
    if (item.selected_wishlist_item?.status === 'already_own') return sum;
    if (item.selected_wishlist_item?.product.price_inr !== null && item.selected_wishlist_item?.product.price_inr !== undefined) {
      return sum + item.selected_wishlist_item.product.price_inr;
    }
    if (item.store_findings && item.store_findings.length > 0) {
      return sum + item.store_findings[0].price_inr;
    }
    return sum;
  }, 0);
}

export function getOutfitMaxTotal(outfit: Outfit): number {
  return outfit.items.reduce((sum, item) => {
    if (item.store_findings && item.store_findings.length > 0) {
      return sum + item.store_findings[item.store_findings.length - 1].price_inr;
    }
    return sum;
  }, 0);
}

export function roundUpStep(val: number, step: 1 | 100 | 500): number {
  if (step === 1) return Math.round(val);
  return Math.ceil(val / step) * step;
}
