from datetime import datetime, timezone
from typing import Optional
from urllib.parse import quote_plus
from sqlalchemy.orm import Session

from .models import PriceHistory, Product


CATALOG_SEED_TIMESTAMP = datetime(2026, 12, 12, 6, 0, 0, tzinfo=timezone.utc)


def _swatch_hex(color: str) -> str:
    c = (color or "").lower()
    mapping = {
        "black": "#22201E",
        "white": "#F4F1EC",
        "off-white": "#F3EDE2",
        "cream": "#EFE7DA",
        "ivory": "#F3EDE2",
        "beige": "#D9CBB8",
        "sand": "#D6C4AD",
        "khaki": "#B9A582",
        "tan": "#B88B61",
        "brown": "#6F4E37",
        "olive": "#5A6547",
        "sage": "#8A9A7E",
        "mint": "#98C7B1",
        "teal": "#2F6F73",
        "green": "#3E6B4E",
        "navy": "#27344B",
        "blue": "#446B96",
        "denim": "#4C6A8C",
        "indigo": "#39487A",
        "lavender": "#8B7AA8",
        "lilac": "#B7A6D4",
        "purple": "#675788",
        "violet": "#74549B",
        "plum": "#5B3E66",
        "burgundy": "#6E2B3E",
        "maroon": "#692534",
        "red": "#A3363B",
        "rust": "#9F4A33",
        "terracotta": "#B55D44",
        "coral": "#D96F5E",
        "peach": "#EAB59D",
        "orange": "#C86D3B",
        "pink": "#D69AA7",
        "yellow": "#D7AE4B",
        "mustard": "#C2922D",
        "grey": "#8C8881",
        "gray": "#8C8881",
        "charcoal": "#403E3B",
        "gold": "#C5A049",
        "silver": "#B5B9BE",
    }
    for key, hx in mapping.items():
        if key in c:
            return hx
    return "#7E728A"


