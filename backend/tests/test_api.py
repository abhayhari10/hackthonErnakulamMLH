import io
from pathlib import Path
import sys
import pytest
from fastapi.testclient import TestClient
from PIL import Image

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.main import app  # noqa: E402


@pytest.fixture
def client(tmp_path, monkeypatch):
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from app.config import settings
    from app.database import Base, get_db
    from app.catalog import ensure_catalog_seeded

    test_upload = tmp_path / "uploads"
    test_upload.mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr(settings, "upload_dir", str(test_upload))
    monkeypatch.setattr(settings, "gemini_api_key", "")
    monkeypatch.setattr(settings, "openai_api_key", "")

    test_db = tmp_path / "test.db"
    test_engine = create_engine(f"sqlite:///{test_db}", connect_args={"check_same_thread": False}, future=True)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine, future=True)

    Base.metadata.create_all(bind=test_engine)
    db = TestingSessionLocal()
    ensure_catalog_seeded(db)
    db.close()

    def override_get_db():
        s = TestingSessionLocal()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as c:
            yield c
    finally:
        app.dependency_overrides.clear()


def _make_jpeg_bytes(color=(180, 140, 150)) -> bytes:
    img = Image.new("RGB", (400, 500), color=color)
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    return buf.getvalue()


def test_auth_isolation_outfits_budget_and_no_duplicate_purchases(client):
    # 1. Signup User A and User B
    r_a = client.post("/api/auth/signup", json={"name": "Asha", "email": "asha@example.com", "password": "password123"})
    assert r_a.status_code == 201
    token_a = r_a.json()["access_token"]
    headers_a = {"Authorization": f"Bearer {token_a}"}

    r_b = client.post("/api/auth/signup", json={"name": "Rohan", "email": "rohan@example.com", "password": "password123"})
    assert r_b.status_code == 201
    token_b = r_b.json()["access_token"]
    headers_b = {"Authorization": f"Bearer {token_b}"}

    # 2. Upload image (graceful fallback when gemini_api_key is empty in test)
    up = client.post(
        "/api/uploads/analyze",
        headers=headers_a,
        files={"file": ("look1.jpg", _make_jpeg_bytes(), "image/jpeg")},
    )
    assert up.status_code == 200
    img1_id = up.json()["image"]["id"]

    up2 = client.post(
        "/api/uploads/analyze",
        headers=headers_a,
        files={"file": ("look2.jpg", _make_jpeg_bytes((80, 100, 120)), "image/jpeg")},
    )
    assert up2.status_code == 200
    img2_id = up2.json()["image"]["id"]

    # User B cannot view User A's image
    r_forbidden = client.get(f"/api/media/images/{img1_id}", headers=headers_b)
    assert r_forbidden.status_code == 404

    # 3. Create Outfit 1 without products (allowed!)
    o1 = client.post(
        "/api/outfits",
        headers=headers_a,
        json={
            "name": "College Linen Look",
            "category": "College",
            "primary_image_id": img1_id,
            "budget_inr": 2500,
            "items": [
                {
                    "source_image_id": img1_id,
                    "category": "Top",
                    "label": "Cream linen shirt",
                    "color": "Cream",
                    "pattern": "Solid",
                    "style": "Relaxed",
                    "manual_crop": True,
                    "bbox": {"ymin": 100, "xmin": 200, "ymax": 500, "xmax": 800},
                },
                {
                    "source_image_id": img2_id,  # combined from second inspiration image!
                    "category": "Footwear",
                    "label": "White court sneakers",
                    "color": "White",
                    "pattern": "Solid",
                    "style": "Casual",
                },
            ],
        },
    )
    assert o1.status_code == 201
    outfit1 = o1.json()
    assert len(outfit1["items"]) == 2
    assert outfit1["items"][0]["crop_url"] is not None
    assert outfit1["items"][1]["source_image_id"] == img2_id

    # User B cannot access User A's outfit
    assert client.get(f"/api/outfits/{outfit1['id']}", headers=headers_b).status_code == 404

    # 4. Product discovery for Top
    sr = client.get(
        "/api/products/search",
        headers=headers_a,
        params={"q": "Cream linen shirt", "category": "Top", "color": "Cream"},
    )
    assert sr.status_code == 200
    search_data = sr.json()
    assert len(search_data["closest_match"]) >= 1
    assert len(search_data["cheapest_alternative"]) >= 1
    assert len(search_data["best_value"]) >= 1
    assert search_data["closest_match"][0]["product"]["price_status"] == "cached"

    top_product_id = search_data["closest_match"][0]["product"]["id"]
    top_price = search_data["closest_match"][0]["product"]["price_inr"]

    # Search footwear
    sr_shoe = client.get(
        "/api/products/search",
        headers=headers_a,
        params={"q": "White court sneakers", "category": "Footwear", "color": "White"},
    )
    shoe_product_id = sr_shoe.json()["closest_match"][0]["product"]["id"]

    # 5. Save products to wishlist & attach to outfit items
    wl_top = client.post(
        "/api/wishlist",
        headers=headers_a,
        json={
            "product_id": top_product_id,
            "status": "want_to_buy",
            "outfit_ids": [outfit1["id"]],
            "outfit_item_id": outfit1["items"][0]["id"],
        },
    )
    assert wl_top.status_code == 201
    wl_top_id = wl_top.json()["id"]

    wl_shoe = client.post(
        "/api/wishlist",
        headers=headers_a,
        json={
            "product_id": shoe_product_id,
            "status": "already_own",
            "outfit_ids": [outfit1["id"]],
            "outfit_item_id": outfit1["items"][1]["id"],
        },
    )
    assert wl_shoe.status_code == 201

    # Check budget summary: owned shoe must NOT count as spent or pending; top counts as pending!
    o1_updated = client.get(f"/api/outfits/{outfit1['id']}", headers=headers_a).json()
    bs = o1_updated["budget_summary"]
    assert bs["owned_items"] == 1
    assert bs["pending_items"] == 1
    assert bs["amount_spent_inr"] == 0.0
    assert bs["pending_cost_inr"] == top_price
    assert bs["completion_percent"] == 50

    # 6. Duplicate outfit & reuse same product -> purchase once, no duplicate purchase records!
    o2 = client.post(f"/api/outfits/{outfit1['id']}/duplicate", headers=headers_a)
    assert o2.status_code == 201

    # Save same top product again for outfit 2 -> reuses single wishlist item
    wl_top_again = client.post(
        "/api/wishlist",
        headers=headers_a,
        json={
            "product_id": top_product_id,
            "status": "purchased",
            "recorded_amount_inr": 1150,
            "outfit_ids": [o2.json()["id"]],
        },
    )
    assert wl_top_again.status_code == 201
    assert wl_top_again.json()["id"] == wl_top_id
    assert wl_top_again.json()["purchase"]["recorded_amount_inr"] == 1150

    all_wl = client.get("/api/wishlist", headers=headers_a).json()
    assert len([x for x in all_wl if x["product"]["id"] == top_product_id]) == 1

    # 7. Delete uploaded image & delete account
    del_img = client.delete(f"/api/uploads/{img1_id}", headers=headers_a)
    assert del_img.status_code == 204
    del_acc = client.delete("/api/account", headers=headers_a)
    assert del_acc.status_code == 204
    assert client.get("/api/account", headers=headers_a).status_code == 401


