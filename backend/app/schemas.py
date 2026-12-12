from datetime import datetime
from typing import Literal, Optional
from pydantic import BaseModel, Field


ITEM_CATEGORIES = (
    "Top",
    "Bottom",
    "Dress / One-piece",
    "Outerwear",
    "Footwear",
    "Bag",
    "Jewellery",
    "Scarf",
    "Accessory",
    "Uncertain",
)

OUTFIT_CATEGORIES = ("College", "Casual", "Party", "Vacation", "Formal")

WISHLIST_STATUSES = (
    "want_to_buy",
    "already_own",
    "purchased",
    "looking_for_alternative",
)


class BoundingBox(BaseModel):
    ymin: int = Field(ge=0, le=1000)
    xmin: int = Field(ge=0, le=1000)
    ymax: int = Field(ge=0, le=1000)
    xmax: int = Field(ge=0, le=1000)


# --- Auth & User ---
class SignupRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=6, max_length=128)


class LoginRequest(BaseModel):
    email: str
    password: str


class UserOut(BaseModel):
    id: str
    email: str
    name: str
    currency: str
    price_alerts_enabled: bool
    email_notifications_enabled: bool
    created_at: datetime


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class UpdateSettingsRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    price_alerts_enabled: Optional[bool] = None
    email_notifications_enabled: Optional[bool] = None


# --- Images & AI Breakdown ---
class DetectedItemDraft(BaseModel):
    category: str
    label: str
    color: Optional[str] = None
    pattern: Optional[str] = None
    style: Optional[str] = None
    uncertain: bool = False
    uncertainty_reason: Optional[str] = None
    bbox: Optional[BoundingBox] = None
    crop_url: Optional[str] = None


class UploadedImageOut(BaseModel):
    id: str
    original_filename: str
    content_type: str
    file_size: int
    width: int
    height: int
    image_url: str
    ai_status: str
    ai_summary: Optional[str] = None
    created_at: datetime


class AnalyzeUploadResponse(BaseModel):
    image: UploadedImageOut
    suggested_name: str
    suggested_category: Optional[str] = None
    detected_items: list[DetectedItemDraft]
    ai_warning: Optional[str] = None


# --- Products & Discovery ---
class ProductOut(BaseModel):
    id: str
    title: str
    retailer: str
    url: str
    image_url: Optional[str] = None
    price_inr: Optional[float] = None
    currency: str = "INR"
    price_status: str
    availability: str
    category: Optional[str] = None
    color: Optional[str] = None
    pattern: Optional[str] = None
    style: Optional[str] = None
    source_attribution: str
    last_checked_at: datetime


class SearchResultCard(BaseModel):
    product: ProductOut
    group: Literal["closest_match", "cheapest_alternative", "best_value", "retailer_search"]
    group_label: str
    match_reason: str
    similarity_score: float


class ProductDiscoveryResponse(BaseModel):
    query_summary: str
    closest_match: list[SearchResultCard]
    cheapest_alternative: list[SearchResultCard]
    best_value: list[SearchResultCard]
    retailer_search_links: list[SearchResultCard]
    disclaimer: str


class ManualProductCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    retailer: str = Field(min_length=1, max_length=80)
    url: str = Field(min_length=4, max_length=1500)
    image_url: Optional[str] = None
    price_inr: Optional[float] = Field(default=None, ge=0)
    availability: str = "check_retailer"
    category: Optional[str] = None
    color: Optional[str] = None
    pattern: Optional[str] = None
    style: Optional[str] = None
    target_price_inr: Optional[float] = Field(default=None, ge=0)
    status: Literal["want_to_buy", "already_own", "purchased", "looking_for_alternative"] = "want_to_buy"
    outfit_ids: list[str] = Field(default_factory=list)
    outfit_item_id: Optional[str] = None
    recorded_amount_inr: Optional[float] = Field(default=None, ge=0)
    notes: Optional[str] = None


# --- Wishlist & Purchases ---
class PurchaseOut(BaseModel):
    id: str
    recorded_amount_inr: float
    purchased_at: datetime
    notes: Optional[str] = None


class LinkedOutfitRef(BaseModel):
    id: str
    name: str
    category: Optional[str] = None


class WishlistItemOut(BaseModel):
    id: str
    status: str
    target_price_inr: Optional[float] = None
    price_alert_triggered: bool = False
    notes: Optional[str] = None
    saved_at: datetime
    updated_at: datetime
    product: ProductOut
    purchase: Optional[PurchaseOut] = None
    linked_outfits: list[LinkedOutfitRef] = Field(default_factory=list)


class SaveWishlistRequest(BaseModel):
    product_id: str
    status: Literal["want_to_buy", "already_own", "purchased", "looking_for_alternative"] = "want_to_buy"
    target_price_inr: Optional[float] = Field(default=None, ge=0)
    outfit_ids: list[str] = Field(default_factory=list)
    outfit_item_id: Optional[str] = None
    recorded_amount_inr: Optional[float] = Field(default=None, ge=0)
    notes: Optional[str] = None


class UpdateWishlistRequest(BaseModel):
    status: Optional[Literal["want_to_buy", "already_own", "purchased", "looking_for_alternative"]] = None
    target_price_inr: Optional[float] = Field(default=None, ge=0)
    clear_target_price: bool = False
    notes: Optional[str] = None
    recorded_amount_inr: Optional[float] = Field(default=None, ge=0)
    outfit_ids: Optional[list[str]] = None
    # Optional manual price/availability correction by user
    price_inr: Optional[float] = Field(default=None, ge=0)
    availability: Optional[str] = None


