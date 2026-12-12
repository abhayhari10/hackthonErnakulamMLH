from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
import re
from typing import Optional
from urllib.parse import quote_plus
import uuid

from fastapi import Depends, FastAPI, File, Header, HTTPException, Query, Response, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from sqlalchemy import text
from sqlalchemy.orm import Session, joinedload

from .assistant import ensure_default_collections, execute_fit_bestie_command
from .auth import (
    create_access_token,
    decode_access_token,
    get_current_user,
    hash_password,
    verify_password,
)
from .catalog import (
    CURATED_CATALOG,
    build_product_svg,
    build_store_findings_for_item,
    ensure_catalog_seeded,
    search_catalog_for_item,
)
from .config import settings
from .database import Base, SessionLocal, engine, get_db
from .gemini_vision import analyze_outfit_image, create_crop_image, normalize_and_save_image
from .models import (
    Collection,
    Outfit,
    OutfitItem,
    OutfitWishlistLink,
    PriceHistory,
    Product,
    Purchase,
    UploadedImage,
    User,
    WishlistItem,
)
from .schemas import (
    AnalyzeUploadResponse,
    AssistantCommandRequest,
    AssistantCommandResponse,
    AuthResponse,
    BoundingBox,
    CollectionCreate,
    CollectionOut,
    CollectionUpdate,
    DashboardSummaryOut,
    DetectedItemDraft,
    LinkedOutfitRef,
    LoginRequest,
    ManualProductCreate,
    OutfitBudgetSummary,
    OutfitCreate,
    OutfitItemCreate,
    OutfitItemOut,
    OutfitItemUpdate,
    OutfitOut,
    OutfitUpdate,
    ProductDiscoveryResponse,
    ProductOut,
    PurchaseOut,
    ReorderItemsRequest,
    SaveWishlistRequest,
    SignupRequest,
    StoreFindingOut,
    UpdateSettingsRequest,
    UpdateWishlistRequest,
    UploadedImageOut,
    UserOut,
    WishlistItemOut,
)

ALLOWED_IMAGE_TYPES = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}
MAX_UPLOAD_BYTES = 12 * 1024 * 1024  # 12 MB
SAFE_FILENAME_RE = re.compile(r"^[a-zA-Z0-9._-]+$")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        # Lightweight SQLite column check for existing DBs
        if str(engine.url).startswith("sqlite"):
            cols = [row[1] for row in db.execute(text("PRAGMA table_info(outfits)")).fetchall()]
            if cols and "collection_id" not in cols:
                db.execute(text("ALTER TABLE outfits ADD COLUMN collection_id VARCHAR(36)"))
                db.commit()
        ensure_catalog_seeded(db)
    finally:
        db.close()
    yield


