# Dashboard Siswa – Layout Audit (Bagian Bawah)

**File:** `C:\Absensi360\public\dashboard-siswa.html`

## 1️⃣ Struktur HTML saat ini (dari kartu statistik hingga akhir)

```html
<!-- Statistik (grid) -->
<div class="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">…</div>

<!-- Filter Bulan -->
<div class="bg-white p-4 rounded-xl shadow-sm border border-slate-200 flex flex-col sm:flex-row gap-4 items-end">
    <div>
        <label class="block text-xs text-slate-500 mb-1">Bulan</label>
        <select id="filter-bulan" class="mupa-input …">…</select>
    </div>
</div>

<!-- Riwayat tabel -->
<div class="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
    <table class="w-full text-sm">…</table>
</div>
<div id="riwayat-mobile"></div>

<!-- Tombol Scan QR (flex wrapper) -->
<div class="flex justify-center">
    <button id="start-scan-btn" class="px-6 py-3 …"></button>
    <div class="bg-white rounded-xl shadow-sm border border-slate-200 p-6 w-full max-w-2xl">
        <h2 class="text-lg font-bold text-slate-800 mb-4">Presensi Parkir</h2>
        <div class="w-full min-w-0 flex flex-col sm:flex-row gap-4 items-stretch mb-6">
            <div class="text-center">…status…</div>
            <div class="flex-1">…GPS info…</div>
            <button id="btn-gps-refresh" class="px-4 py-2 …">…</button>
            <div id="parking-map" class="w-full flex-1 min-w-0 min-h-[250px] …">
                <p class="text-slate-400 text-sm">Peta lokasi akan muncul di sini</p>
            </div>
        </div>
        <div class="mt-4"><button id="btn-parking-absen" …></button></div>
    </div>
    <!-- Modal & scan‑result markup (hidden) -->
</div>
```

### Hierarki penting
* **Flex wrapper (`flex justify-center`)** → contains **Start Scan button** *and* the **Parking card**.
* The **Parking card** has `w-full max-w-2xl` but its *parent* flex line shrinks to the combined width of the button **plus** the card, limiting the space the card can use.
* Inside the card, a **flex row** (`sm:flex-row`) distributes **status**, **GPS info**, **refresh button**, and **#parking‑map**. Because the outer flex line is already constrained, the map receives only a few pixels.
* The **history table** sits *before* the flex line. It inherits the same limited width, causing truncation.
* No overarching **grid** ties the filter, table, and parking sections together – they are independent blocks.

## 2️⃣ Identifikasi parent / child / sibling relationships & layout utilities
| Element | Parent | Children (direct) | Layout utility | Effect |
|---------|--------|-------------------|----------------|--------|
| `.flex.justify-center` | `<body>` | `#start-scan-btn`, Parking card (`div.bg‑white…`) | `flex` (horizontal) | Forces button + card to share a single line; width of line equals sum of their widths. |
| Parking card (`div.bg‑white…p‑6 w‑full max‑w‑2xl`) | Flex line | `<h2>`, inner flex container, action button, modals | `w-full` (full width of line) + `max-w-2xl` (capped) | Card expands only as far as the line allows – limited by button width. |
| Inner flex container (`div.w‑full.min‑w‑0.flex.flex‑col.sm:flex‑row …`) | Parking card | status div, GPS div, refresh button, `#parking‑map` | `flex` switch column → row on `sm` | Distributes children horizontally on desktop; map gets remaining space (`flex‑1`). |
| `#parking‑map` | Inner flex | `<p>` placeholder | `w‑full flex‑1 min‑w‑0` | Wants full width of its flex column; on desktop receives only what remains after other columns. |
| History table wrapper (`div.bg‑white … overflow‑hidden`) | `<body>` (preceding block) | `<table>` | none (auto) | Width equals width of container, which is limited by preceding flex line, causing cut‑off. |
| Filter section (`div.bg‑white p‑4 … flex flex‑col sm:flex‑row`) | `<body>` | label + select | flex column → row on `sm` | Works fine; only one child, so no width competition. |

## 3️⃣ Hubungan dengan `dashboard‑siswa.js`
| ID / Element | JavaScript usage | Layout relevance |
|---------------|----------------|-----------------|
| `#start-scan-btn` | click → `openScanner()` | Must remain clickable; can be moved outside the flex line without breaking logic. |
| `#filter-bulan` | change → filter attendance | No layout‑specific code – safe to reposition. |
| `#parking-status‑dot`, `#parking-status‑text` | updated by `initParkingGps()` | Should stay inside a container that remains visible; any parent change is fine as long as the IDs persist. |
| `#gps‑lat`, `#gps‑lng`, `#gps‑acc`, `#gps‑dist` | populated by GPS functions | Same as above – only the containing element matters for visual layout. |
| `#btn‑gps‑refresh` | click → request location | Must stay in the same logical area; location unchanged by container changes. |
| `#parking‑map` | map rendering (`renderMap()`/Google Maps) writes into this div | Requires the div to have width/height; expanding its parent resolves the narrow‑map issue. |
| `#btn‑parking‑absen` | click → submit ticket | No layout dependency. |
| Modal & scan‑result elements (`#scanner-modal`, `#scan-result-card`) | show/hide → UI flow | Hidden by default; can stay where they are. |

