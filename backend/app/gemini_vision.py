import base64
import io
import json
import logging
from pathlib import Path
from typing import Optional
import httpx
from PIL import Image, ImageDraw, ImageOps
from pydantic import BaseModel, Field

from .config import settings
from .schemas import BoundingBox

logger = logging.getLogger(__name__)

VALID_CATEGORIES = [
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
]

OUTFIT_CATEGORIES = ["College", "Casual", "Party", "Vacation", "Formal"]


class _GeminiBBox(BaseModel):
    ymin: int = Field(ge=0, le=1000)
    xmin: int = Field(ge=0, le=1000)
    ymax: int = Field(ge=0, le=1000)
    xmax: int = Field(ge=0, le=1000)


class _GeminiDetectedItem(BaseModel):
    category: str
    label: str
    color: Optional[str] = None
    pattern: Optional[str] = None
    style: Optional[str] = None
    uncertain: bool = False
    uncertainty_reason: Optional[str] = None
    bbox: Optional[_GeminiBBox] = None


class _GeminiBreakdownPayload(BaseModel):
    outfit_summary: str = ""
    suggested_name: str = "Inspired Look"
    suggested_category: Optional[str] = "Casual"
    items: list[_GeminiDetectedItem] = Field(default_factory=list)


GEMINI_RESPONSE_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "outfit_summary": {"type": "STRING"},
        "suggested_name": {"type": "STRING"},
        "suggested_category": {
            "type": "STRING",
            "enum": OUTFIT_CATEGORIES,
            "nullable": True,
        },
        "items": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "category": {"type": "STRING", "enum": VALID_CATEGORIES},
                    "label": {"type": "STRING"},
                    "color": {"type": "STRING", "nullable": True},
                    "pattern": {"type": "STRING", "nullable": True},
                    "style": {"type": "STRING", "nullable": True},
                    "uncertain": {"type": "BOOLEAN"},
                    "uncertainty_reason": {"type": "STRING", "nullable": True},
                    "bbox": {
                        "type": "OBJECT",
                        "nullable": True,
                        "properties": {
                            "ymin": {"type": "INTEGER"},
                            "xmin": {"type": "INTEGER"},
                            "ymax": {"type": "INTEGER"},
                            "xmax": {"type": "INTEGER"},
                        },
                        "required": ["ymin", "xmin", "ymax", "xmax"],
                    },
                },
                "required": ["category", "label", "uncertain"],
            },
        },
    },
    "required": ["outfit_summary", "suggested_name", "items"],
}

OPENAI_JSON_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "outfit_summary": {"type": "string"},
        "suggested_name": {"type": "string"},
        "suggested_category": {
            "type": ["string", "null"],
            "enum": [*OUTFIT_CATEGORIES, None],
        },
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "properties": {
                    "category": {"type": "string", "enum": VALID_CATEGORIES},
                    "label": {"type": "string"},
                    "color": {"type": ["string", "null"]},
                    "pattern": {"type": ["string", "null"]},
                    "style": {"type": ["string", "null"]},
                    "uncertain": {"type": "boolean"},
                    "uncertainty_reason": {"type": ["string", "null"]},
                    "bbox": {
                        "type": ["object", "null"],
                        "additionalProperties": False,
                        "properties": {
                            "ymin": {"type": "integer"},
                            "xmin": {"type": "integer"},
                            "ymax": {"type": "integer"},
                            "xmax": {"type": "integer"},
                        },
                        "required": ["ymin", "xmin", "ymax", "xmax"],
                    },
                },
                "required": [
                    "category",
                    "label",
                    "color",
                    "pattern",
                    "style",
                    "uncertain",
                    "uncertainty_reason",
                    "bbox",
                ],
            },
        },
    },
    "required": ["outfit_summary", "suggested_name", "suggested_category", "items"],
}