app = FastAPI(title="FitVault API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _upload_root() -> Path:
    root = Path(settings.upload_dir).resolve()
    root.mkdir(parents=True, exist_ok=True)
    (root / "crops").mkdir(parents=True, exist_ok=True)
    return root


def _user_out(user: User) -> UserOut:
    return UserOut(
        id=user.id,
        email=user.email,
        name=user.name,
        currency=user.currency,
        price_alerts_enabled=user.price_alerts_enabled,
        email_notifications_enabled=user.email_notifications_enabled,
        created_at=user.created_at,
    )


def _image_out(img: UploadedImage) -> UploadedImageOut:
    return UploadedImageOut(
        id=img.id,
        original_filename=img.original_filename,
        content_type=img.content_type,
        file_size=img.file_size,
        width=img.width,
        height=img.height,
        image_url=f"/api/media/images/{img.id}",
        ai_status=img.ai_status,
        ai_summary=img.ai_summary,
        created_at=img.created_at,
    )


def _product_out(product: Product) -> ProductOut:
    return ProductOut(
        id=product.id,
        title=product.title,
        retailer=product.retailer,
        url=product.url,
        image_url=product.image_url,
        price_inr=product.price_inr,
        currency=product.currency,
        price_status=product.price_status,
        availability=product.availability,
        category=product.category,
        color=product.color,
        pattern=product.pattern,
        style=product.style,
        source_attribution=product.source_attribution,
        last_checked_at=product.last_checked_at,
    )


def _wishlist_out(item: WishlistItem) -> WishlistItemOut:
    linked: list[LinkedOutfitRef] = []
    seen_ids: set[str] = set()
    for link in item.outfit_links:
        if link.outfit and link.outfit.id not in seen_ids:
            seen_ids.add(link.outfit.id)
            linked.append(
                LinkedOutfitRef(
                    id=link.outfit.id,
                    name=link.outfit.name,
                    category=link.outfit.category,
                )
            )
    price = item.product.price_inr if item.product else None
    alert_triggered = bool(
        item.target_price_inr is not None
        and price is not None
        and price <= item.target_price_inr
        and item.status in ("want_to_buy", "looking_for_alternative")
    )
    purchase_out = (
        PurchaseOut(
            id=item.purchase.id,
            recorded_amount_inr=item.purchase.recorded_amount_inr,
            purchased_at=item.purchase.purchased_at,
            notes=item.purchase.notes,
        )
        if item.purchase
        else None
    )
    return WishlistItemOut(
        id=item.id,
        status=item.status,
        target_price_inr=item.target_price_inr,
        price_alert_triggered=alert_triggered,
        notes=item.notes,
        saved_at=item.saved_at,
        updated_at=item.updated_at,
        product=_product_out(item.product),
        purchase=purchase_out,
        linked_outfits=linked,
    )


def _compute_budget_summary(outfit: Outfit) -> OutfitBudgetSummary:
    items = outfit.items or []
    total_items = len(items)
    owned_items = 0
    purchased_items = 0
    pending_items = 0
    unassigned_items = 0

    amount_spent = 0.0
    pending_cost = 0.0
    counted_spent_products: set[str] = set()
    counted_pending_products: set[str] = set()

    for it in items:
        wl = it.selected_wishlist_item
        if not wl:
            unassigned_items += 1
            continue
        if wl.status == "already_own":
            owned_items += 1
        elif wl.status == "purchased":
            purchased_items += 1
            if wl.product_id not in counted_spent_products:
                counted_spent_products.add(wl.product_id)
                if wl.purchase is not None:
                    amount_spent += wl.purchase.recorded_amount_inr
                elif wl.product and wl.product.price_inr is not None:
                    amount_spent += wl.product.price_inr
        else:
            pending_items += 1
            if wl.product_id not in counted_pending_products:
                counted_pending_products.add(wl.product_id)
                if wl.product and wl.product.price_inr is not None:
                    pending_cost += wl.product.price_inr

    completed_items = owned_items + purchased_items
    completion_percent = int(round((completed_items / total_items) * 100)) if total_items > 0 else 0
    total_estimated_cost = round(amount_spent + pending_cost, 2)
    amount_spent = round(amount_spent, 2)
    pending_cost = round(pending_cost, 2)

    budget_delta: Optional[float] = None
    if outfit.budget_inr is not None:
        budget_delta = round(outfit.budget_inr - total_estimated_cost, 2)

    if total_items == 0:
        summary_msg = "Add clothing or accessory pieces to start tracking completion and cost."
    elif pending_cost > 0:
        summary_msg = f"You're ₹{int(round(pending_cost)):,} away from completing this look."
    elif completed_items == total_items and total_items > 0:
        summary_msg = "This look is complete based on your owned and purchased items."
    elif unassigned_items > 0:
        summary_msg = f"{unassigned_items} piece(s) still need a product selection or status update."
    else:
        summary_msg = "All linked pieces are accounted for."

    explanation = (
        f"Completed: {completed_items}/{total_items} pieces ({owned_items} owned, {purchased_items} purchased). "
        f"Owned items count as ₹0 spent. Pending cost (₹{int(round(pending_cost)):,}) sums selected products "
        f"marked Want to buy or Looking for alternative without duplicating reused products."
    )
    if budget_delta is not None and outfit.budget_inr is not None:
        if budget_delta >= 0:
            explanation += f" ₹{int(round(budget_delta)):,} under your ₹{int(round(outfit.budget_inr)):,} outfit budget."
        else:
            explanation += f" ₹{int(round(abs(budget_delta))):,} over your ₹{int(round(outfit.budget_inr)):,} outfit budget."

    return OutfitBudgetSummary(
        overall_budget_inr=outfit.budget_inr,
        total_estimated_cost_inr=total_estimated_cost,
        amount_spent_inr=amount_spent,
        pending_cost_inr=pending_cost,
        budget_delta_inr=budget_delta,
        total_items=total_items,
        completed_items=completed_items,
        owned_items=owned_items,
        purchased_items=purchased_items,
        pending_items=pending_items,
        unassigned_items=unassigned_items,
        completion_percent=completion_percent,
        summary_message=summary_msg,
        calculation_explanation=explanation,
    )


def _outfit_item_out(db: Session, item: OutfitItem) -> OutfitItemOut:
    bbox = None
    if (
        item.crop_ymin is not None
        and item.crop_xmin is not None
        and item.crop_ymax is not None
        and item.crop_xmax is not None
    ):
        bbox = BoundingBox(
            ymin=item.crop_ymin,
            xmin=item.crop_xmin,
            ymax=item.crop_ymax,
            xmax=item.crop_xmax,
        )
    selected_prod_id = (
        item.selected_wishlist_item.product_id
        if item.selected_wishlist_item
        else None
    )
    raw_findings = build_store_findings_for_item(
        db,
        category=item.category,
        label=item.label,
        color=item.color,
        pattern=item.pattern,
        style=item.style,
        selected_product_id=selected_prod_id,
    )
    findings_out = [
        StoreFindingOut(
            product=_product_out(f["product"]),
            app=f["app"],
            price_inr=f["price_inr"],
            rate_tier=f["rate_tier"],
            rate_label=f["rate_label"],
            delivery_note=f["delivery_note"],
            is_selected=f["is_selected"],
        )
        for f in raw_findings
    ]
    crop_url = f"/api/media/crops/{item.crop_filename}" if item.crop_filename else None
    if crop_url:
        preview_url = crop_url
    elif item.selected_wishlist_item and item.selected_wishlist_item.product and item.selected_wishlist_item.product.image_url:
        preview_url = item.selected_wishlist_item.product.image_url
    else:
        preview_url = (
            f"/api/catalog/thumb/piece.svg"
            f"?category={quote_plus(item.category)}"
            f"&color={quote_plus(item.color or 'Lavender')}"
            f"&pattern={quote_plus(item.pattern or '')}"
            f"&retailer={quote_plus(item.category)}"
        )
    return OutfitItemOut(
        id=item.id,
        outfit_id=item.outfit_id,
        source_image_id=item.source_image_id,
        source_image_url=f"/api/media/images/{item.source_image_id}" if item.source_image_id else None,
        sort_order=item.sort_order,
        category=item.category,
        label=item.label,
        color=item.color,
        pattern=item.pattern,
        style=item.style,
        uncertain=item.uncertain,
        uncertainty_reason=item.uncertainty_reason,
        bbox=bbox,
        crop_url=crop_url,
        preview_image_url=preview_url,
        target_budget_inr=item.target_budget_inr,
        selected_wishlist_item_id=item.selected_wishlist_item_id,
        selected_wishlist_item=_wishlist_out(item.selected_wishlist_item) if item.selected_wishlist_item else None,
        store_findings=findings_out,
        user_corrected=item.user_corrected,
        created_at=item.created_at,
    )


def _load_outfit_or_404(db: Session, user_id: str, outfit_id: str) -> Outfit:
    outfit = (
        db.query(Outfit)
        .options(
            joinedload(Outfit.collection),
            joinedload(Outfit.items)
            .joinedload(OutfitItem.selected_wishlist_item)
            .joinedload(WishlistItem.product),
            joinedload(Outfit.items)
            .joinedload(OutfitItem.selected_wishlist_item)
            .joinedload(WishlistItem.purchase),
            joinedload(Outfit.items)
            .joinedload(OutfitItem.selected_wishlist_item)
            .joinedload(WishlistItem.outfit_links)
            .joinedload(OutfitWishlistLink.outfit),
            joinedload(Outfit.wishlist_links)
            .joinedload(OutfitWishlistLink.wishlist_item)
            .joinedload(WishlistItem.product),
            joinedload(Outfit.wishlist_links)
            .joinedload(OutfitWishlistLink.wishlist_item)
            .joinedload(WishlistItem.purchase),
            joinedload(Outfit.wishlist_links)
            .joinedload(OutfitWishlistLink.wishlist_item)
            .joinedload(WishlistItem.outfit_links)
            .joinedload(OutfitWishlistLink.outfit),
        )
        .filter(Outfit.id == outfit_id, Outfit.user_id == user_id)
        .first()
    )
    if not outfit:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Outfit not found.")
    return outfit


def _outfit_out(db: Session, outfit: Outfit) -> OutfitOut:
    linked_items = [
        _wishlist_out(link.wishlist_item)
        for link in (outfit.wishlist_links or [])
        if link.wishlist_item is not None
    ]
    return OutfitOut(
        id=outfit.id,
        name=outfit.name,
        category=outfit.category,
        collection_id=outfit.collection_id,
        collection_name=outfit.collection.name if outfit.collection else None,
        primary_image_id=outfit.primary_image_id,
        primary_image_url=f"/api/media/images/{outfit.primary_image_id}" if outfit.primary_image_id else None,
        budget_inr=outfit.budget_inr,
        notes=outfit.notes,
        items=[_outfit_item_out(db, it) for it in sorted(outfit.items, key=lambda x: x.sort_order)],
        linked_wishlist_items=linked_items,
        budget_summary=_compute_budget_summary(outfit),
        created_at=outfit.created_at,
        updated_at=outfit.updated_at,
    )


def _sync_crop_for_item(db: Session, user_id: str, item: OutfitItem) -> None:
    if (
        not item.source_image_id
        or item.crop_ymin is None
        or item.crop_xmin is None
        or item.crop_ymax is None
        or item.crop_xmax is None
    ):
        return
    if item.crop_xmin >= item.crop_xmax or item.crop_ymin >= item.crop_ymax:
        return
    img = (
        db.query(UploadedImage)
        .filter(UploadedImage.id == item.source_image_id, UploadedImage.user_id == user_id)
        .first()
    )
    if not img:
        return
    src_path = _upload_root() / img.filename
    if not src_path.exists():
        return
    crop_name = f"crop_{uuid.uuid4().hex[:16]}.jpg"
    crop_path = _upload_root() / "crops" / crop_name
    saved = create_crop_image(
        src_path,
        crop_path,
        BoundingBox(
            ymin=item.crop_ymin,
            xmin=item.crop_xmin,
            ymax=item.crop_ymax,
            xmax=item.crop_xmax,
        ),
    )
    if saved:
        if item.crop_filename:
            old_path = _upload_root() / "crops" / item.crop_filename
            if old_path.exists():
                old_path.unlink(missing_ok=True)
        item.crop_filename = saved


def _user_from_header_or_query(
    db: Session,
    authorization: Optional[str],
    token: Optional[str],
) -> User:
    raw_token = token
    if not raw_token and authorization and authorization.lower().startswith("bearer "):
        raw_token = authorization.split(" ", 1)[1].strip()
    if not raw_token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")
    user_id = decode_access_token(raw_token)
    if not user_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token.")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found.")
    return user


