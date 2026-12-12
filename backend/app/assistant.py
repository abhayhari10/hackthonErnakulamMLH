import re
from typing import Optional
from sqlalchemy.orm import Session

from .catalog import build_store_findings_for_item
from .gemini_vision import analyze_outfit_image, create_crop_image
from .models import Collection, Outfit, OutfitItem, OutfitWishlistLink, UploadedImage, User, WishlistItem
from .schemas import AssistantCommandResponse, BoundingBox
from pathlib import Path
import uuid
from .config import settings


def ensure_default_collections(db: Session, user_id: str) -> list[Collection]:
    return (
        db.query(Collection)
        .filter(Collection.user_id == user_id)
        .order_by(Collection.sort_order)
        .all()
    )


def _upload_root() -> Path:
    root = Path(settings.upload_dir).resolve()
    root.mkdir(parents=True, exist_ok=True)
    (root / "crops").mkdir(parents=True, exist_ok=True)
    return root


def _attach_lowest_to_item(db: Session, user_id: str, outfit_id: str, item: OutfitItem) -> Optional[float]:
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
        return None
    lowest = findings[0]
    prod = lowest["product"]
    wl = (
        db.query(WishlistItem)
        .filter(WishlistItem.user_id == user_id, WishlistItem.product_id == prod.id)
        .first()
    )
    if not wl:
        wl = WishlistItem(user_id=user_id, product_id=prod.id, status="want_to_buy")
        db.add(wl)
        db.flush()
    item.selected_wishlist_item_id = wl.id
    if not db.query(OutfitWishlistLink).filter_by(outfit_id=outfit_id, wishlist_item_id=wl.id).first():
        db.add(OutfitWishlistLink(outfit_id=outfit_id, wishlist_item_id=wl.id))
    return float(lowest["price_inr"])


