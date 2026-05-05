# PRD — CrawlWebApp (Revised v2)

## 1. Tổng quan sản phẩm

**Tên:** CrawlWebApp  
**Định vị:** Tool tạo dữ liệu nhanh cho developer — luôn trả về usable data (real hoặc mock)

CrawlWebApp cho phép user dán URL → hệ thống cố gắng **extract structured data** từ website. Nếu không khả thi hoặc chất lượng thấp → fallback sang **mock data có cấu trúc**.

👉 Điểm cốt lõi: **"Always return usable structured data"** (không bao giờ trả về text rời rạc vô dụng).

---

## 2. Assumptions (Cập nhật)

1. 60–70% website hiện đại là SPA → crawl HTML sẽ thất bại hoặc rất nghèo dữ liệu.
2. User KHÔNG cần text thô → họ cần **array of objects có schema rõ ràng**.
3. JSON-LD (schema.org) là nguồn structured data cực kỳ quan trọng.
4. Mock data cần có cấu trúc giống production (không chỉ random text).
5. Serverless timeout là constraint lớn (≤10s nếu deploy Vercel).

---

## 3. Mục tiêu sản phẩm

### Core Goal

```txt
URL → Structured Data Array (REAL hoặc MOCK)
```

Không còn mục tiêu trả về:
- headings
- paragraphs

👉 Thay bằng:

```json
[
  { "name": "...", "price": 123, "image": "..." }
]
```

---

## 4. User Persona (Giữ nguyên nhưng refine)

### Developer (Primary)

Cần:
- JSON array
- Schema consistent
- Seed DB / test UI

Không cần:
- raw HTML data
- paragraphs rời rạc

---

## 5. User Flow (Cập nhật logic thực tế hơn)

```txt
Paste URL
  ↓
Quick fetch (max 4–5s)
  ↓
Try structured extraction
  ↓
┌──────────────────────────────┬──────────────────────────────┐
│ Structured data tốt           │ Không có / quá ít             │
│ → Extract Mode                │ → Mock Mode                  │
└──────────────────────────────┴──────────────────────────────┘
  ↓
Return JSON Array
```

---

## 6. Core Features (Re-designed)

## 6.1 Smart Extract Engine (IMPORTANT CHANGE)

### ❌ Bỏ hướng cũ

Không trả về:
- headings
- paragraphs

### ✅ Hướng mới

Luôn cố gắng trả về:

```json
{
  "type": "ecommerce",
  "items": [
    { "name": "...", "price": 123 }
  ]
}
```

---

### 6.1.1 Extraction Priority Pipeline

```txt
1. JSON-LD (schema.org) ← HIGH PRIORITY
2. Repeated DOM patterns (card/list)
3. Basic fallback parsing
```

---

### 6.1.2 JSON-LD Extraction

Tìm:

```html
<script type="application/ld+json">
```

Ví dụ output:

```json
{
  "@type": "Product",
  "name": "Laptop",
  "offers": { "price": "1000" }
}
```

👉 Convert thành:

```json
[{ "name": "Laptop", "price": 1000 }]
```

---

### 6.1.3 Repeated Pattern Detection (NEW)

Phát hiện:

```html
<div class="product-card">...</div>
<div class="product-card">...</div>
<div class="product-card">...</div>
```

→ Extract thành array

---

### 6.1.4 Output chuẩn

```json
{
  "mode": "extract",
  "type": "ecommerce",
  "items": []
}
```

---

## 6.2 Data Quality Score (FIXED)

### ❌ V1 (bị lỗi)
- Đếm số tag

### ✅ V2

Dựa trên:

```txt
+ Có JSON-LD: +50
+ Có repeated pattern: +30
+ Avg item consistency: +20
+ Text-to-HTML ratio
+ Noise penalty (footer/legal content)
```

---

## 6.3 Mock Data Generator (Tối ưu chi phí)

### Strategy mới

```txt
LLM → generate SCHEMA
Faker → generate DATA
```

---

### 6.3.1 Schema Inference (LLM only once)

Input:

```json
{
  "title": "Laptop Store",
  "snippet": "gaming laptop, price..."
}
```

Output:

```json
{
  "type": "ecommerce",
  "schema": {
    "name": "string",
    "price": "number",
    "category": "string"
  }
}
```

---

### 6.3.2 Data Generation (Offline)

Dùng faker:

```ts
faker.commerce.productName()
faker.number.int()
```

---

## 6.4 Decision Engine (Updated)

```ts
if (jsonLdFound) → extract
else if (repeatedPatternFound) → extract
else → mock
```

---

## 6.5 Timeout Strategy (CRITICAL)

```txt
fetch timeout: 4–5s
max processing: 8s
```

Nếu vượt:

→ fallback mock ngay

---

## 7. Database schema (Simplified for MVP)

👉 MVP KHÔNG cần full schema phức tạp

```sql
CREATE TABLE jobs (
  id UUID PRIMARY KEY,
  url TEXT,
  mode_used TEXT,
  result JSONB,
  created_at TIMESTAMP
);
```

---

## 8. API Design (Simplified)

## POST /api/process

```json
{
  "url": "https://example.com",
  "mode": "auto",
  "recordCount": 20
}
```

Response:

```json
{
  "mode": "mock",
  "type": "ecommerce",
  "items": []
}
```

---

## 9. UI Layout (Refined)

### Main

```txt
[ URL input ]
[ Auto | Extract | Mock ]
[ Generate ]
```

---

### Result

```txt
Mode: Extract / Mock
Type: ecommerce

[ Table preview ]

[ Copy JSON ]
[ Download ]
```

---

## 10. Tech Stack (Adjusted)

### Crawl

- axios/fetch
- cheerio

### Mock

- faker.js
- optional LLM (schema only)

### Backend

- Next.js API (MVP)

---

## 11. MVP Scope (UPDATED)

### MUST HAVE

- URL input
- Auto fallback
- JSON-LD extraction
- Basic repeated pattern detection
- Mock generator (faker)
- JSON output (array)

---

### REMOVE khỏi MVP

- paragraph extraction
- complex DB
- Playwright
- multi-page crawl

---

## 12. Roadmap (Updated)

### Phase 1
- JSON-LD extraction
- simple pattern detection
- mock generator

### Phase 2
- better pattern detection
- user custom schema

### Phase 3
- Playwright
- multi-page crawl

---

## 13. Rủi ro (Updated)

### 13.1 SPA websites

→ Expect fallback mock ~70%

---

### 13.2 Bad extraction

→ Giảm bằng JSON-LD ưu tiên

---

### 13.3 Timeout

→ Giải bằng fast fallback

---

## 14. Key Insight (Quan trọng nhất)

❌ Sai lầm phổ biến:
> "Build crawler"

✅ Hướng đúng:
> "Build data generator with crawl as bonus"

---

## 15. MVP Strategy

👉 Build như sau:

```txt
Week 1:
- CLI test extract + mock

Week 2:
- API + logic

Week 3:
- UI

Week 4:
- polish + deploy
```

---

## 16. Final Positioning

CrawlWebApp không phải là crawler.

👉 Nó là:

```txt
"Tool biến bất kỳ website nào thành dataset usable"
```