def test_manual_product_target_alert_reorder_and_upload_validation(client):
    r = client.post("/api/auth/demo")
    assert r.status_code == 200
    headers = {"Authorization": f"Bearer {r.json()['access_token']}"}

    # Invalid file type rejected clearly
    bad = client.post(
        "/api/uploads/analyze",
        headers=headers,
        files={"file": ("notes.txt", b"hello", "text/plain")},
    )
    assert bad.status_code == 400
    assert "JPG, PNG, or WEBP" in bad.json()["detail"]

    # Create outfit without primary image
    o = client.post(
        "/api/outfits",
        headers=headers,
        json={
            "name": "Party Look",
            "category": "Party",
            "budget_inr": 2000,
            "items": [
                {"category": "Top", "label": "Satin blouse", "color": "Burgundy"},
                {"category": "Bottom", "label": "Midi skirt", "color": "Black"},
            ],
        },
    ).json()
    item_ids = [it["id"] for it in o["items"]]

    # Reorder items & duplicate item
    reordered = client.post(
        f"/api/outfits/{o['id']}/items/reorder",
        headers=headers,
        json={"item_ids": [item_ids[1], item_ids[0]]},
    ).json()
    assert reordered["items"][0]["id"] == item_ids[1]

    duped = client.post(
        f"/api/outfits/{o['id']}/items/{item_ids[0]}/duplicate",
        headers=headers,
    ).json()
    assert len(duped["items"]) == 3

    # Add manual product via URL with target price >= price -> alert triggered
    manual_wl = client.post(
        "/api/wishlist/manual",
        headers=headers,
        json={
            "title": "Burgundy Satin Blouse",
            "retailer": "Myntra",
            "url": "https://www.myntra.com/tops/demo-blouse",
            "price_inr": 1100,
            "target_price_inr": 1200,
            "status": "want_to_buy",
            "outfit_ids": [o["id"]],
            "outfit_item_id": item_ids[0],
        },
    ).json()
    assert manual_wl["price_alert_triggered"] is True
    assert manual_wl["product"]["price_status"] == "user_entered"

    # Transition to purchased -> recorded spent, then back to already_own -> spent becomes 0
    purchased = client.patch(
        f"/api/wishlist/{manual_wl['id']}",
        headers=headers,
        json={"status": "purchased", "recorded_amount_inr": 999},
    ).json()
    assert purchased["purchase"]["recorded_amount_inr"] == 999

    outfit_after_purchase = client.get(f"/api/outfits/{o['id']}", headers=headers).json()
    assert outfit_after_purchase["budget_summary"]["amount_spent_inr"] == 999.0

    owned = client.patch(
        f"/api/wishlist/{manual_wl['id']}",
        headers=headers,
        json={"status": "already_own"},
    ).json()
    assert owned["purchase"] is None
    outfit_after_own = client.get(f"/api/outfits/{o['id']}", headers=headers).json()
    assert outfit_after_own["budget_summary"]["amount_spent_inr"] == 0.0