async def execute_fit_bestie_command(
    db: Session,
    user: User,
    *,
    command: str,
    image_id: Optional[str] = None,
    active_outfit_id: Optional[str] = None,
    active_collection_id: Optional[str] = None,
) -> AssistantCommandResponse:
    cmd = command.strip()
    lower = cmd.lower()
    collections = ensure_default_collections(db, user.id)

    # 1. Create vibe folder / collection
    m_create = re.match(r"^(?:create|new|add)\s+(?:collection|vibe\s*folder|folder)\s+(.+)$", cmd, re.I)
    if m_create:
        name = m_create.group(1).strip().strip("\"'")[:120] or "New Vibe Folder"
        next_order = max((c.sort_order for c in collections), default=-1) + 1
        col = Collection(user_id=user.id, name=name, sort_order=next_order)
        db.add(col)
        db.commit()
        db.refresh(col)
        return AssistantCommandResponse(
            reply=f'Say less — created vibe folder "{name}". Drag any fit pic in or attach one below to file it here.',
            action="create_collection",
            collection_id=col.id,
            tags=[name],
        )

    # 2. Rename collection
    if lower.startswith("rename "):
        m_ren = re.match(
            r'^rename\s+(?:collection|vibe\s*folder)?\s*["\']?(.+?)["\']?\s+to\s+["\']?(.+?)["\']?$',
            cmd,
            re.I,
        )
        target_col = None
        new_name = ""
        if m_ren:
            old_q = m_ren.group(1).strip().lower()
            new_name = m_ren.group(2).strip()[:120]
            target_col = next((c for c in collections if c.name.lower() == old_q), None)
        if not target_col and active_collection_id:
            target_col = next((c for c in collections if c.id == active_collection_id), None)
        if not target_col and collections:
            target_col = collections[0]
        if not new_name:
            new_name = re.sub(r"^rename\s+(?:to\s+)?", "", cmd, flags=re.I).strip().strip("\"'")[:120]
        if target_col and new_name:
            old_name = target_col.name
            target_col.name = new_name
            db.commit()
            return AssistantCommandResponse(
                reply=f'Renamed "{old_name}" to "{new_name}".',
                action="rename_collection",
                collection_id=target_col.id,
                tags=[new_name],
            )

    # 3. Delete collection
    if lower.startswith("delete collection") or lower.startswith("remove collection"):
        target_col = next((c for c in collections if c.name.lower() in lower), None)
        if target_col:
            name = target_col.name
            db.query(Outfit).filter(Outfit.collection_id == target_col.id).update({"collection_id": None})
            db.delete(target_col)
            db.commit()
            return AssistantCommandResponse(
                reply=f'Removed "{name}". Any fits inside stay safe in Recents.',
                action="delete_collection",
            )
        return AssistantCommandResponse(
            reply="Which vibe folder should I remove? Name it in your command.",
            action="clarify",
        )

    # 4. Select lowest prices in active outfit
    if active_outfit_id and ("lowest" in lower or "green" in lower or "cheapest" in lower):
        outfit = (
            db.query(Outfit)
            .filter(Outfit.id == active_outfit_id, Outfit.user_id == user.id)
            .first()
        )
        if outfit:
            total = 0.0
            for item in outfit.items:
                p = _attach_lowest_to_item(db, user.id, outfit.id, item)
                if p:
                    total += p
            db.commit()
            return AssistantCommandResponse(
                reply=f'Locked the lowest green-rated store on all {len(outfit.items)} pieces in "{outfit.name}". Exact sum is ₹{int(round(total)):,}.',
                action="select_lowest_all",
                updated_outfit_id=outfit.id,
                tags=["Meesho / Lowest", f"₹{int(round(total)):,}"],
            )

    # 5. Filter grid commands
    m_under = re.search(r"under\s*₹?\s*(\d+)", lower)
    if m_under:
        cap = int(m_under.group(1))
        return AssistantCommandResponse(
            reply=f"Filtered your fits to looks under ₹{cap:,}.",
            action="filter_grid",
            filter_max_budget=cap,
            tags=[f"Under ₹{cap:,}"],
        )
    if "reset" in lower or "show all fits" in lower:
        return AssistantCommandResponse(
            reply="Cleared budget filters and restored all fits in this collection.",
            action="filter_grid",
            reset_filters=True,
        )

    # 6. Move an existing outfit to a collection
    if lower.startswith("move "):
        user_outfits = db.query(Outfit).filter(Outfit.user_id == user.id).all()
        dst_col = next((c for c in collections if c.name.lower() in lower), None)
        fit = next((o for o in user_outfits if o.name.lower() in lower), None)
        if not fit and active_outfit_id:
            fit = next((o for o in user_outfits if o.id == active_outfit_id), None)
        if fit and dst_col:
            fit.collection_id = dst_col.id
            db.commit()
            return AssistantCommandResponse(
                reply=f'Moved "{fit.name}" to {dst_col.name}.',
                action="move_fit",
                updated_outfit_id=fit.id,
                collection_id=dst_col.id,
                tags=[dst_col.name],
            )

    # 7. Upload / Add fit with optional attached image_id + name + target collection
    if image_id or "add" in lower or "file" in lower or "name it" in lower:
        target_col = next((c for c in collections if c.name.lower() in lower), None)
        if not target_col:
            m_folder = re.search(
                r'(?:to|into|in)\s+["\']?([a-z0-9 &_-]{2,40}?)["\']?(?:\s+(?:as|and|named|name\s+it)\b|$)',
                cmd,
                re.I,
            )
            if m_folder:
                folder_candidate = m_folder.group(1).strip()
                if folder_candidate.lower() not in ("recents", "recent", "my fits", "workspace"):
                    existing_match = next(
                        (c for c in collections if c.name.lower() == folder_candidate.lower()),
                        None,
                    )
                    if existing_match:
                        target_col = existing_match
                    else:
                        next_order = max((c.sort_order for c in collections), default=-1) + 1
                        display_folder = folder_candidate.title() if folder_candidate.islower() else folder_candidate
                        target_col = Collection(user_id=user.id, name=display_folder[:120], sort_order=next_order)
                        db.add(target_col)
                        db.flush()
        if not target_col and active_collection_id:
            target_col = next((c for c in collections if c.id == active_collection_id), None)

        m_name = re.search(r'(?:as|name it|named)\s+["\']?([^"\']+)["\']?$', cmd, re.I)
        custom_name = m_name.group(1).strip()[:160] if m_name else None

        img = None
        if image_id:
            img = (
                db.query(UploadedImage)
                .filter(UploadedImage.id == image_id, UploadedImage.user_id == user.id)
                .first()
            )

        detected_items = []
        suggested_name = custom_name or "Inspired Look"
        suggested_cat = "Casual"
        if img:
            src_path = _upload_root() / img.filename
            if src_path.exists():
                breakdown, _warn = await analyze_outfit_image(src_path)
                img.ai_status = "completed" if not _warn else "failed"
                img.ai_summary = breakdown.outfit_summary
                detected_items = breakdown.items
                if not custom_name and breakdown.suggested_name:
                    suggested_name = breakdown.suggested_name
                if breakdown.suggested_category:
                    suggested_cat = breakdown.suggested_category

        outfit = Outfit(
            user_id=user.id,
            name=suggested_name,
            category=suggested_cat,
            collection_id=target_col.id if target_col else None,
            primary_image_id=img.id if img else None,
        )
        db.add(outfit)
        db.flush()

        # If AI found no items (or no image attached), seed 2 editable starter slots
        if not detected_items:
            starter_items = [
                ("Top", f"{suggested_name} Topwear", "Neutral", "Solid", "Casual"),
                ("Bottom", f"{suggested_name} Bottomwear", "Dark", "Solid", "Casual"),
            ]
            for idx, (cat, lbl, col_v, pat, sty) in enumerate(starter_items):
                oi = OutfitItem(
                    outfit_id=outfit.id,
                    user_id=user.id,
                    source_image_id=img.id if img else None,
                    sort_order=idx,
                    category=cat,
                    label=lbl,
                    color=col_v,
                    pattern=pat,
                    style=sty,
                )
                db.add(oi)
                db.flush()
                _attach_lowest_to_item(db, user.id, outfit.id, oi)
        else:
            for idx, d in enumerate(detected_items):
                crop_name = None
                if img and d.bbox:
                    src_path = _upload_root() / img.filename
                    crop_name = create_crop_image(
                        src_path,
                        _upload_root() / "crops" / f"crop_{uuid.uuid4().hex[:16]}.jpg",
                        BoundingBox(
                            ymin=d.bbox.ymin,
                            xmin=d.bbox.xmin,
                            ymax=d.bbox.ymax,
                            xmax=d.bbox.xmax,
                        ),
                    )
                oi = OutfitItem(
                    outfit_id=outfit.id,
                    user_id=user.id,
                    source_image_id=img.id if img else None,
                    sort_order=idx,
                    category=d.category,
                    label=d.label,
                    color=d.color,
                    pattern=d.pattern,
                    style=d.style,
                    uncertain=d.uncertain,
                    uncertainty_reason=d.uncertainty_reason,
                    crop_ymin=d.bbox.ymin if d.bbox else None,
                    crop_xmin=d.bbox.xmin if d.bbox else None,
                    crop_ymax=d.bbox.ymax if d.bbox else None,
                    crop_xmax=d.bbox.xmax if d.bbox else None,
                    crop_filename=crop_name,
                )
                db.add(oi)
                db.flush()
                _attach_lowest_to_item(db, user.id, outfit.id, oi)

        db.commit()
        saved_outfit = db.query(Outfit).filter(Outfit.id == outfit.id).first()
        piece_count = len(saved_outfit.items) if saved_outfit else 0
        min_sum = sum(
            (it.selected_wishlist_item.product.price_inr or 0)
            for it in (saved_outfit.items if saved_outfit else [])
            if it.selected_wishlist_item and it.selected_wishlist_item.product
        )
        folder_label = target_col.name if target_col else "Recents"
        return AssistantCommandResponse(
            reply=f'Say less — added "{suggested_name}" to {folder_label}. Found {piece_count} pieces starting at ₹{int(round(min_sum)):,} across Meesho, Flipkart, Amazon, Trends, and Nykaa.',
            action="add_fit",
            created_outfit_id=outfit.id,
            collection_id=target_col.id if target_col else None,
            tags=[f"₹{int(round(min_sum)):,} min", f"{piece_count} pieces", folder_label],
        )

    return AssistantCommandResponse(
        reply='Try "Create collection Winter", attach a photo with "Add to Winter as Linen Fit", or click any fit card to compare prices across 5 stores.',
        action="help",
    )