SYSTEM_PROMPT = """You are FitVault's fashion item breakdown analyzer.
Inspect the uploaded outfit photograph or screenshot and identify each visible clothing and accessory item.

The image has a 0-1000 coordinate ruler along the top margin (yellow x coordinates) and left margin (cyan y coordinates), with matching yellow vertical and cyan horizontal lines every 100 units across the photo.

Rules:
- Detect visible items across: Top, Bottom, Dress / One-piece, Outerwear, Footwear, Bag, Jewellery, Scarf, Accessory.
- Only report items that are actually visible in the image. Never invent hidden items.
- Do NOT force uncertain or ambiguous detections into a guess. If an item is partially occluded, blurry, cut off, or hard to distinguish (for example, unclear whether a garment is a dress or top+skirt), set category to "Uncertain" or set uncertain=true and explain briefly in uncertainty_reason so the user can review and edit.
- Provide concise descriptive labels (e.g., "Red and navy plaid flannel shirt", "Brown corduroy trousers", "Aviator sunglasses").
- Include color, pattern (e.g. Solid, Plaid, Striped, Floral, Checked, Printed, Embroidered, Ribbed), and style (e.g. Casual, Ethnic, Streetwear, Formal, Minimalist, Festive).
- Read the exact 0-1000 photo coordinates directly from the yellow (x) and cyan (y) ruler lines to provide a tight, full-item bounding box bbox {ymin, xmin, ymax, xmax} covering the ENTIRE visible piece.
- Suggest a short outfit name (2-5 words) and an optional category from College, Casual, Party, Vacation, Formal."""


def normalize_and_save_image(raw_bytes: bytes, dest_path: Path, max_edge: int = 1800) -> tuple[int, int]:
    """Apply EXIF orientation, resize oversized photos cleanly, and save."""
    img = Image.open(io.BytesIO(raw_bytes))
    img = ImageOps.exif_transpose(img)
    if img.mode not in ("RGB", "RGBA"):
        img = img.convert("RGB")
    if max(img.size) > max_edge:
        img.thumbnail((max_edge, max_edge), Image.Resampling.LANCZOS)
    if dest_path.suffix.lower() in (".jpg", ".jpeg") and img.mode == "RGBA":
        img = img.convert("RGB")
    save_kwargs = {"quality": 90} if dest_path.suffix.lower() in (".jpg", ".jpeg", ".webp") else {}
    img.save(dest_path, **save_kwargs)
    return img.size


def create_crop_image(
    source_path: Path,
    crop_dest_path: Path,
    bbox: BoundingBox,
) -> Optional[str]:
    """Crop a 0..1000 bounding box from source_path with padding and save as JPEG."""
    try:
        img = Image.open(source_path)
        img = ImageOps.exif_transpose(img).convert("RGB")
        w, h = img.size
        if w <= 0 or h <= 0:
            return None
        pad_x = max(50, int((bbox.xmax - bbox.xmin) * 0.06))
        pad_y = max(40, int((bbox.ymax - bbox.ymin) * 0.06))
        left = max(0, int((max(0, bbox.xmin - pad_x) / 1000.0) * w))
        top = max(0, int((max(0, bbox.ymin - pad_y) / 1000.0) * h))
        right = min(w, int((min(1000, bbox.xmax + pad_x) / 1000.0) * w))
        bottom = min(h, int((min(1000, bbox.ymax + pad_y) / 1000.0) * h))
        if right - left < 8 or bottom - top < 8:
            return None
        cropped = img.crop((left, top, right, bottom))
        cropped.thumbnail((512, 512), Image.Resampling.LANCZOS)
        crop_dest_path.parent.mkdir(parents=True, exist_ok=True)
        cropped.save(crop_dest_path, format="JPEG", quality=90)
        return crop_dest_path.name
    except Exception as exc:
        logger.warning("Failed to create crop thumbnail: %s", exc)
        return None


def _prepare_jpeg_b64(image_path: Path, max_edge: int = 1600) -> str:
    img = Image.open(image_path)
    img = ImageOps.exif_transpose(img).convert("RGB")
    img.thumbnail((max_edge, max_edge), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=88)
    return base64.b64encode(buf.getvalue()).decode("ascii")