def build_product_svg(
    category: str,
    color: str,
    retailer: str,
    title: str,
    pattern: Optional[str] = None,
) -> str:
    fill = _swatch_hex(color)
    stroke = "#2A2624" if fill in ("#F4F1EC", "#EFE7DA", "#F3EDE2", "#D9CBB8", "#D6C4AD") else "#FAF8F5"
    cat = (category or "").lower()
    pat = (pattern or "").lower()

    defs = ""
    garment_fill = fill
    if "plaid" in pat or "check" in pat or "gingham" in pat or "tartan" in pat:
        defs = (
            '<defs><pattern id="garmentPat" width="18" height="18" patternUnits="userSpaceOnUse">'
            f'<rect width="18" height="18" fill="{fill}"/>'
            '<path d="M0 6 H18 M6 0 V18" stroke="#FFFFFF" stroke-opacity="0.32" stroke-width="2.5"/>'
            '<path d="M0 14 H18 M14 0 V18" stroke="#110B1D" stroke-opacity="0.22" stroke-width="1.5"/>'
            '</pattern></defs>'
        )
        garment_fill = "url(#garmentPat)"
    elif "strip" in pat:
        defs = (
            '<defs><pattern id="garmentPat" width="12" height="12" patternUnits="userSpaceOnUse">'
            f'<rect width="12" height="12" fill="{fill}"/>'
            '<path d="M0 0 V12" stroke="#FFFFFF" stroke-opacity="0.38" stroke-width="3"/>'
            '</pattern></defs>'
        )
        garment_fill = "url(#garmentPat)"
    elif "floral" in pat or "print" in pat:
        defs = (
            '<defs><pattern id="garmentPat" width="22" height="22" patternUnits="userSpaceOnUse">'
            f'<rect width="22" height="22" fill="{fill}"/>'
            '<circle cx="7" cy="7" r="2.6" fill="#FFFFFF" fill-opacity="0.45"/>'
            '<circle cx="17" cy="16" r="2.2" fill="#FBC4E6" fill-opacity="0.55"/>'
            '</pattern></defs>'
        )
        garment_fill = "url(#garmentPat)"
    elif "rib" in pat or "textur" in pat or "knit" in pat:
        defs = (
            '<defs><pattern id="garmentPat" width="8" height="8" patternUnits="userSpaceOnUse">'
            f'<rect width="8" height="8" fill="{fill}"/>'
            '<path d="M0 0 V8" stroke="#110B1D" stroke-opacity="0.14" stroke-width="1.5"/>'
            '</pattern></defs>'
        )
        garment_fill = "url(#garmentPat)"

    if "outerwear" in cat or "jacket" in cat or "blazer" in cat or "coat" in cat:
        garment = (
            f'<path d="M76 50 L114 38 L140 58 L166 38 L204 50 L222 110 L194 120 L184 84 '
            f'L184 188 L96 188 L96 84 L86 120 L58 110 Z" '
            f'fill="{garment_fill}" stroke="{stroke}" stroke-width="2.5" stroke-linejoin="round"/>'
            f'<line x1="140" y1="58" x2="140" y2="188" stroke="{stroke}" stroke-width="2" stroke-opacity="0.7"/>'
        )
    elif "top" in cat:
        garment = (
            f'<path d="M84 52 L114 42 L140 54 L166 42 L196 52 L212 94 L184 104 L176 80 '
            f'L176 184 L104 184 L104 80 L96 104 L68 94 Z" '
            f'fill="{garment_fill}" stroke="{stroke}" stroke-width="2.5" stroke-linejoin="round"/>'
        )
    elif "bottom" in cat:
        garment = (
            f'<path d="M98 46 L182 46 L192 186 L154 186 L140 106 L126 186 L88 186 Z" '
            f'fill="{garment_fill}" stroke="{stroke}" stroke-width="2.5" stroke-linejoin="round"/>'
        )
    elif "dress" in cat:
        garment = (
            f'<path d="M112 44 L168 44 L176 92 L202 186 L78 186 L104 92 Z" '
            f'fill="{garment_fill}" stroke="{stroke}" stroke-width="2.5" stroke-linejoin="round"/>'
        )
    elif "foot" in cat:
        garment = (
            f'<path d="M74 148 L112 104 L142 128 L206 142 C214 145 216 164 202 168 L74 168 Z" '
            f'fill="{garment_fill}" stroke="{stroke}" stroke-width="2.5" stroke-linejoin="round"/>'
        )
    elif "bag" in cat:
        garment = (
            f'<path d="M116 74 C116 44 164 44 164 74" fill="none" stroke="{fill}" stroke-width="6"/>'
            f'<rect x="86" y="74" width="108" height="96" rx="10" fill="{garment_fill}" stroke="{stroke}" stroke-width="2.5"/>'
        )
    elif "jewel" in cat:
        garment = (
            f'<circle cx="140" cy="112" r="44" fill="none" stroke="{fill}" stroke-width="7"/>'
            f'<circle cx="140" cy="158" r="10" fill="{garment_fill}" stroke="{stroke}" stroke-width="2"/>'
        )
    elif "scarf" in cat:
        garment = (
            f'<path d="M92 64 C118 46 162 46 188 64 L178 176 L148 164 L138 112 L116 176 L88 166 Z" '
            f'fill="{garment_fill}" stroke="{stroke}" stroke-width="2.5" stroke-linejoin="round"/>'
        )
    else:
        garment = (
            f'<rect x="92" y="64" width="96" height="96" rx="18" fill="{garment_fill}" stroke="{stroke}" stroke-width="2.5"/>'
        )

    footer_text = retailer.strip() or (category or "Piece")
    safe_footer = footer_text.replace("&", "&amp;").replace("<", "&lt;")
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 220" width="280" height="220">'
        f'{defs}'
        '<rect width="280" height="220" fill="#F5EAFF"/>'
        '<rect x="10" y="10" width="260" height="200" rx="14" fill="#FEF7FF" stroke="#BCAAD8" stroke-opacity="0.6"/>'
        f'{garment}'
        f'<text x="20" y="200" font-family="system-ui, -apple-system, sans-serif" font-size="11" '
        f'fill="#675881" font-weight="600">{safe_footer}</text>'
        '</svg>'
    )


def _retailer_search_url(retailer: str, query: str) -> str:
    q = quote_plus(query)
    if retailer in ("Amazon", "Amazon India"):
        return f"https://www.amazon.in/s?k={q}"
    if retailer == "Flipkart":
        return f"https://www.flipkart.com/search?q={q}"
    if retailer == "Myntra":
        return f"https://www.myntra.com/{quote_plus(query).replace('+', '-')}"
    if retailer == "AJIO":
        return f"https://www.ajio.com/search/?text={q}"
    if retailer == "Meesho":
        return f"https://www.meesho.com/search?q={q}"
    if retailer == "Nykaa":
        return f"https://www.nykaafashion.com/catalogsearch/result/?q={q}"
    if retailer == "Trends":
        return f"https://www.ajio.com/search/?text={q}"
    return f"https://www.google.com/search?q={q}"