def test_collections_store_findings_lock_lowest_and_fit_bestie(client):
    r = client.post("/api/auth/demo")
    assert r.status_code == 200
    headers = {"Authorization": f"Bearer {r.json()['access_token']}"}

    # Collections start empty (no pre-seeded folders)
    cols = client.get("/api/collections", headers=headers).json()
    assert cols == []

    # Create collection via Nila command
    cmd_res = client.post(
        "/api/assistant/command",
        headers=headers,
        json={"command": "Create collection Main Character Fits"},
    )
    assert cmd_res.status_code == 200
    assert cmd_res.json()["action"] == "create_collection"
    new_col_id = cmd_res.json()["collection_id"]

    # Create outfit inside collection and inspect store_findings + item-relevant preview_image_url
    o = client.post(
        "/api/outfits",
        headers=headers,
        json={
            "name": "Lavender Cargo Fit",
            "category": "Casual",
            "collection_id": new_col_id,
            "items": [
                {"category": "Top", "label": "Oversized Lavender Tee", "color": "Lavender", "pattern": "Solid"},
                {"category": "Bottom", "label": "Charcoal Utility Cargo Pants", "color": "Charcoal"},
            ],
        },
    ).json()
    assert o["collection_id"] == new_col_id
    assert o["items"][0]["crop_url"] is None
    assert "/api/catalog/thumb/piece.svg" in o["items"][0]["preview_image_url"]
    assert len(o["items"][0]["store_findings"]) == 5
    tiers = [f["rate_tier"] for f in o["items"][0]["store_findings"]]
    assert tiers[0] == "min"
    assert tiers[-1] == "max"

    # Lock lowest bundle
    locked = client.post(f"/api/outfits/{o['id']}/lock-lowest", headers=headers).json()
    assert all(it["selected_wishlist_item_id"] is not None for it in locked["items"])
    assert any(f["is_selected"] for f in locked["items"][0]["store_findings"])

    # Rename collection
    ren = client.patch(
        f"/api/collections/{new_col_id}",
        headers=headers,
        json={"name": "Monsoon Fits"},
    )
    assert ren.status_code == 200
    assert ren.json()["name"] == "Monsoon Fits"

    # Delete collection keeps outfit safe in Recents
    del_col = client.delete(f"/api/collections/{new_col_id}", headers=headers)
    assert del_col.status_code == 204
    o_after = client.get(f"/api/outfits/{o['id']}", headers=headers).json()
    assert o_after["collection_id"] is None