def _prepare_ruler_grid_jpeg_b64(image_path: Path) -> str:
    """Create a temporary copy with an external 0-1000 coordinate ruler for accurate grounding."""
    img = Image.open(image_path)
    img = ImageOps.exif_transpose(img).convert("RGB")
    w, h = img.size
    scale = max(1.0, 960.0 / max(w, h))
    if max(w, h) * scale > 1500:
        scale = 1500.0 / max(w, h)
    gw, gh = max(1, int(w * scale)), max(1, int(h * scale))
    pad = 44
    canvas = Image.new("RGB", (gw + pad, gh + pad), (24, 18, 36))
    canvas.paste(img.resize((gw, gh), Image.Resampling.LANCZOS), (pad, pad))
    draw = ImageDraw.Draw(canvas)

    for t in range(0, 1001, 100):
        x = pad + int(t / 1000.0 * gw)
        y = pad + int(t / 1000.0 * gh)
        if 0 < t < 1000:
            draw.line([(x, pad), (x, pad + gh)], fill=(255, 255, 0), width=1)
            draw.line([(pad, y), (pad + gw, y)], fill=(0, 255, 255), width=1)
        draw.line([(x, pad - 8), (x, pad)], fill=(255, 255, 0), width=2)
        draw.text((max(2, x - 14), 10), str(t), fill=(255, 255, 0), font_size=13)
        draw.line([(pad - 8, y), (pad, y)], fill=(0, 255, 255), width=2)
        draw.text((4, max(2, y - 7)), str(t), fill=(0, 255, 255), font_size=13)

    buf = io.BytesIO()
    canvas.save(buf, format="JPEG", quality=92)
    return base64.b64encode(buf.getvalue()).decode("ascii")


def _clean_validated_payload(validated: _GeminiBreakdownPayload) -> _GeminiBreakdownPayload:
    clean_items: list[_GeminiDetectedItem] = []
    for item in validated.items:
        cat = item.category if item.category in VALID_CATEGORIES else "Uncertain"
        uncertain = item.uncertain or (cat == "Uncertain")
        bbox = item.bbox
        if bbox and (bbox.xmin >= bbox.xmax or bbox.ymin >= bbox.ymax):
            bbox = None
        if bbox:
            bbox = _GeminiBBox(
                ymin=max(0, min(1000, bbox.ymin)),
                xmin=max(0, min(1000, bbox.xmin)),
                ymax=max(0, min(1000, bbox.ymax)),
                xmax=max(0, min(1000, bbox.xmax)),
            )
            if bbox.xmin >= bbox.xmax or bbox.ymin >= bbox.ymax:
                bbox = None
        clean_items.append(
            _GeminiDetectedItem(
                category=cat,
                label=item.label.strip()[:180] or "Detected item",
                color=item.color.strip()[:64] if item.color else None,
                pattern=item.pattern.strip()[:64] if item.pattern else None,
                style=item.style.strip()[:64] if item.style else None,
                uncertain=uncertain,
                uncertainty_reason=item.uncertainty_reason,
                bbox=bbox,
            )
        )
    validated.items = clean_items
    return validated


async def _analyze_with_openai(image_path: Path, api_key: str) -> tuple[_GeminiBreakdownPayload, Optional[str]]:
    b64_img = _prepare_ruler_grid_jpeg_b64(image_path)
    body = {
        "model": settings.openai_model,
        "temperature": 0.0,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {
                "role": "user",
                "content": [
                    {
                        "type": "text",
                        "text": "Identify all visible clothing and accessory items in this outfit photo and read their exact 0-1000 bounding box coordinates from the yellow (x) and cyan (y) ruler.",
                    },
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:image/jpeg;base64,{b64_img}", "detail": "high"},
                    },
                ],
            },
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": {
                "name": "outfit_breakdown",
                "strict": True,
                "schema": OPENAI_JSON_SCHEMA,
            },
        },
    }

    async with httpx.AsyncClient(timeout=45.0) as client:
        resp = await client.post(
            "https://api.openai.com/v1/chat/completions",
            headers={"Authorization": f"Bearer {api_key}"},
            json=body,
        )

    if resp.status_code != 200:
        logger.warning("OpenAI Vision API returned %s: %s", resp.status_code, resp.text[:400])
        detail_msg = ""
        try:
            detail_msg = ((resp.json().get("error") or {}).get("message") or "")[:180]
        except Exception:
            detail_msg = ""
        short_reason = f" ({detail_msg})" if detail_msg else ""
        return (
            _GeminiBreakdownPayload(
                outfit_summary="AI breakdown unavailable right now; add or crop items manually.",
                suggested_name="My New Look",
                suggested_category="Casual",
                items=[],
            ),
            f"AI detection returned status {resp.status_code}{short_reason}. You can still save the outfit and add or crop items manually.",
        )

    data = resp.json()
    choices = data.get("choices") or []
    if not choices:
        return (
            _GeminiBreakdownPayload(
                outfit_summary="No detections returned; add items manually.",
                suggested_name="My New Look",
                suggested_category="Casual",
                items=[],
            ),
            "AI could not inspect this image. You can add or crop items manually.",
        )

    raw_text = (choices[0].get("message") or {}).get("content") or "{}"
    validated = _GeminiBreakdownPayload.model_validate(json.loads(raw_text))
    return _clean_validated_payload(validated), None