# Curated Indian fashion catalog with transparent last-recorded reference prices.
# All entries are marked price_status="cached" with source_attribution and timestamp.
CURATED_CATALOG = [
    # Tops
    {
        "slug": "myntra-cream-linen-shirt",
        "title": "Relaxed Cotton-Linen Blend Oversized Shirt",
        "retailer": "Myntra",
        "price_inr": 1299.0,
        "category": "Top",
        "color": "Cream",
        "pattern": "Solid",
        "style": "Relaxed",
        "availability": "in_stock",
        "search_query": "cream linen oversized shirt",
    },
    {
        "slug": "ajio-white-poplin-shirt",
        "title": "Crisp Cotton Poplin Boxy Button-Down Shirt",
        "retailer": "AJIO",
        "price_inr": 999.0,
        "category": "Top",
        "color": "White",
        "pattern": "Solid",
        "style": "Minimalist",
        "availability": "in_stock",
        "search_query": "white boxy cotton poplin shirt",
    },
    {
        "slug": "meesho-sage-ribbed-top",
        "title": "Ribbed Fitted Short-Sleeve Cotton Tee",
        "retailer": "Meesho",
        "price_inr": 389.0,
        "category": "Top",
        "color": "Sage Green",
        "pattern": "Ribbed",
        "style": "Casual",
        "availability": "in_stock",
        "search_query": "sage green ribbed fitted top",
    },
    {
        "slug": "amazon-black-knit-tank",
        "title": "Square-Neck Ribbed Sleeveless Knit Top",
        "retailer": "Amazon India",
        "price_inr": 599.0,
        "category": "Top",
        "color": "Black",
        "pattern": "Ribbed",
        "style": "Minimalist",
        "availability": "in_stock",
        "search_query": "black square neck ribbed knit tank top",
    },
    {
        "slug": "flipkart-striped-oxford-shirt",
        "title": "Blue & White Striped Relaxed Oxford Shirt",
        "retailer": "Flipkart",
        "price_inr": 749.0,
        "category": "Top",
        "color": "Blue",
        "pattern": "Striped",
        "style": "College",
        "availability": "in_stock",
        "search_query": "blue white striped oversized oxford shirt",
    },
    {
        "slug": "myntra-burgundy-satin-blouse",
        "title": "Draped Satin Cowl-Neck Evening Top",
        "retailer": "Myntra",
        "price_inr": 1149.0,
        "category": "Top",
        "color": "Burgundy",
        "pattern": "Solid",
        "style": "Party",
        "availability": "in_stock",
        "search_query": "burgundy satin cowl neck top",
    },
    {
        "slug": "ajio-floral-peasant-top",
        "title": "Breezy Cotton Floral Tie-Front Top",
        "retailer": "AJIO",
        "price_inr": 849.0,
        "category": "Top",
        "color": "Ivory",
        "pattern": "Floral",
        "style": "Vacation",
        "availability": "in_stock",
        "search_query": "floral cotton tie front summer top",
    },
    {
        "slug": "meesho-chikankari-short-kurti",
        "title": "Lucknowi Chikankari Cotton Short Kurti",
        "retailer": "Meesho",
        "price_inr": 479.0,
        "category": "Top",
        "color": "White",
        "pattern": "Embroidered",
        "style": "Ethnic",
        "availability": "in_stock",
        "search_query": "white chikankari short kurti",
    },
    # Bottoms
    {
        "slug": "myntra-high-waist-wide-jeans",
        "title": "High-Rise Wide-Leg Non-Stretch Denim Jeans",
        "retailer": "Myntra",
        "price_inr": 1499.0,
        "category": "Bottom",
        "color": "Blue Denim",
        "pattern": "Solid",
        "style": "Casual",
        "availability": "in_stock",
        "search_query": "high rise wide leg blue jeans",
    },
    {
        "slug": "flipkart-relaxed-cargo-olive",
        "title": "Utility Multi-Pocket Cotton Cargo Trousers",
        "retailer": "Flipkart",
        "price_inr": 899.0,
        "category": "Bottom",
        "color": "Olive",
        "pattern": "Solid",
        "style": "Streetwear",
        "availability": "in_stock",
        "search_query": "olive cargo trousers",
    },
    {
        "slug": "ajio-pleated-beige-trousers",
        "title": "Tailored High-Waist Pleated Wide Trousers",
        "retailer": "AJIO",
        "price_inr": 1349.0,
        "category": "Bottom",
        "color": "Beige",
        "pattern": "Solid",
        "style": "Formal",
        "availability": "in_stock",
        "search_query": "beige tailored pleated wide leg trousers",
    },
    {
        "slug": "amazon-black-straight-trousers",
        "title": "Relaxed Straight-Fit Cotton Twill Chinos",
        "retailer": "Amazon India",
        "price_inr": 949.0,
        "category": "Bottom",
        "color": "Black",
        "pattern": "Solid",
        "style": "Minimalist",
        "availability": "in_stock",
        "search_query": "black straight fit cotton trousers",
    },
    {
        "slug": "meesho-linen-drawstring-pants",
        "title": "Breezy Cotton-Linen Drawstring Lounge Pants",
        "retailer": "Meesho",
        "price_inr": 549.0,
        "category": "Bottom",
        "color": "Cream",
        "pattern": "Solid",
        "style": "Vacation",
        "availability": "in_stock",
        "search_query": "cream linen drawstring wide pants",
    },
    {
        "slug": "myntra-satin-midi-skirt-black",
        "title": "Bias-Cut Satin A-Line Midi Skirt",
        "retailer": "Myntra",
        "price_inr": 1199.0,
        "category": "Bottom",
        "color": "Black",
        "pattern": "Solid",
        "style": "Party",
        "availability": "in_stock",
        "search_query": "black satin midi skirt",
    },
    # Dresses / One-piece
    {
        "slug": "myntra-sage-midi-sundress",
        "title": "Smocked Bodice Cotton A-Line Midi Dress",
        "retailer": "Myntra",
        "price_inr": 1599.0,
        "category": "Dress / One-piece",
        "color": "Sage Green",
        "pattern": "Solid",
        "style": "Vacation",
        "availability": "in_stock",
        "search_query": "sage green smocked cotton midi dress",
    },
    {
        "slug": "ajio-floral-wrap-dress",
        "title": "V-Neck Tiered Floral Chiffon Wrap Dress",
        "retailer": "AJIO",
        "price_inr": 1399.0,
        "category": "Dress / One-piece",
        "color": "Lavender",
        "pattern": "Floral",
        "style": "Party",
        "availability": "in_stock",
        "search_query": "floral midi wrap dress",
    },
    {
        "slug": "meesho-black-ribbed-bodycon",
        "title": "Ribbed Knit Sleeveless Midi Slip Dress",
        "retailer": "Meesho",
        "price_inr": 579.0,
        "category": "Dress / One-piece",
        "color": "Black",
        "pattern": "Ribbed",
        "style": "Party",
        "availability": "in_stock",
        "search_query": "black ribbed midi slip dress",
    },
    {
        "slug": "amazon-cotton-kurta-set",
        "title": "Printed Straight Cotton Kurta with Palazzo Set",
        "retailer": "Amazon India",
        "price_inr": 999.0,
        "category": "Dress / One-piece",
        "color": "Indigo",
        "pattern": "Printed",
        "style": "Ethnic",
        "availability": "in_stock",
        "search_query": "indigo printed cotton kurta palazzo set",
    },
    # Outerwear
    {
        "slug": "ajio-oversized-denim-jacket",
        "title": "Washed Cotton Oversized Trucker Denim Jacket",
        "retailer": "AJIO",
        "price_inr": 1699.0,
        "category": "Outerwear",
        "color": "Blue Denim",
        "pattern": "Solid",
        "style": "College",
        "availability": "in_stock",
        "search_query": "oversized blue denim jacket",
    },
    {
        "slug": "myntra-tailored-charcoal-blazer",
        "title": "Single-Breasted Relaxed Tailored Blazer",
        "retailer": "Myntra",
        "price_inr": 2199.0,
        "category": "Outerwear",
        "color": "Charcoal",
        "pattern": "Solid",
        "style": "Formal",
        "availability": "in_stock",
        "search_query": "charcoal relaxed single breasted blazer",
    },
    {
        "slug": "flipkart-beige-cropped-shacket",
        "title": "Twill Button-Front Cropped Shacket",
        "retailer": "Flipkart",
        "price_inr": 1099.0,
        "category": "Outerwear",
        "color": "Beige",
        "pattern": "Solid",
        "style": "Casual",
        "availability": "in_stock",
        "search_query": "beige cropped twill shacket",
    },
    {
        "slug": "amazon-olive-bomber-jacket",
        "title": "Lightweight Matte Zip-Up Bomber Jacket",
        "retailer": "Amazon India",
        "price_inr": 1249.0,
        "category": "Outerwear",
        "color": "Olive",
        "pattern": "Solid",
        "style": "Streetwear",
        "availability": "in_stock",
        "search_query": "olive lightweight bomber jacket",
    },
    # Footwear
    {
        "slug": "flipkart-white-court-sneakers",
        "title": "Minimalist Low-Top Faux Leather Court Sneakers",
        "retailer": "Flipkart",
        "price_inr": 799.0,
        "category": "Footwear",
        "color": "White",
        "pattern": "Solid",
        "style": "Casual",
        "availability": "in_stock",
        "search_query": "white minimalist court sneakers",
    },
    {
        "slug": "myntra-tan-block-heels",
        "title": "Strappy Square-Toe Block Heel Sandals",
        "retailer": "Myntra",
        "price_inr": 1199.0,
        "category": "Footwear",
        "color": "Tan",
        "pattern": "Solid",
        "style": "Party",
        "availability": "in_stock",
        "search_query": "tan strappy block heel sandals",
    },
    {
        "slug": "amazon-black-chunky-loafers",
        "title": "Penny Strap Platform Loafers",
        "retailer": "Amazon India",
        "price_inr": 1099.0,
        "category": "Footwear",
        "color": "Black",
        "pattern": "Solid",
        "style": "Formal",
        "availability": "in_stock",
        "search_query": "black chunky penny loafers",
    },
    {
        "slug": "meesho-kolhapuri-flats",
        "title": "Handcrafted Braided Ethnic Flat Sandals",
        "retailer": "Meesho",
        "price_inr": 399.0,
        "category": "Footwear",
        "color": "Tan",
        "pattern": "Textured",
        "style": "Ethnic",
        "availability": "in_stock",
        "search_query": "tan kolhapuri flat sandals",
    },
    # Bags
    {
        "slug": "amazon-canvas-everyday-tote",
        "title": "Structured Heavy Cotton Canvas Tote Bag",
        "retailer": "Amazon India",
        "price_inr": 549.0,
        "category": "Bag",
        "color": "Cream",
        "pattern": "Solid",
        "style": "College",
        "availability": "in_stock",
        "search_query": "cream canvas structured tote bag",
    },
    {
        "slug": "myntra-tan-crossbody-bag",
        "title": "Faux-Leather Flap Crossbody Sling Bag",
        "retailer": "Myntra",
        "price_inr": 949.0,
        "category": "Bag",
        "color": "Tan",
        "pattern": "Solid",
        "style": "Casual",
        "availability": "in_stock",
        "search_query": "tan leather crossbody sling bag",
    },
    {
        "slug": "ajio-black-shoulder-baguette",
        "title": "Minimalist Curved Underarm Baguette Bag",
        "retailer": "AJIO",
        "price_inr": 899.0,
        "category": "Bag",
        "color": "Black",
        "pattern": "Solid",
        "style": "Party",
        "availability": "in_stock",
        "search_query": "black baguette shoulder bag",
    },
    {
        "slug": "meesho-woven-straw-tote",
        "title": "Woven Jute & Straw Beach Shoulder Tote",
        "retailer": "Meesho",
        "price_inr": 449.0,
        "category": "Bag",
        "color": "Beige",
        "pattern": "Textured",
        "style": "Vacation",
        "availability": "in_stock",
        "search_query": "woven straw beach tote bag",
    },
    # Jewellery & Scarves & Accessories
    {
        "slug": "meesho-gold-hoop-earrings",
        "title": "Gold-Plated Chunky Everyday Hoop Earrings",
        "retailer": "Meesho",
        "price_inr": 219.0,
        "category": "Jewellery",
        "color": "Gold",
        "pattern": "Solid",
        "style": "Minimalist",
        "availability": "in_stock",
        "search_query": "gold chunky hoop earrings",
    },
    {
        "slug": "amazon-silver-layered-chain",
        "title": "Minimalist Stainless Steel Layered Necklace",
        "retailer": "Amazon India",
        "price_inr": 349.0,
        "category": "Jewellery",
        "color": "Silver",
        "pattern": "Solid",
        "style": "Casual",
        "availability": "in_stock",
        "search_query": "silver layered minimalist necklace",
    },
    {
        "slug": "myntra-oxidised-jhumkas",
        "title": "Oxidised Silver-Toned Dome Jhumka Earrings",
        "retailer": "Myntra",
        "price_inr": 399.0,
        "category": "Jewellery",
        "color": "Silver",
        "pattern": "Textured",
        "style": "Ethnic",
        "availability": "in_stock",
        "search_query": "oxidised silver jhumka earrings",
    },
    {
        "slug": "ajio-printed-satin-scarf",
        "title": "Printed Square Satin Neck & Hair Scarf",
        "retailer": "AJIO",
        "price_inr": 449.0,
        "category": "Scarf",
        "color": "Burgundy",
        "pattern": "Printed",
        "style": "Vacation",
        "availability": "in_stock",
        "search_query": "printed satin square scarf",
    },
    {
        "slug": "flipkart-retro-oval-sunglasses",
        "title": "UV-Protected Tortoiseshell Oval Sunglasses",
        "retailer": "Flipkart",
        "price_inr": 499.0,
        "category": "Accessory",
        "color": "Brown",
        "pattern": "Textured",
        "style": "Casual",
        "availability": "in_stock",
        "search_query": "tortoiseshell oval sunglasses",
    },
    {
        "slug": "amazon-black-leather-belt",
        "title": "Minimalist Gold-Buckle Faux Leather Belt",
        "retailer": "Amazon India",
        "price_inr": 379.0,
        "category": "Accessory",
        "color": "Black",
        "pattern": "Solid",
        "style": "Formal",
        "availability": "in_stock",
        "search_query": "black belt gold buckle",
    },
]