# --- Health ---
@app.get("/api/health")
def health():
    return {"status": "ok", "service": "lookloop-api"}


# --- Auth & Settings ---
@app.post("/api/auth/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def signup(payload: SignupRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists.")
    user = User(
        email=email,
        name=payload.name.strip(),
        password_hash=hash_password(payload.password),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    ensure_default_collections(db, user.id)
    return AuthResponse(access_token=create_access_token(user.id), user=_user_out(user))


@app.post("/api/auth/login", response_model=AuthResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    return AuthResponse(access_token=create_access_token(user.id), user=_user_out(user))


@app.post("/api/auth/demo", response_model=AuthResponse)
def demo_login(db: Session = Depends(get_db)):
    demo_email = "demo@lookloop.in"
    user = db.query(User).filter(User.email == demo_email).first()
    if not user:
        user = User(
            email=demo_email,
            name="Ananya Rao",
            password_hash=hash_password("demo-lookloop-2026"),
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    ensure_default_collections(db, user.id)
    return AuthResponse(access_token=create_access_token(user.id), user=_user_out(user))


@app.get("/api/account", response_model=UserOut)
def get_account(user: User = Depends(get_current_user)):
    return _user_out(user)


@app.patch("/api/account", response_model=UserOut)
def update_account(
    payload: UpdateSettingsRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.name is not None:
        user.name = payload.name.strip()
    if payload.price_alerts_enabled is not None:
        user.price_alerts_enabled = payload.price_alerts_enabled
    if payload.email_notifications_enabled is not None:
        user.email_notifications_enabled = payload.email_notifications_enabled
    db.commit()
    db.refresh(user)
    return _user_out(user)


@app.delete("/api/account", status_code=status.HTTP_204_NO_CONTENT)
def delete_account(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    root = _upload_root()
    for img in db.query(UploadedImage).filter(UploadedImage.user_id == user.id).all():
        (root / img.filename).unlink(missing_ok=True)
    for item in db.query(OutfitItem).filter(OutfitItem.user_id == user.id).all():
        if item.crop_filename:
            (root / "crops" / item.crop_filename).unlink(missing_ok=True)
    db.query(Product).filter(Product.user_id == user.id).delete()
    db.delete(user)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Dashboard ---
@app.get("/api/dashboard", response_model=DashboardSummaryOut)
def get_dashboard(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    outfits = (
        db.query(Outfit)
        .options(
            joinedload(Outfit.items)
            .joinedload(OutfitItem.selected_wishlist_item)
            .joinedload(WishlistItem.product),
            joinedload(Outfit.items)
            .joinedload(OutfitItem.selected_wishlist_item)
            .joinedload(WishlistItem.purchase),
            joinedload(Outfit.items)
            .joinedload(OutfitItem.selected_wishlist_item)
            .joinedload(WishlistItem.outfit_links)
            .joinedload(OutfitWishlistLink.outfit),
            joinedload(Outfit.wishlist_links)
            .joinedload(OutfitWishlistLink.wishlist_item)
            .joinedload(WishlistItem.product),
            joinedload(Outfit.wishlist_links)
            .joinedload(OutfitWishlistLink.wishlist_item)
            .joinedload(WishlistItem.purchase),
            joinedload(Outfit.wishlist_links)
            .joinedload(OutfitWishlistLink.wishlist_item)
            .joinedload(WishlistItem.outfit_links)
            .joinedload(OutfitWishlistLink.outfit),
        )
        .filter(Outfit.user_id == user.id)
        .order_by(Outfit.updated_at.desc())
        .all()
    )

    wl_items = (
        db.query(WishlistItem)
        .options(joinedload(WishlistItem.product), joinedload(WishlistItem.purchase))
        .filter(WishlistItem.user_id == user.id)
        .all()
    )
    total_pending = 0.0
    total_spent = 0.0
    alerts_count = 0
    for wl in wl_items:
        if wl.status == "purchased":
            total_spent += wl.purchase.recorded_amount_inr if wl.purchase else (wl.product.price_inr or 0.0)
        elif wl.status in ("want_to_buy", "looking_for_alternative"):
            total_pending += wl.product.price_inr or 0.0
            if wl.target_price_inr is not None and wl.product.price_inr is not None and wl.product.price_inr <= wl.target_price_inr:
                alerts_count += 1

    uploads = (
        db.query(UploadedImage)
        .filter(UploadedImage.user_id == user.id)
        .order_by(UploadedImage.created_at.desc())
        .limit(8)
        .all()
    )

    return DashboardSummaryOut(
        total_outfits=len(outfits),
        total_wishlist_items=len(wl_items),
        total_pending_cost_inr=round(total_pending, 2),
        total_spent_inr=round(total_spent, 2),
        price_alerts_count=alerts_count,
        recent_outfits=[_outfit_out(db, o) for o in outfits[:4]],
        recent_uploads=[_image_out(u) for u in uploads],
    )


# --- Image Uploads & AI Breakdown ---
@app.post("/api/uploads/analyze", response_model=AnalyzeUploadResponse)
async def upload_and_analyze(
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    content_type = (file.content_type or "").lower()
    if content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported file format. Please upload a JPG, PNG, or WEBP image.",
        )

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded image is empty.")
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Image exceeds the 12 MB upload limit.",
        )

    ext = ALLOWED_IMAGE_TYPES[content_type]
    image_id = str(uuid.uuid4())
    stored_name = f"{image_id}{ext}"
    dest_path = _upload_root() / stored_name

    try:
        width, height = normalize_and_save_image(raw_bytes, dest_path)
    except Exception:
        dest_path.unlink(missing_ok=True)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Could not decode image. Ensure it is a valid JPG, PNG, or WEBP file.",
        )

    img_record = UploadedImage(
        id=image_id,
        user_id=user.id,
        filename=stored_name,
        original_filename=(file.filename or f"look{ext}")[:255],
        content_type=content_type,
        file_size=dest_path.stat().st_size,
        width=width,
        height=height,
        ai_status="pending",
    )
    db.add(img_record)
    db.commit()

    breakdown, warning = await analyze_outfit_image(dest_path)
    img_record.ai_status = "failed" if warning else "completed"
    img_record.ai_summary = breakdown.outfit_summary
    db.commit()
    db.refresh(img_record)

    drafts: list[DetectedItemDraft] = []
    for item in breakdown.items:
        bbox = (
            BoundingBox(
                ymin=item.bbox.ymin,
                xmin=item.bbox.xmin,
                ymax=item.bbox.ymax,
                xmax=item.bbox.xmax,
            )
            if item.bbox
            else None
        )
        crop_url = None
        if bbox:
            crop_name = f"draft_{uuid.uuid4().hex[:14]}.jpg"
            saved_crop = create_crop_image(dest_path, _upload_root() / "crops" / crop_name, bbox)
            if saved_crop:
                crop_url = f"/api/media/crops/{saved_crop}"
        drafts.append(
            DetectedItemDraft(
                category=item.category,
                label=item.label,
                color=item.color,
                pattern=item.pattern,
                style=item.style,
                uncertain=item.uncertain,
                uncertainty_reason=item.uncertainty_reason,
                bbox=bbox,
                crop_url=crop_url,
            )
        )

    return AnalyzeUploadResponse(
        image=_image_out(img_record),
        suggested_name=breakdown.suggested_name or "Inspired Look",
        suggested_category=breakdown.suggested_category,
        detected_items=drafts,
        ai_warning=warning,
    )


@app.get("/api/uploads", response_model=list[UploadedImageOut])
def list_uploads(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    images = (
        db.query(UploadedImage)
        .filter(UploadedImage.user_id == user.id)
        .order_by(UploadedImage.created_at.desc())
        .all()
    )
    return [_image_out(img) for img in images]


@app.delete("/api/uploads/{image_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_upload(
    image_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    img = (
        db.query(UploadedImage)
        .filter(UploadedImage.id == image_id, UploadedImage.user_id == user.id)
        .first()
    )
    if not img:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Uploaded image not found.")
    (_upload_root() / img.filename).unlink(missing_ok=True)
    db.query(Outfit).filter(Outfit.primary_image_id == img.id).update({"primary_image_id": None})
    db.query(OutfitItem).filter(OutfitItem.source_image_id == img.id).update({"source_image_id": None})
    db.delete(img)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.get("/api/media/images/{image_id}")
def serve_private_image(
    image_id: str,
    authorization: Optional[str] = Header(default=None),
    token: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    user = _user_from_header_or_query(db, authorization, token)
    img = (
        db.query(UploadedImage)
        .filter(UploadedImage.id == image_id, UploadedImage.user_id == user.id)
        .first()
    )
    if not img:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image not found.")
    path = _upload_root() / img.filename
    if not path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image file missing.")
    return FileResponse(path, media_type=img.content_type)


@app.get("/api/media/crops/{crop_filename}")
def serve_private_crop(
    crop_filename: str,
    authorization: Optional[str] = Header(default=None),
    token: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    _ = _user_from_header_or_query(db, authorization, token)
    if not SAFE_FILENAME_RE.match(crop_filename):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid filename.")
    path = _upload_root() / "crops" / crop_filename
    if not path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Crop not found.")
    return FileResponse(path, media_type="image/jpeg")


@app.get("/api/catalog/thumb/{slug}.svg")
def serve_catalog_thumb(
    slug: str,
    category: str = Query(default="Top"),
    color: str = Query(default="Lavender"),
    pattern: Optional[str] = Query(default=None),
    retailer: str = Query(default="FitVault"),
):
    matched = next((c for c in CURATED_CATALOG if c["slug"] == slug), None)
    if matched:
        svg = build_product_svg(
            matched["category"],
            matched["color"],
            matched["retailer"],
            matched["title"],
            matched.get("pattern"),
        )
    else:
        svg = build_product_svg(category, color, retailer, slug, pattern)
    return Response(content=svg, media_type="image/svg+xml")


# --- Outfits ("My Fits") ---
@app.get("/api/outfits", response_model=list[OutfitOut])
def list_outfits(
    category: Optional[str] = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = (
        db.query(Outfit)
        .options(
            joinedload(Outfit.items)
            .joinedload(OutfitItem.selected_wishlist_item)
            .joinedload(WishlistItem.product),
            joinedload(Outfit.items)
            .joinedload(OutfitItem.selected_wishlist_item)
            .joinedload(WishlistItem.purchase),
            joinedload(Outfit.items)
            .joinedload(OutfitItem.selected_wishlist_item)
            .joinedload(WishlistItem.outfit_links)
            .joinedload(OutfitWishlistLink.outfit),
            joinedload(Outfit.wishlist_links)
            .joinedload(OutfitWishlistLink.wishlist_item)
            .joinedload(WishlistItem.product),
            joinedload(Outfit.wishlist_links)
            .joinedload(OutfitWishlistLink.wishlist_item)
            .joinedload(WishlistItem.purchase),
            joinedload(Outfit.wishlist_links)
            .joinedload(OutfitWishlistLink.wishlist_item)
            .joinedload(WishlistItem.outfit_links)
            .joinedload(OutfitWishlistLink.outfit),
        )
        .filter(Outfit.user_id == user.id)
    )
    if category and category != "All":
        q = q.filter(Outfit.category == category)
    outfits = q.order_by(Outfit.updated_at.desc()).all()
    return [_outfit_out(db, o) for o in outfits]


@app.post("/api/uploads/quick", response_model=UploadedImageOut)
async def upload_quick(
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    content_type = (file.content_type or "").lower()
    if content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported file format. Please upload a JPG, PNG, or WEBP image.",
        )
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded image is empty.")
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Image exceeds the 12 MB upload limit.",
        )
    ext = ALLOWED_IMAGE_TYPES[content_type]
    image_id = str(uuid.uuid4())
    stored_name = f"{image_id}{ext}"
    dest_path = _upload_root() / stored_name
    try:
        width, height = normalize_and_save_image(raw_bytes, dest_path)
    except Exception:
        dest_path.unlink(missing_ok=True)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Could not decode image. Ensure it is a valid JPG, PNG, or WEBP file.",
        )
    img_record = UploadedImage(
        id=image_id,
        user_id=user.id,
        filename=stored_name,
        original_filename=(file.filename or f"look{ext}")[:255],
        content_type=content_type,
        file_size=dest_path.stat().st_size,
        width=width,
        height=height,
        ai_status="pending",
    )
    db.add(img_record)
    db.commit()
    db.refresh(img_record)
    return _image_out(img_record)


# --- Collections (Vibe Folders) ---
@app.get("/api/collections", response_model=list[CollectionOut])
def list_collections(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    cols = ensure_default_collections(db, user.id)
    counts = {
        row[0]: row[1]
        for row in db.query(Outfit.collection_id, text("COUNT(id)"))
        .filter(Outfit.user_id == user.id, Outfit.collection_id.isnot(None))
        .group_by(Outfit.collection_id)
        .all()
    }
    return [
        CollectionOut(
            id=c.id,
            name=c.name,
            sort_order=c.sort_order,
            outfit_count=counts.get(c.id, 0),
            created_at=c.created_at,
        )
        for c in cols
    ]


@app.post("/api/collections", response_model=CollectionOut, status_code=status.HTTP_201_CREATED)
def create_collection(
    payload: CollectionCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    existing = db.query(Collection).filter(Collection.user_id == user.id).all()
    next_order = max((c.sort_order for c in existing), default=-1) + 1
    col = Collection(user_id=user.id, name=payload.name.strip(), sort_order=next_order)
    db.add(col)
    db.commit()
    db.refresh(col)
    return CollectionOut(
        id=col.id,
        name=col.name,
        sort_order=col.sort_order,
        outfit_count=0,
        created_at=col.created_at,
    )


@app.patch("/api/collections/{collection_id}", response_model=CollectionOut)
def update_collection(
    collection_id: str,
    payload: CollectionUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    col = (
        db.query(Collection)
        .filter(Collection.id == collection_id, Collection.user_id == user.id)
        .first()
    )
    if not col:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Collection not found.")
    col.name = payload.name.strip()
    db.commit()
    db.refresh(col)
    count = db.query(Outfit).filter(Outfit.user_id == user.id, Outfit.collection_id == col.id).count()
    return CollectionOut(
        id=col.id,
        name=col.name,
        sort_order=col.sort_order,
        outfit_count=count,
        created_at=col.created_at,
    )


@app.delete("/api/collections/{collection_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_collection(
    collection_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    col = (
        db.query(Collection)
        .filter(Collection.id == collection_id, Collection.user_id == user.id)
        .first()
    )
    if not col:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Collection not found.")
    db.query(Outfit).filter(Outfit.collection_id == col.id).update({"collection_id": None})
    db.delete(col)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.post("/api/assistant/command", response_model=AssistantCommandResponse)
async def assistant_command(
    payload: AssistantCommandRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return await execute_fit_bestie_command(
        db,
        user,
        command=payload.command,
        image_id=payload.image_id,
        active_outfit_id=payload.active_outfit_id,
        active_collection_id=payload.active_collection_id,
    )


@app.post("/api/outfits", response_model=OutfitOut, status_code=status.HTTP_201_CREATED)
def create_outfit(
    payload: OutfitCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.primary_image_id:
        img = (
            db.query(UploadedImage)
            .filter(UploadedImage.id == payload.primary_image_id, UploadedImage.user_id == user.id)
            .first()
        )
        if not img:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Primary image not found.")

    col_id = None
    if payload.collection_id:
        col = db.query(Collection).filter(Collection.id == payload.collection_id, Collection.user_id == user.id).first()
        if not col:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Collection not found.")
        col_id = col.id

    outfit = Outfit(
        user_id=user.id,
        name=payload.name.strip(),
        category=payload.category,
        collection_id=col_id,
        primary_image_id=payload.primary_image_id,
        budget_inr=payload.budget_inr,
        notes=payload.notes,
    )
    db.add(outfit)
    db.flush()

    for idx, item_in in enumerate(payload.items):
        source_img_id = item_in.source_image_id or payload.primary_image_id
        if source_img_id:
            src_ok = (
                db.query(UploadedImage.id)
                .filter(UploadedImage.id == source_img_id, UploadedImage.user_id == user.id)
                .first()
            )
            if not src_ok:
                source_img_id = None

        wl_id = None
        if item_in.selected_wishlist_item_id:
            wl = (
                db.query(WishlistItem)
                .filter(WishlistItem.id == item_in.selected_wishlist_item_id, WishlistItem.user_id == user.id)
                .first()
            )
            if wl:
                wl_id = wl.id
                if not db.query(OutfitWishlistLink).filter_by(outfit_id=outfit.id, wishlist_item_id=wl.id).first():
                    db.add(OutfitWishlistLink(outfit_id=outfit.id, wishlist_item_id=wl.id))

        oi = OutfitItem(
            outfit_id=outfit.id,
            user_id=user.id,
            source_image_id=source_img_id,
            sort_order=idx,
            category=item_in.category,
            label=item_in.label.strip(),
            color=item_in.color,
            pattern=item_in.pattern,
            style=item_in.style,
            uncertain=item_in.uncertain,
            uncertainty_reason=item_in.uncertainty_reason,
            crop_ymin=item_in.bbox.ymin if item_in.bbox else None,
            crop_xmin=item_in.bbox.xmin if item_in.bbox else None,
            crop_ymax=item_in.bbox.ymax if item_in.bbox else None,
            crop_xmax=item_in.bbox.xmax if item_in.bbox else None,
            target_budget_inr=item_in.target_budget_inr,
            selected_wishlist_item_id=wl_id,
            user_corrected=item_in.manual_crop,
        )
        db.add(oi)
        db.flush()
        _sync_crop_for_item(db, user.id, oi)

    db.commit()
    return _outfit_out(db, _load_outfit_or_404(db, user.id, outfit.id))


@app.get("/api/outfits/{outfit_id}", response_model=OutfitOut)
def get_outfit(
    outfit_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return _outfit_out(db, _load_outfit_or_404(db, user.id, outfit_id))


@app.patch("/api/outfits/{outfit_id}", response_model=OutfitOut)
def update_outfit(
    outfit_id: str,
    payload: OutfitUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    outfit = _load_outfit_or_404(db, user.id, outfit_id)
    if payload.name is not None:
        outfit.name = payload.name.strip()
    if payload.clear_category:
        outfit.category = None
    elif payload.category is not None:
        outfit.category = payload.category
    if payload.clear_collection:
        outfit.collection_id = None
    elif payload.collection_id is not None:
        col = db.query(Collection).filter(Collection.id == payload.collection_id, Collection.user_id == user.id).first()
        if not col:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Collection not found.")
        outfit.collection_id = col.id
    if payload.clear_budget:
        outfit.budget_inr = None
    elif payload.budget_inr is not None:
        outfit.budget_inr = payload.budget_inr
    if payload.notes is not None:
        outfit.notes = payload.notes
    outfit.updated_at = datetime.now(timezone.utc)
    db.commit()
    return _outfit_out(db, _load_outfit_or_404(db, user.id, outfit.id))


@app.post("/api/outfits/{outfit_id}/lock-lowest", response_model=OutfitOut)
def lock_lowest_bundle(
    outfit_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    outfit = _load_outfit_or_404(db, user.id, outfit_id)
    for item in outfit.items:
        findings = build_store_findings_for_item(
            db,
            category=item.category,
            label=item.label,
            color=item.color,
            pattern=item.pattern,
            style=item.style,
            selected_product_id=None,
        )
        if not findings:
            continue
        lowest_prod = findings[0]["product"]
        wl = (
            db.query(WishlistItem)
            .filter(WishlistItem.user_id == user.id, WishlistItem.product_id == lowest_prod.id)
            .first()
        )
        if not wl:
            wl = WishlistItem(user_id=user.id, product_id=lowest_prod.id, status="want_to_buy")
            db.add(wl)
            db.flush()
        item.selected_wishlist_item_id = wl.id
        if not db.query(OutfitWishlistLink).filter_by(outfit_id=outfit.id, wishlist_item_id=wl.id).first():
            db.add(OutfitWishlistLink(outfit_id=outfit.id, wishlist_item_id=wl.id))
    outfit.updated_at = datetime.now(timezone.utc)
    db.commit()
    return _outfit_out(db, _load_outfit_or_404(db, user.id, outfit.id))


@app.post("/api/outfits/{outfit_id}/duplicate", response_model=OutfitOut, status_code=status.HTTP_201_CREATED)
def duplicate_outfit(
    outfit_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    src = _load_outfit_or_404(db, user.id, outfit_id)
    copy = Outfit(
        user_id=user.id,
        name=f"{src.name} (Copy)"[:160],
        category=src.category,
        collection_id=src.collection_id,
        primary_image_id=src.primary_image_id,
        budget_inr=src.budget_inr,
        notes=src.notes,
    )
    db.add(copy)
    db.flush()

    seen_links: set[str] = set()
    for link in src.wishlist_links:
        if link.wishlist_item_id not in seen_links:
            seen_links.add(link.wishlist_item_id)
            db.add(OutfitWishlistLink(outfit_id=copy.id, wishlist_item_id=link.wishlist_item_id))

    for idx, it in enumerate(sorted(src.items, key=lambda x: x.sort_order)):
        new_item = OutfitItem(
            outfit_id=copy.id,
            user_id=user.id,
            source_image_id=it.source_image_id,
            sort_order=idx,
            category=it.category,
            label=it.label,
            color=it.color,
            pattern=it.pattern,
            style=it.style,
            uncertain=it.uncertain,
            uncertainty_reason=it.uncertainty_reason,
            crop_ymin=it.crop_ymin,
            crop_xmin=it.crop_xmin,
            crop_ymax=it.crop_ymax,
            crop_xmax=it.crop_xmax,
            crop_filename=it.crop_filename,
            target_budget_inr=it.target_budget_inr,
            selected_wishlist_item_id=it.selected_wishlist_item_id,
            user_corrected=it.user_corrected,
        )
        db.add(new_item)

    db.commit()
    return _outfit_out(db, _load_outfit_or_404(db, user.id, copy.id))


@app.delete("/api/outfits/{outfit_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_outfit(
    outfit_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    outfit = db.query(Outfit).filter(Outfit.id == outfit_id, Outfit.user_id == user.id).first()
    if not outfit:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Outfit not found.")
    db.delete(outfit)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.post("/api/outfits/{outfit_id}/items", response_model=OutfitOut, status_code=status.HTTP_201_CREATED)
def add_outfit_item(
    outfit_id: str,
    payload: OutfitItemCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    outfit = _load_outfit_or_404(db, user.id, outfit_id)
    next_order = max((it.sort_order for it in outfit.items), default=-1) + 1

    src_img_id = payload.source_image_id
    if src_img_id:
        exists = (
            db.query(UploadedImage.id)
            .filter(UploadedImage.id == src_img_id, UploadedImage.user_id == user.id)
            .first()
        )
        if not exists:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source image not found.")

    wl_id = None
    if payload.selected_wishlist_item_id:
        wl = (
            db.query(WishlistItem)
            .filter(WishlistItem.id == payload.selected_wishlist_item_id, WishlistItem.user_id == user.id)
            .first()
        )
        if not wl:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Wishlist item not found.")
        wl_id = wl.id
        if not db.query(OutfitWishlistLink).filter_by(outfit_id=outfit.id, wishlist_item_id=wl.id).first():
            db.add(OutfitWishlistLink(outfit_id=outfit.id, wishlist_item_id=wl.id))

    item = OutfitItem(
        outfit_id=outfit.id,
        user_id=user.id,
        source_image_id=src_img_id,
        sort_order=next_order,
        category=payload.category,
        label=payload.label.strip(),
        color=payload.color,
        pattern=payload.pattern,
        style=payload.style,
        uncertain=payload.uncertain,
        uncertainty_reason=payload.uncertainty_reason,
        crop_ymin=payload.bbox.ymin if payload.bbox else None,
        crop_xmin=payload.bbox.xmin if payload.bbox else None,
        crop_ymax=payload.bbox.ymax if payload.bbox else None,
        crop_xmax=payload.bbox.xmax if payload.bbox else None,
        target_budget_inr=payload.target_budget_inr,
        selected_wishlist_item_id=wl_id,
        user_corrected=True,
    )
    db.add(item)
    db.flush()
    _sync_crop_for_item(db, user.id, item)
    outfit.updated_at = datetime.now(timezone.utc)
    db.commit()
    return _outfit_out(db, _load_outfit_or_404(db, user.id, outfit.id))


@app.patch("/api/outfits/{outfit_id}/items/{item_id}", response_model=OutfitOut)
def update_outfit_item(
    outfit_id: str,
    item_id: str,
    payload: OutfitItemUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    outfit = _load_outfit_or_404(db, user.id, outfit_id)
    item = next((it for it in outfit.items if it.id == item_id), None)
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Outfit item not found.")

    if payload.category is not None:
        item.category = payload.category
        if payload.uncertain is None and payload.category != "Uncertain":
            item.uncertain = False
            item.uncertainty_reason = None
    if payload.label is not None:
        item.label = payload.label.strip()
    if payload.color is not None:
        item.color = payload.color
    if payload.pattern is not None:
        item.pattern = payload.pattern
    if payload.style is not None:
        item.style = payload.style
    if payload.uncertain is not None:
        item.uncertain = payload.uncertain
    if payload.uncertainty_reason is not None:
        item.uncertainty_reason = payload.uncertainty_reason
    if payload.bbox is not None:
        item.crop_ymin = payload.bbox.ymin
        item.crop_xmin = payload.bbox.xmin
        item.crop_ymax = payload.bbox.ymax
        item.crop_xmax = payload.bbox.xmax
        _sync_crop_for_item(db, user.id, item)

    if payload.clear_target_budget:
        item.target_budget_inr = None
    elif payload.target_budget_inr is not None:
        item.target_budget_inr = payload.target_budget_inr

    if payload.clear_selected_product:
        item.selected_wishlist_item_id = None
    elif payload.selected_wishlist_item_id is not None:
        wl = (
            db.query(WishlistItem)
            .filter(WishlistItem.id == payload.selected_wishlist_item_id, WishlistItem.user_id == user.id)
            .first()
        )
        if not wl:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Wishlist item not found.")
        item.selected_wishlist_item_id = wl.id
        if not db.query(OutfitWishlistLink).filter_by(outfit_id=outfit.id, wishlist_item_id=wl.id).first():
            db.add(OutfitWishlistLink(outfit_id=outfit.id, wishlist_item_id=wl.id))

    item.user_corrected = True
    outfit.updated_at = datetime.now(timezone.utc)
    db.commit()
    return _outfit_out(db, _load_outfit_or_404(db, user.id, outfit.id))


@app.post("/api/outfits/{outfit_id}/items/{item_id}/duplicate", response_model=OutfitOut, status_code=status.HTTP_201_CREATED)
def duplicate_outfit_item(
    outfit_id: str,
    item_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    outfit = _load_outfit_or_404(db, user.id, outfit_id)
    src = next((it for it in outfit.items if it.id == item_id), None)
    if not src:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Outfit item not found.")
    next_order = max((it.sort_order for it in outfit.items), default=-1) + 1
    copy = OutfitItem(
        outfit_id=outfit.id,
        user_id=user.id,
        source_image_id=src.source_image_id,
        sort_order=next_order,
        category=src.category,
        label=f"{src.label} (Copy)"[:180],
        color=src.color,
        pattern=src.pattern,
        style=src.style,
        uncertain=src.uncertain,
        uncertainty_reason=src.uncertainty_reason,
        crop_ymin=src.crop_ymin,
        crop_xmin=src.crop_xmin,
        crop_ymax=src.crop_ymax,
        crop_xmax=src.crop_xmax,
        crop_filename=src.crop_filename,
        target_budget_inr=src.target_budget_inr,
        selected_wishlist_item_id=src.selected_wishlist_item_id,
        user_corrected=True,
    )
    db.add(copy)
    outfit.updated_at = datetime.now(timezone.utc)
    db.commit()
    return _outfit_out(db, _load_outfit_or_404(db, user.id, outfit.id))


@app.post("/api/outfits/{outfit_id}/items/reorder", response_model=OutfitOut)
def reorder_outfit_items(
    outfit_id: str,
    payload: ReorderItemsRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    outfit = _load_outfit_or_404(db, user.id, outfit_id)
    item_map = {it.id: it for it in outfit.items}
    order = 0
    for iid in payload.item_ids:
        if iid in item_map:
            item_map[iid].sort_order = order
            order += 1
    for it in outfit.items:
        if it.id not in payload.item_ids:
            it.sort_order = order
            order += 1
    outfit.updated_at = datetime.now(timezone.utc)
    db.commit()
    return _outfit_out(db, _load_outfit_or_404(db, user.id, outfit.id))


@app.delete("/api/outfits/{outfit_id}/items/{item_id}", response_model=OutfitOut)
def delete_outfit_item(
    outfit_id: str,
    item_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    outfit = _load_outfit_or_404(db, user.id, outfit_id)
    item = next((it for it in outfit.items if it.id == item_id), None)
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Outfit item not found.")
    db.delete(item)
    outfit.updated_at = datetime.now(timezone.utc)
    db.commit()
    return _outfit_out(db, _load_outfit_or_404(db, user.id, outfit.id))


# --- Product Discovery ---
@app.get("/api/products/search", response_model=ProductDiscoveryResponse)
def search_products(
    q: str = Query(default=""),
    category: Optional[str] = Query(default=None),
    color: Optional[str] = Query(default=None),
    pattern: Optional[str] = Query(default=None),
    style: Optional[str] = Query(default=None),
    max_price_inr: Optional[float] = Query(default=None, ge=0),
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    result = search_catalog_for_item(
        db,
        category=category,
        query=q,
        color=color,
        pattern=pattern,
        style=style,
        max_price_inr=max_price_inr,
    )

    def _to_cards(rows):
        return [
            {
                "product": _product_out(r["product"]),
                "group": r["group"],
                "group_label": r["group_label"],
                "match_reason": r["match_reason"],
                "similarity_score": r["similarity_score"],
            }
            for r in rows
        ]

    return ProductDiscoveryResponse(
        query_summary=result["query_summary"],
        closest_match=_to_cards(result["closest_match"]),
        cheapest_alternative=_to_cards(result["cheapest_alternative"]),
        best_value=_to_cards(result["best_value"]),
        retailer_search_links=_to_cards(result["retailer_search_links"]),
        disclaimer=result["disclaimer"],
    )


# --- Wishlist & Purchase Tracking ---
def _load_wishlist_or_404(db: Session, user_id: str, wishlist_item_id: str) -> WishlistItem:
    item = (
        db.query(WishlistItem)
        .options(
            joinedload(WishlistItem.product),
            joinedload(WishlistItem.purchase),
            joinedload(WishlistItem.outfit_links).joinedload(OutfitWishlistLink.outfit),
        )
        .filter(WishlistItem.id == wishlist_item_id, WishlistItem.user_id == user_id)
        .first()
    )
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Wishlist item not found.")
    return item


def _sync_purchase_for_status(
    db: Session,
    user_id: str,
    wl: WishlistItem,
    recorded_amount_inr: Optional[float],
) -> None:
    if wl.status == "purchased":
        amt = recorded_amount_inr
        if amt is None and wl.purchase is not None:
            amt = wl.purchase.recorded_amount_inr
        if amt is None and wl.product and wl.product.price_inr is not None:
            amt = wl.product.price_inr
        if amt is None:
            amt = 0.0
        if wl.purchase:
            wl.purchase.recorded_amount_inr = amt
            wl.purchase.purchased_at = datetime.now(timezone.utc)
        else:
            # Ensure no duplicate Purchase exists for (user_id, product_id)
            existing_purchase = (
                db.query(Purchase)
                .filter(Purchase.user_id == user_id, Purchase.product_id == wl.product_id)
                .first()
            )
            if existing_purchase:
                existing_purchase.recorded_amount_inr = amt
                existing_purchase.wishlist_item_id = wl.id
            else:
                db.add(
                    Purchase(
                        user_id=user_id,
                        product_id=wl.product_id,
                        wishlist_item_id=wl.id,
                        recorded_amount_inr=amt,
                    )
                )
    else:
        if wl.purchase:
            db.delete(wl.purchase)


def _attach_outfit_links_and_item(
    db: Session,
    user_id: str,
    wl: WishlistItem,
    outfit_ids: list[str],
    outfit_item_id: Optional[str],
) -> None:
    target_outfit_ids: set[str] = set(outfit_ids)
    if outfit_item_id:
        oi = db.query(OutfitItem).filter(OutfitItem.id == outfit_item_id, OutfitItem.user_id == user_id).first()
        if oi:
            oi.selected_wishlist_item_id = wl.id
            target_outfit_ids.add(oi.outfit_id)
    for oid in target_outfit_ids:
        outfit = db.query(Outfit).filter(Outfit.id == oid, Outfit.user_id == user_id).first()
        if outfit and not db.query(OutfitWishlistLink).filter_by(outfit_id=oid, wishlist_item_id=wl.id).first():
            db.add(OutfitWishlistLink(outfit_id=oid, wishlist_item_id=wl.id))
    db.flush()


@app.get("/api/wishlist", response_model=list[WishlistItemOut])
def list_wishlist(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = (
        db.query(WishlistItem)
        .options(
            joinedload(WishlistItem.product),
            joinedload(WishlistItem.purchase),
            joinedload(WishlistItem.outfit_links).joinedload(OutfitWishlistLink.outfit),
        )
        .filter(WishlistItem.user_id == user.id)
    )
    if status_filter and status_filter != "all":
        q = q.filter(WishlistItem.status == status_filter)
    rows = q.order_by(WishlistItem.updated_at.desc()).all()
    return [_wishlist_out(r) for r in rows]


@app.post("/api/wishlist", response_model=WishlistItemOut, status_code=status.HTTP_201_CREATED)
def save_to_wishlist(
    payload: SaveWishlistRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    product = (
        db.query(Product)
        .filter(
            Product.id == payload.product_id,
            (Product.user_id.is_(None)) | (Product.user_id == user.id),
        )
        .first()
    )
    if not product:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Product not found.")

    # Reuse existing wishlist item if this user already saved this product (prevents duplicate purchase records!)
    wl = (
        db.query(WishlistItem)
        .filter(WishlistItem.user_id == user.id, WishlistItem.product_id == product.id)
        .first()
    )
    if wl:
        if payload.target_price_inr is not None:
            wl.target_price_inr = payload.target_price_inr
        if payload.notes is not None:
            wl.notes = payload.notes
        # Preserve purchased/already_own unless explicitly specified otherwise; allow updating status
        wl.status = payload.status
        wl.updated_at = datetime.now(timezone.utc)
    else:
        wl = WishlistItem(
            user_id=user.id,
            product_id=product.id,
            status=payload.status,
            target_price_inr=payload.target_price_inr,
            notes=payload.notes,
        )
        db.add(wl)
        db.flush()

    _sync_purchase_for_status(db, user.id, wl, payload.recorded_amount_inr)
    _attach_outfit_links_and_item(db, user.id, wl, payload.outfit_ids, payload.outfit_item_id)
    db.commit()
    return _wishlist_out(_load_wishlist_or_404(db, user.id, wl.id))


@app.post("/api/wishlist/manual", response_model=WishlistItemOut, status_code=status.HTTP_201_CREATED)
def add_manual_wishlist_product(
    payload: ManualProductCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    clean_url = payload.url.strip()
    canonical = f"manual:{user.id}:{clean_url.lower()}"
    now = datetime.now(timezone.utc)

    product = (
        db.query(Product)
        .filter(Product.user_id == user.id, Product.canonical_key == canonical)
        .first()
    )
    if not product:
        product = Product(
            user_id=user.id,
            canonical_key=canonical,
            title=payload.title.strip(),
            retailer=payload.retailer.strip(),
            url=clean_url,
            image_url=payload.image_url.strip() if payload.image_url else f"/api/catalog/thumb/manual.svg?category={payload.category or 'Top'}&color={payload.color or 'Lavender'}&retailer={payload.retailer.strip()}",
            price_inr=payload.price_inr,
            currency="INR",
            price_status="user_entered",
            availability=payload.availability,
            category=payload.category,
            color=payload.color,
            pattern=payload.pattern,
            style=payload.style,
            source_attribution=f"Added manually ({payload.retailer.strip()})",
            last_checked_at=now,
        )
        db.add(product)
        db.flush()
    else:
        product.title = payload.title.strip()
        product.retailer = payload.retailer.strip()
        if payload.price_inr is not None:
            product.price_inr = payload.price_inr
        product.availability = payload.availability
        product.last_checked_at = now

    if payload.price_inr is not None:
        db.add(
            PriceHistory(
                product_id=product.id,
                observed_price_inr=payload.price_inr,
                price_status="user_entered",
                source="User manual entry",
                observed_at=now,
            )
        )

    wl = (
        db.query(WishlistItem)
        .filter(WishlistItem.user_id == user.id, WishlistItem.product_id == product.id)
        .first()
    )
    if not wl:
        wl = WishlistItem(
            user_id=user.id,
            product_id=product.id,
            status=payload.status,
            target_price_inr=payload.target_price_inr,
            notes=payload.notes,
        )
        db.add(wl)
        db.flush()
    else:
        wl.status = payload.status
        if payload.target_price_inr is not None:
            wl.target_price_inr = payload.target_price_inr
        if payload.notes is not None:
            wl.notes = payload.notes

    _sync_purchase_for_status(db, user.id, wl, payload.recorded_amount_inr)
    _attach_outfit_links_and_item(db, user.id, wl, payload.outfit_ids, payload.outfit_item_id)
    db.commit()
    return _wishlist_out(_load_wishlist_or_404(db, user.id, wl.id))


@app.patch("/api/wishlist/{wishlist_item_id}", response_model=WishlistItemOut)
def update_wishlist_item(
    wishlist_item_id: str,
    payload: UpdateWishlistRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    wl = _load_wishlist_or_404(db, user.id, wishlist_item_id)
    if payload.status is not None:
        wl.status = payload.status
    if payload.clear_target_price:
        wl.target_price_inr = None
    elif payload.target_price_inr is not None:
        wl.target_price_inr = payload.target_price_inr
    if payload.notes is not None:
        wl.notes = payload.notes

    # Allow user to update product price/availability manually (e.g., after checking retailer site)
    if payload.price_inr is not None and wl.product:
        now = datetime.now(timezone.utc)
        wl.product.price_inr = payload.price_inr
        wl.product.price_status = "user_entered"
        wl.product.last_checked_at = now
        db.add(
            PriceHistory(
                product_id=wl.product.id,
                observed_price_inr=payload.price_inr,
                price_status="user_entered",
                source="User update",
                observed_at=now,
            )
        )
    if payload.availability is not None and wl.product:
        wl.product.availability = payload.availability

    if payload.outfit_ids is not None:
        db.query(OutfitWishlistLink).filter(OutfitWishlistLink.wishlist_item_id == wl.id).delete()
        for oid in payload.outfit_ids:
            if db.query(Outfit.id).filter(Outfit.id == oid, Outfit.user_id == user.id).first():
                db.add(OutfitWishlistLink(outfit_id=oid, wishlist_item_id=wl.id))

    if payload.status is not None or payload.recorded_amount_inr is not None:
        _sync_purchase_for_status(db, user.id, wl, payload.recorded_amount_inr)

    wl.updated_at = datetime.now(timezone.utc)
    db.commit()
    return _wishlist_out(_load_wishlist_or_404(db, user.id, wl.id))


@app.delete("/api/wishlist/{wishlist_item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_wishlist_item(
    wishlist_item_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    wl = (
        db.query(WishlistItem)
        .filter(WishlistItem.id == wishlist_item_id, WishlistItem.user_id == user.id)
        .first()
    )
    if not wl:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Wishlist item not found.")
    db.query(OutfitItem).filter(OutfitItem.selected_wishlist_item_id == wl.id).update(
        {"selected_wishlist_item_id": None}
    )
    db.delete(wl)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