async def _analyze_with_gemini(image_path: Path, api_key: str) -> tuple[_GeminiBreakdownPayload, Optional[str]]:
    b64_img = _prepare_jpeg_b64(image_path)
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{settings.gemini_model}:generateContent"
    )
    body = {
        "systemInstruction": {"parts": [{"text": SYSTEM_PROMPT}]},
        "contents": [
            {
                "parts": [
                    {
                        "text": "Identify all visible clothing and accessory items in this outfit photo."
                    },
                    {
                        "inlineData": {
                            "mimeType": "image/jpeg",
                            "data": b64_img,
                        }
                    },
                ]
            }
        ],
        "generationConfig": {
            "temperature": 0.2,
            "responseMimeType": "application/json",
            "responseSchema": GEMINI_RESPONSE_SCHEMA,
        },
    }

    async with httpx.AsyncClient(timeout=45.0) as client:
        resp = await client.post(
            url,
            params={"key": api_key},
            json=body,
        )
    if resp.status_code != 200:
        logger.warning("Gemini API returned %s: %s", resp.status_code, resp.text[:400])
        detail_msg = ""
        try:
            err_json = resp.json()
            detail_msg = (err_json.get("error") or {}).get("message", "")
        except Exception:
            detail_msg = ""
        short_reason = f" ({detail_msg[:180]})" if detail_msg else ""
        return (
            _GeminiBreakdownPayload(
                outfit_summary="AI breakdown unavailable right now; add or crop items manually.",
                suggested_name="My New Look",
                suggested_category="Casual",
                items=[],
            ),
            f"AI detection returned status {resp.status_code}{short_reason}. You can still save the outfit and add or crop items manually.",
        )

    data = resp.json()
    candidates = data.get("candidates") or []
    if not candidates:
        return (
            _GeminiBreakdownPayload(
                outfit_summary="No detections returned; add items manually.",
                suggested_name="My New Look",
                suggested_category="Casual",
                items=[],
            ),
            "AI could not inspect this image. You can add or crop items manually.",
        )

    parts = candidates[0].get("content", {}).get("parts", [])
    raw_text = "".join(p.get("text", "") for p in parts).strip()
    validated = _GeminiBreakdownPayload.model_validate(json.loads(raw_text))
    return _clean_validated_payload(validated), None


async def analyze_outfit_image(image_path: Path) -> tuple[_GeminiBreakdownPayload, Optional[str]]:
    """Run vision breakdown using OpenAI or Gemini with strict JSON schema and graceful fallback."""
    provider = (settings.vision_provider or "auto").lower()
    openai_key = settings.openai_api_key.strip()
    gemini_key = settings.gemini_api_key.strip()

    # Auto-detect if user pasted an sk- key into gemini_api_key
    if not openai_key and gemini_key.startswith("sk-"):
        openai_key = gemini_key
        gemini_key = ""

    use_openai = (provider == "openai" and bool(openai_key)) or (
        provider == "auto" and bool(openai_key)
    )
    use_gemini = (provider == "gemini" and bool(gemini_key)) or (
        provider == "auto" and not use_openai and bool(gemini_key)
    )

    if not use_openai and not use_gemini:
        return (
            _GeminiBreakdownPayload(
                outfit_summary="AI API key not configured; add items manually.",
                suggested_name="My Look",
                suggested_category="Casual",
                items=[],
            ),
            "No AI vision API key is configured. You can add and crop items manually.",
        )

    try:
        if use_openai:
            return await _analyze_with_openai(image_path, openai_key)
        return await _analyze_with_gemini(image_path, gemini_key)
    except Exception as exc:
        logger.exception("Vision analysis failed: %s", exc)
        return (
            _GeminiBreakdownPayload(
                outfit_summary="AI breakdown could not complete; manual mode ready.",
                suggested_name="My New Look",
                suggested_category="Casual",
                items=[],
            ),
            "AI detection encountered an error. You can still save the outfit and add or crop items manually.",
        )