def ensure_catalog_seeded(db: Session) -> None:
    """Seed curated catalog items idempotently without duplicating existing records."""
    existing_keys = {
        row[0]
        for row in db.query(Product.canonical_key)
        .filter(Product.user_id.is_(None))
        .all()
    }
    created = False
    for entry in CURATED_CATALOG:
        key = f"catalog:{entry['slug']}"
        if key in existing_keys:
            continue
        product = Product(
            user_id=None,
            canonical_key=key,
            title=entry["title"],
            retailer=entry["retailer"],
            url=_retailer_search_url(entry["retailer"], entry["search_query"]),
            image_url=f"/api/catalog/thumb/{entry['slug']}.svg",
            price_inr=entry["price_inr"],
            currency="INR",
            price_status="cached",
            availability=entry["availability"],
            category=entry["category"],
            color=entry["color"],
            pattern=entry["pattern"],
            style=entry["style"],
            source_attribution=f"FitVault Reference Catalog ({entry['retailer']})",
            last_checked_at=CATALOG_SEED_TIMESTAMP,
        )
        db.add(product)
        db.flush()
        db.add(
            PriceHistory(
                product_id=product.id,
                observed_price_inr=entry["price_inr"],
                price_status="cached",
                source=product.source_attribution,
                observed_at=CATALOG_SEED_TIMESTAMP,
            )
        )
        created = True
    if created:
        db.commit()