# --- Outfits & Items ---
class OutfitItemCreate(BaseModel):
    source_image_id: Optional[str] = None
    category: str = "Top"
    label: str = Field(min_length=1, max_length=180)
    color: Optional[str] = None
    pattern: Optional[str] = None
    style: Optional[str] = None
    uncertain: bool = False
    uncertainty_reason: Optional[str] = None
    bbox: Optional[BoundingBox] = None
    manual_crop: bool = False
    target_budget_inr: Optional[float] = Field(default=None, ge=0)
    selected_wishlist_item_id: Optional[str] = None


class OutfitItemUpdate(BaseModel):
    category: Optional[str] = None
    label: Optional[str] = Field(default=None, min_length=1, max_length=180)
    color: Optional[str] = None
    pattern: Optional[str] = None
    style: Optional[str] = None
    uncertain: Optional[bool] = None
    uncertainty_reason: Optional[str] = None
    bbox: Optional[BoundingBox] = None
    target_budget_inr: Optional[float] = Field(default=None, ge=0)
    clear_target_budget: bool = False
    selected_wishlist_item_id: Optional[str] = None
    clear_selected_product: bool = False


class ReorderItemsRequest(BaseModel):
    item_ids: list[str]


class StoreFindingOut(BaseModel):
    product: ProductOut
    app: str
    price_inr: float
    rate_tier: Literal["min", "mid", "max"]
    rate_label: str
    delivery_note: str
    is_selected: bool = False


class OutfitItemOut(BaseModel):
    id: str
    outfit_id: str
    source_image_id: Optional[str] = None
    source_image_url: Optional[str] = None
    sort_order: int
    category: str
    label: str
    color: Optional[str] = None
    pattern: Optional[str] = None
    style: Optional[str] = None
    uncertain: bool
    uncertainty_reason: Optional[str] = None
    bbox: Optional[BoundingBox] = None
    crop_url: Optional[str] = None
    preview_image_url: Optional[str] = None
    target_budget_inr: Optional[float] = None
    selected_wishlist_item_id: Optional[str] = None
    selected_wishlist_item: Optional[WishlistItemOut] = None
    store_findings: list[StoreFindingOut] = Field(default_factory=list)
    user_corrected: bool
    created_at: datetime


class OutfitBudgetSummary(BaseModel):
    overall_budget_inr: Optional[float] = None
    total_estimated_cost_inr: float
    amount_spent_inr: float
    pending_cost_inr: float
    budget_delta_inr: Optional[float] = None  # positive = surplus (under budget), negative = deficit (over budget)
    total_items: int
    completed_items: int  # already_own + purchased
    owned_items: int
    purchased_items: int
    pending_items: int
    unassigned_items: int
    completion_percent: int
    summary_message: str
    calculation_explanation: str


class OutfitCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    category: Optional[Literal["College", "Casual", "Party", "Vacation", "Formal"]] = None
    collection_id: Optional[str] = None
    primary_image_id: Optional[str] = None
    budget_inr: Optional[float] = Field(default=None, ge=0)
    notes: Optional[str] = None
    items: list[OutfitItemCreate] = Field(default_factory=list)


class OutfitUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=160)
    category: Optional[Literal["College", "Casual", "Party", "Vacation", "Formal"]] = None
    clear_category: bool = False
    collection_id: Optional[str] = None
    clear_collection: bool = False
    budget_inr: Optional[float] = Field(default=None, ge=0)
    clear_budget: bool = False
    notes: Optional[str] = None


class OutfitOut(BaseModel):
    id: str
    name: str
    category: Optional[str] = None
    collection_id: Optional[str] = None
    collection_name: Optional[str] = None
    primary_image_id: Optional[str] = None
    primary_image_url: Optional[str] = None
    budget_inr: Optional[float] = None
    notes: Optional[str] = None
    items: list[OutfitItemOut]
    linked_wishlist_items: list[WishlistItemOut] = Field(default_factory=list)
    budget_summary: OutfitBudgetSummary
    created_at: datetime
    updated_at: datetime


class CollectionCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class CollectionUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class CollectionOut(BaseModel):
    id: str
    name: str
    sort_order: int
    outfit_count: int = 0
    created_at: datetime


class AssistantCommandRequest(BaseModel):
    command: str = Field(min_length=1, max_length=600)
    image_id: Optional[str] = None
    active_outfit_id: Optional[str] = None
    active_collection_id: Optional[str] = None


class AssistantCommandResponse(BaseModel):
    reply: str
    action: str
    created_outfit_id: Optional[str] = None
    updated_outfit_id: Optional[str] = None
    collection_id: Optional[str] = None
    filter_max_budget: Optional[int] = None
    reset_filters: bool = False
    tags: list[str] = Field(default_factory=list)


class DashboardSummaryOut(BaseModel):
    total_outfits: int
    total_wishlist_items: int
    total_pending_cost_inr: float
    total_spent_inr: float
    price_alerts_count: int
    recent_outfits: list[OutfitOut]
    recent_uploads: list[UploadedImageOut]
