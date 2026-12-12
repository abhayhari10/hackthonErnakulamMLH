import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return str(uuid.uuid4())


class User(Base):
    __tablename__ = "users"

    id = Column(String(36), primary_key=True, default=new_id)
    email = Column(String(255), unique=True, nullable=False, index=True)
    name = Column(String(120), nullable=False)
    password_hash = Column(String(255), nullable=False)
    currency = Column(String(8), nullable=False, default="INR")
    price_alerts_enabled = Column(Boolean, nullable=False, default=True)
    email_notifications_enabled = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    images = relationship("UploadedImage", back_populates="user", cascade="all, delete-orphan")
    collections = relationship("Collection", back_populates="user", cascade="all, delete-orphan", order_by="Collection.sort_order")
    outfits = relationship("Outfit", back_populates="user", cascade="all, delete-orphan")
    wishlist_items = relationship("WishlistItem", back_populates="user", cascade="all, delete-orphan")
    purchases = relationship("Purchase", back_populates="user", cascade="all, delete-orphan")


class Collection(Base):
    __tablename__ = "collections"

    id = Column(String(36), primary_key=True, default=new_id)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(120), nullable=False)
    sort_order = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    user = relationship("User", back_populates="collections")
    outfits = relationship("Outfit", back_populates="collection")


class UploadedImage(Base):
    __tablename__ = "uploaded_images"

    id = Column(String(36), primary_key=True, default=new_id)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    filename = Column(String(255), nullable=False)
    original_filename = Column(String(255), nullable=False)
    content_type = Column(String(64), nullable=False)
    file_size = Column(Integer, nullable=False)
    width = Column(Integer, nullable=False, default=0)
    height = Column(Integer, nullable=False, default=0)
    ai_status = Column(String(32), nullable=False, default="pending")
    ai_summary = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    user = relationship("User", back_populates="images")