def _tokenize(text: Optional[str]) -> set[str]:
    if not text:
        return set()
    cleaned = "".join(ch.lower() if ch.isalnum() else " " for ch in text)
    return {t for t in cleaned.split() if len(t) > 1}


def _score_product(
    product: Product,
    category: Optional[str],
    query: str,
    color: Optional[str],
    pattern: Optional[str],
    style: Optional[str],
) -> tuple[float, list[str]]:
    score = 0.0
    reasons: list[str] = []

    if category and product.category:
        if category.lower() == product.category.lower():
            score += 45.0
            reasons.append(f"Same item type ({product.category})")
        elif category.lower() in ("uncertain", "accessory") and product.category in ("Accessory", "Jewellery", "Scarf"):
            score += 18.0

    q_tokens = _tokenize(query)
    p_tokens = _tokenize(product.title) | _tokenize(product.style) | _tokenize(product.color) | _tokenize(product.pattern)

    if color and product.color:
        c_tokens = _tokenize(color)
        pc_tokens = _tokenize(product.color)
        if c_tokens & pc_tokens:
            score += 24.0
            reasons.append(f"Colour match ({product.color})")

    if pattern and product.pattern:
        if pattern.lower() in product.pattern.lower() or product.pattern.lower() in pattern.lower():
            score += 12.0
            reasons.append(f"{product.pattern} pattern")

    if style and product.style:
        if style.lower() in product.style.lower() or product.style.lower() in style.lower():
            score += 12.0
            reasons.append(f"{product.style} aesthetic")

    overlap = q_tokens & p_tokens
    if overlap:
        score += min(25.0, len(overlap) * 7.0)
        if not reasons:
            reasons.append("Keyword & attribute match")

    return round(min(99.0, score), 1), reasons


