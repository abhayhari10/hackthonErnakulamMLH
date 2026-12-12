# FitVault

**Serving looks & no gatekeeping — drop your fit pics or compare prices.**

FitVault is an India-first personal wardrobe curator and smart shopping workspace (INR pricing). Upload outfit screenshots or photographs, inspect cropped clothing and accessory pieces detected via AI Vision, organize fits into custom Vibe Folders, compare piece-by-piece prices across Indian marketplaces (Meesho, Flipkart, Amazon, Trends, Nykaa, Myntra, AJIO), and manage your wishlist and budget.

---

## Key Features

- **Workspace & Vibe Folders**
  - Horizontal **Recents** rail and custom user-created **Vibe Folders**, with drag-and-drop for both outfit cards and multi-file image uploads.
  - **Collection Grid & Filter** view with inline folder rename/delete, INR budget cap filters, and sorting.
- **Nila — Conversational Command Sidebar**
  - Attach a fit photo and issue natural-language commands to create/rename/delete vibe folders, auto-file outfits, filter by budget, or lock lowest-priced bundles.
- **AI Outfit Breakdown & Real-Photo Cropping**
  - Accepts JPG, PNG, and WEBP images (with EXIF orientation correction).
  - Uses coordinate-ruler-guided **OpenAI Vision (`gpt-4.1`)** (with optional **Gemini `gemini-2.5-flash`** provider support) and strict JSON Schema outputs to detect tops, bottoms, dresses/one-pieces, outerwear, footwear, bags, jewellery, scarves, and accessories, cropping each item directly from the uploaded photo.
  - Interactive manual crop tool (`ImageCropModal`), inline label/attribute editing, uncertainty flags, piece reordering/duplication, and combining pieces across looks.
- **Outfit Detail & Price Breakdown**
  - Interactive **Nearest ₹100 / Nearest ₹500 / Exact** total rounding, savings indicator vs. max store prices, and one-click **Lock lowest bundle**.
  - Color-coded Green (`Min`), Amber (`Mid`), and Red (`Max`) store comparison pills per piece, plus item-level discovery and manual URL additions.
- **Wishlist, Purchase Tracking & Budget**
  - Four user-controlled states (`Want to buy`, `Already own`, `Purchased`, `Looking for alternative`), single shared purchase record across reused products, and per-outfit budget surplus/deficit tracking.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS v4, Material Symbols Outlined, Lucide Icons
- **Backend:** Python 3.14, FastAPI, Uvicorn, SQLAlchemy, Pydantic v2, Pillow, httpx, PyJWT, bcrypt
- **AI Vision:** OpenAI Vision (`gpt-4.1`) with strict `json_schema` structured outputs + coordinate-ruler grounding (and Gemini `gemini-2.5-flash` support)

---

## Local Setup

### 1. Environment Variables

Copy `.env.example` to `.env` and configure your API key and JWT secret:

```zsh
cp .env.example .env
```

> Never commit `.env` to Git. `.gitignore` excludes `.env`, local SQLite databases, and uploaded images.

### 2. Backend

```zsh
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Run backend tests:

```zsh
cd backend
.venv/bin/pytest -v
```

### 3. Frontend

```zsh
cd frontend
npm install
npm run dev
```

Or start both servers together with `./start.sh`, then open `http://localhost:5173`.