## 4️⃣ Penyebab utama “area saling mendesak”
1. **Flex line (`flex justify-center`) forces the parking card to share horizontal space with the Start Scan button.** The card’s `w-full` is limited by the total line width, so the inner flex row cannot allocate enough width to the map → map collapses to ~2 px.
2. **History table sits before the constrained flex line.** Its wrapper inherits the same limited width, so the table gets truncated and may produce horizontal scrolling.
3. **No higher‑level grid** tying filter, table, and parking sections together, so each block competes for the same page width.
4. **Button inside the same flex line** contributes a fixed width, pulling the line’s overall width leftwards and reducing the space left for the card.

## 5️⃣ Rancangan layout baru (tanpa mengubah fungsi/ID)
### Struktur konseptual (HTML‑only)
```html
<!-- 1. Filter Bulan (full width) -->
<section class="filter-section bg-white p-4 rounded-xl shadow-sm border border-slate-200 flex flex-col sm:flex-row gap-4 items-end">
    <div>…</div>
</section>

<!-- 2. Riwayat Tabel (full width) -->
<section class="history-section bg-white rounded-xl shadow-sm border border-slate-200 overflow-x-auto">
    <table class="w-full text-sm">…</table>
</section>

<!-- 3. Start Scan button (independent, centered) -->
<div class="flex justify-center my-4">
    <button id="start-scan-btn" class="px-6 py-3 rounded-xl …"></button>
</div>

<!-- 4. Presensi Parkir (card) -->
<section class="parking-section bg-white rounded-xl shadow-sm border border-slate-200 p-6 w-full max-w-2xl mx-auto">
    <h2 class="text-lg font-bold text-slate-800 mb-4">Presensi Parkir</h2>

    <!-- Grid: Status | GPS‑Info | Map -->
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-4 items-stretch">
        <!-- Status -->
        <div class="text-center">
            <div id="parking-status-dot" class="w-3 h-3 rounded-full bg-slate-400 mx-auto mb-2"></div>
            <p id="parking-status-text" class="text-sm text-slate-600">Menunggu lokasi…</p>
        </div>
        <!-- GPS Info + refresh button (stacked) -->
        <div class="flex flex-col gap-2">
            <p class="text-xs text-slate-500">GPS: <span id="gps-lat">-</span>, <span id="gps-lng">-</span></p>
            <p class="text-xs text-slate-500">Akurasi: <span id="gps-acc">-</span></p>
            <p class="text-xs text-slate-500">Jarak: <span id="gps-dist">-</span></p>
            <button id="btn-gps-refresh" class="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-100">
                <span id="btn-gps-refresh-label">Perbarui Lokasi</span>
            </button>
        </div>
        <!-- Map (fills remaining column) -->
        <div id="parking-map" class="w-full min-h-[250px] rounded-lg border border-navy-500 bg-slate-100 flex items-center justify-center">
            <p class="text-slate-400 text-sm">Peta lokasi akan muncul di sini</p>
        </div>
    </div>

    <!-- Action button centred below grid -->
    <div class="mt-4 flex justify-center">
        <button id="btn-parking-absen" class="px-6 py-3 rounded-xl text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed"></button>
    </div>
</section>

<!-- Modal / scan‑result markup stays where it is (hidden) -->
```
### Penjelasan
* **Filter** and **History** are now independent *sections* that each take the full page width (`w-full`). No competing flex line.
* **Start Scan button** is moved out of the flex line that previously constrained the parking card; it now lives in its own centered wrapper.
* **Parking card** receives its own full‑width block (`w-full max-w-2xl mx-auto`). The inner **grid** (`grid-cols‑1 sm:grid‑cols‑3`) cleanly separates **status**, **GPS info**, and **map**. On desktop the three columns sit side‑by‑side, giving the map ample width. On mobile the grid collapses to a single column, preserving a vertical layout.
* All existing **IDs** (`#parking‑map`, `#gps‑lat`, …) stay exactly where the JavaScript expects them, so no script changes are required.
* No additional CSS files are introduced; only Tailwind utility classes are added/adjusted, staying within the existing Tailwind setup.

## 6️⃣ Responsifitas
* **Desktop (`sm:` breakpoint)** – Grid creates three equal columns; the map column expands because it contains `w-full` and no width caps, yielding a proportional layout.
* **Mobile** – `grid-cols-1` stacks the three blocks vertically, the map becomes full‑width, and the page scrolls naturally without horizontal overflow.
* The **filter** section remains a flex row on desktop (`sm:flex-row`) and a column on mobile, matching the existing behaviour.

## 7️⃣ Ringkasan tindakan selanjutnya
1. **Backup** current `dashboard-siswa.html` (already done).  
2. **Implement** the structural changes described above – add the three new `<section>` wrappers, replace the outer `flex justify-center` with a standalone centered button wrapper, and switch the inner parking layout from a flex row to a Tailwind **grid**.
3. **Run a quick manual test** (open the page locally) to verify:
   - The map now occupies a wide column and is not 2 px.
   - The history table is no longer cut off.
   - No new JavaScript errors appear.
   - Mobile view stacks vertically as expected.

*No code will be modified until you approve this audit and the proposed layout.*

---
*Generated by Antigravity on 2026‑11‑27.*