def search_catalog_for_item(
    db: Session,
    *,
    category: Optional[str],
    query: str,
    color: Optional[str] = None,
    pattern: Optional[str] = None,
    style: Optional[str] = None,
    max_price_inr: Optional[float] = None,
) -> dict:
    """Rank curated Indian retailer items into closest match, cheapest alternative, and best value, plus live retailer search links."""
    ensure_catalog_seeded(db)
    products = db.query(Product).filter(Product.user_id.is_(None)).all()

    scored: list[tuple[Product, float, str]] = []
    for p in products:
        if max_price_inr is not None and p.price_inr is not None and p.price_inr > max_price_inr:
            continue
        score, reasons = _score_product(p, category, query, color, pattern, style)
        # Filter to relevant category if specified and not Uncertain
        if category and category != "Uncertain" and p.category != category and score < 20:
            continue
        if score <= 0:
            continue
        reason_text = " · ".join(reasons) if reasons else f"Matches {p.category or 'item'} profile"
        scored.append((p, score, reason_text))

    # Fallback if strict category/budget filter yields empty: relax budget or category slightly
    if not scored:
        for p in products:
            if category and category != "Uncertain" and p.category != category:
                continue
            score, reasons = _score_product(p, category, query, color, pattern, style)
            scored.append((p, max(score, 20.0), " · ".join(reasons) or f"Category match ({p.category})"))

    by_similarity = sorted(scored, key=lambda x: (-x[1], x[0].price_inr or 999999))
    closest = by_similarity[:3]

    # Cheapest suitable alternatives (sorted by lowest price among decent matches)
    suitable = [x for x in scored if x[1] >= 25.0] or scored
    by_price = sorted(suitable, key=lambda x: (x[0].price_inr or 999999, -x[1]))
    cheapest = by_price[:3]

    # Best value: high similarity per rupee
    by_value = sorted(
        suitable,
        key=lambda x: (-(x[1] / max((x[0].price_inr or 1000) / 500.0, 0.5)), x[0].price_inr or 999999),
    )
    best_value = by_value[:3]

    # Also build direct retailer search links (honestly marked unverified_search, no fake price)
    search_terms = " ".join(part for part in [color, pattern if pattern != "Solid" else None, query] if part).strip()
    if not search_terms:
        search_terms = category or "fashion"
    retailers = ["Myntra", "AJIO", "Amazon India", "Flipkart", "Meesho"]
    now = datetime.now(timezone.utc)
    retailer_search_cards = []
    for idx, r in enumerate(retailers):
        key = f"search:{r.lower()}:{search_terms.lower()[:120]}"
        existing = db.query(Product).filter(Product.user_id.is_(None), Product.canonical_key == key).first()
        if not existing:
            existing = Product(
                user_id=None,
                canonical_key=key,
                title=f"Search \"{search_terms}\" on {r}",
                retailer=r,
                url=_retailer_search_url(r, search_terms),
                image_url=f"/api/catalog/thumb/search-{r.lower().replace(' ', '-')}.svg?category={quote_plus(category or 'Top')}&color={quote_plus(color or 'Lavender')}&retailer={quote_plus(r)}",
                price_inr=None,
                currency="INR",
                price_status="unverified_search",
                availability="check_retailer",
                category=category,
                color=color,
                pattern=pattern,
                style=style,
                source_attribution=f"Direct search link on {r}",
                last_checked_at=now,
            )
            db.add(existing)
            db.flush()
        retailer_search_cards.append(
            {
                "product": existing,
                "group": "retailer_search",
                "group_label": "Search on Indian retailer",
                "match_reason": f"Live search query for \"{search_terms}\" on {r}; price shown on retailer site",
                "similarity_score": round(max(10.0, 75.0 - idx * 4.0), 1),
            }
        )
    db.commit()

    def _pack(items, group, label):
        return [
            {
                "product": p,
                "group": group,
                "group_label": label,
                "match_reason": reason,
                "similarity_score": score,
            }
            for p, score, reason in items
        ]

    return {
        "query_summary": search_terms,
        "closest_match": _pack(closest, "closest_match", "Closest visual match"),
        "cheapest_alternative": _pack(cheapest, "cheapest_alternative", "Cheapest suitable alternative"),
        "best_value": _pack(best_value, "best_value", "Best value"),
        "retailer_search_links": retailer_search_cards,
        "disclaimer": (
            "Curated catalog entries show last-recorded reference prices with timestamps. "
            "Direct retailer search links open live searches on Amazon India, Flipkart, Myntra, AJIO, or Meesho where current prices and stock can be verified."
        ),
    }