class Outfit(Base):
    __tablename__ = "outfits"

    id = Column(String(36), primary_key=True, default=new_id)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(160), nullable=False)
    category = Column(String(40), nullable=True)  # College, Casual, Party, Vacation, Formal
    collection_id = Column(String(36), ForeignKey("collections.id", ondelete="SET NULL"), nullable=True, index=True)
    primary_image_id = Column(String(36), ForeignKey("uploaded_images.id", ondelete="SET NULL"), nullable=True)
    budget_inr = Column(Float, nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    user = relationship("User", back_populates="outfits")
    collection = relationship("Collection", back_populates="outfits")
    primary_image = relationship("UploadedImage", foreign_keys=[primary_image_id])
    items = relationship(
        "OutfitItem",
        back_populates="outfit",
        cascade="all, delete-orphan",
        order_by="OutfitItem.sort_order",
    )
    wishlist_links = relationship(
        "OutfitWishlistLink",
        back_populates="outfit",
        cascade="all, delete-orphan",
    )


class Product(Base):
    __tablename__ = "products"

    id = Column(String(36), primary_key=True, default=new_id)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    canonical_key = Column(String(512), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    retailer = Column(String(80), nullable=False)
    url = Column(Text, nullable=False)
    image_url = Column(Text, nullable=True)
    price_inr = Column(Float, nullable=True)
    currency = Column(String(8), nullable=False, default="INR")
    # verified_current | cached | user_entered | unverified_search
    price_status = Column(String(32), nullable=False, default="cached")
    # in_stock | limited_stock | check_retailer | unavailable
    availability = Column(String(32), nullable=False, default="check_retailer")
    category = Column(String(64), nullable=True)
    color = Column(String(64), nullable=True)
    pattern = Column(String(64), nullable=True)
    style = Column(String(64), nullable=True)
    source_attribution = Column(String(160), nullable=False, default="Curated reference catalog")
    last_checked_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    price_history = relationship("PriceHistory", back_populates="product", cascade="all, delete-orphan")


class PriceHistory(Base):
    __tablename__ = "price_history"

    id = Column(String(36), primary_key=True, default=new_id)
    product_id = Column(String(36), ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True)
    observed_price_inr = Column(Float, nullable=False)
    price_status = Column(String(32), nullable=False, default="cached")
    source = Column(String(160), nullable=False)
    observed_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    product = relationship("Product", back_populates="price_history")


class WishlistItem(Base):
    __tablename__ = "wishlist_items"
    __table_args__ = (UniqueConstraint("user_id", "product_id", name="uq_wishlist_user_product"),)

    id = Column(String(36), primary_key=True, default=new_id)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id = Column(String(36), ForeignKey("products.id", ondelete="CASCADE"), nullable=False)
    # want_to_buy | already_own | purchased | looking_for_alternative
    status = Column(String(32), nullable=False, default="want_to_buy")
    target_price_inr = Column(Float, nullable=True)
    notes = Column(Text, nullable=True)
    saved_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)

    user = relationship("User", back_populates="wishlist_items")
    product = relationship("Product")
    purchase = relationship("Purchase", back_populates="wishlist_item", uselist=False, cascade="all, delete-orphan")
    outfit_links = relationship("OutfitWishlistLink", back_populates="wishlist_item", cascade="all, delete-orphan")


class Purchase(Base):
    __tablename__ = "purchases"
    __table_args__ = (UniqueConstraint("user_id", "product_id", name="uq_purchase_user_product"),)

    id = Column(String(36), primary_key=True, default=new_id)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id = Column(String(36), ForeignKey("products.id", ondelete="CASCADE"), nullable=False)
    wishlist_item_id = Column(String(36), ForeignKey("wishlist_items.id", ondelete="CASCADE"), nullable=False, unique=True)
    recorded_amount_inr = Column(Float, nullable=False)
    purchased_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    notes = Column(Text, nullable=True)

    user = relationship("User", back_populates="purchases")
    product = relationship("Product")
    wishlist_item = relationship("WishlistItem", back_populates="purchase")


class OutfitItem(Base):
    __tablename__ = "outfit_items"

    id = Column(String(36), primary_key=True, default=new_id)
    outfit_id = Column(String(36), ForeignKey("outfits.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    source_image_id = Column(String(36), ForeignKey("uploaded_images.id", ondelete="SET NULL"), nullable=True)
    sort_order = Column(Integer, nullable=False, default=0)
    category = Column(String(48), nullable=False)
    label = Column(String(180), nullable=False)
    color = Column(String(64), nullable=True)
    pattern = Column(String(64), nullable=True)
    style = Column(String(64), nullable=True)
    uncertain = Column(Boolean, nullable=False, default=False)
    uncertainty_reason = Column(Text, nullable=True)
    crop_ymin = Column(Integer, nullable=True)
    crop_xmin = Column(Integer, nullable=True)
    crop_ymax = Column(Integer, nullable=True)
    crop_xmax = Column(Integer, nullable=True)
    crop_filename = Column(String(255), nullable=True)
    target_budget_inr = Column(Float, nullable=True)
    selected_wishlist_item_id = Column(String(36), ForeignKey("wishlist_items.id", ondelete="SET NULL"), nullable=True)
    user_corrected = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    outfit = relationship("Outfit", back_populates="items")
    source_image = relationship("UploadedImage")
    selected_wishlist_item = relationship("WishlistItem", foreign_keys=[selected_wishlist_item_id])


class OutfitWishlistLink(Base):
    __tablename__ = "outfit_wishlist_links"

    outfit_id = Column(String(36), ForeignKey("outfits.id", ondelete="CASCADE"), primary_key=True)
    wishlist_item_id = Column(String(36), ForeignKey("wishlist_items.id", ondelete="CASCADE"), primary_key=True)

    outfit = relationship("Outfit", back_populates="wishlist_links")
    wishlist_item = relationship("WishlistItem", back_populates="outfit_links")