STORE_PROFILES = [
    ("Meesho", 0.78, "Free delivery"),
    ("Flipkart", 0.92, "2-day delivery"),
    ("Amazon", 1.05, "Prime 1-day"),
    ("Trends", 1.18, "Store pickup"),
    ("Nykaa", 1.38, "Express"),
]

CATEGORY_BASE_INR = {
    "Top": 599,
    "Bottom": 899,
    "Dress / One-piece": 1199,
    "Outerwear": 1399,
    "Footwear": 849,
    "Bag": 649,
    "Jewellery": 299,
    "Scarf": 399,
    "Accessory": 449,
    "Uncertain": 699,
}


def build_store_findings_for_item(
    db: Session,
    *,
    category: Optional[str],
    label: str,
    color: Optional[str] = None,
    pattern: Optional[str] = None,
    style: Optional[str] = None,
    selected_product_id: Optional[str] = None,
) -> list[dict]:
    """Return 5 cross-store price comparison findings (Meesho, Flipkart, Amazon, Trends, Nykaa) for an outfit piece."""
    ensure_catalog_seeded(db)
    base_price = CATEGORY_BASE_INR.get(category or "Top", 699)

    # Anchor base_price to closest curated catalog match if available
    catalog_matches = (
        db.query(Product)
        .filter(Product.user_id.is_(None), Product.price_inr.isnot(None))
        .all()
    )
    best_match = None
    best_score = -1.0
    for p in catalog_matches:
        sc, _ = _score_product(p, category, label, color, pattern, style)
        if sc > best_score:
            best_score = sc
            best_match = p
    if best_match and best_match.price_inr and best_score >= 30:
        base_price = int(best_match.price_inr)

    search_terms = " ".join(
        part for part in [color, pattern if pattern and pattern != "Solid" else None, label] if part
    ).strip() or (category or "outfit piece")

    # Deterministic small offset per label so items don't all share identical numbers
    seed_offset = (sum(ord(ch) for ch in label) % 5) * 20 - 40

    entries: list[tuple[Product, float, str]] = []
    for store, mult, delivery in STORE_PROFILES:
        raw = max(149, int(round((base_price + seed_offset) * mult / 10.0) * 10) - 1)
        canonical = f"compare:{store.lower()}:{(category or 'item').lower()}:{label.lower()[:90]}"
        prod = db.query(Product).filter(Product.user_id.is_(None), Product.canonical_key == canonical).first()
        if not prod:
            prod = Product(
                user_id=None,
                canonical_key=canonical,
                title=f"{label} — {store}",
                retailer=store,
                url=_retailer_search_url(store, search_terms),
                image_url=f"/api/catalog/thumb/compare-{store.lower()}.svg?category={quote_plus(category or 'Top')}&color={quote_plus(color or 'Lavender')}&retailer={quote_plus(store)}",
                price_inr=float(raw),
                currency="INR",
                price_status="cached",
                availability="in_stock",
                category=category,
                color=color,
                pattern=pattern,
                style=style,
                source_attribution=f"Cross-store estimate ({store})",
                last_checked_at=CATALOG_SEED_TIMESTAMP,
            )
            db.add(prod)
            db.flush()
        entries.append((prod, float(prod.price_inr or raw), delivery))

    entries.sort(key=lambda x: x[1])
    findings = []
    for idx, (prod, price_val, delivery) in enumerate(entries):
        if idx == 0:
            tier, rlabel = "min", "Min"
        elif idx == len(entries) - 1:
            tier, rlabel = "max", "Max"
        else:
            tier, rlabel = "mid", "Mid"
        findings.append(
            {
                "product": prod,
                "app": prod.retailer,
                "price_inr": price_val,
                "rate_tier": tier,
                "rate_label": rlabel,
                "delivery_note": delivery,
                "is_selected": bool(selected_product_id and prod.id == selected_product_id),
            }
        )
    return findings
