# CRMChatEngineBroadcast (SaaS Multi-Tenant)

**CRMChatEngineBroadcast** adalah platform CRM Omnichannel, Broadcast Engine, AI Multi-Agent (Sales, Marketing, Customer Service), dan **WhatsApp Gateway API** untuk integrasi aplikasi eksternal (ERP, POS, Akuntansi) dengan dukungan penuh fitur interaktif (**CTA URL, CTA Call, Copy Code, List, Carousel**).

Platform ini dirancang dengan dua prinsip utama:
1. **Internal-First, SaaS-Ready:** Bisnis internal berjalan sebagai **Tenant #1** sejak hari pertama, siap dikomersialkan menjadi platform SaaS Multi-Tenant tanpa rombak arsitektur.
2. **Ramah Pengguna Non-Teknis (*Low-Level User Friendly*):** Antarmuka bersih, bahasa sehari-hari yang mudah dipahami, *guided workflow*, dan bebas istilah teknis yang membingungkan bagi admin/staf operasional.

---

## 1. Fitur Utama

* **Hybrid WhatsApp Gateway (Evolution API v2):**
  * **WhatsApp Cloud API:** Untuk Marketing Broadcast skala besar, OTP, dan tombol CTA krusial (stabil di iOS/Android, risiko banned minimal).
  * **Baileys (Unofficial):** Untuk operasional CS, Sales follow-up, dan nomor rotasi (*Number Pooling*) dengan biaya nol per pesan, dilengkapi **Auto-Fallback CTA** (Short-Link / Poll / Balasan Angka).
* **Integrasi Aplikasi Eksternal (ERP / POS / Webhook Gateway):**
  * Setiap nomor memiliki **`Number Key` (`nk_...`)** dan **`Webhook Forward`** sendiri agar aplikasi POS/ERP bisa langsung mengirim **nota belanja (PDF/Gambar), tagihan/invoice, info pengiriman, atau berita otomatis** tanpa mengganggu alur CRM utama.
* **3 AI Bot Terintegrasi + Human Handover:**
  * **Bot Marketing:** Menangani balasan kampanye broadcast, *CTA click/reply tracking*, dan *auto-tagging / lead scoring*.
  * **Bot Sales:** Menjawab pertanyaan produk berbasis RAG (`pgvector`), mengirim CTA Checkout/Payment Link, dan memperbarui *Sales Pipeline*.
  * **Bot Customer Service:** Menangani FAQ/SOP, pembuatan tiket komplain, dan eskalasi otomatis (*Human Handover*) ke agen manusia.
* **Anti-Ban Broadcast Engine & Kontrol Operasional:**
  * Mendukung *Spintax*, personalisasi variabel kontak, **Atur Jeda per Nomor**, *Number Pooling*, status kampanye akurat (`Selesai`, `Selesai Sebagian`, `Gagal`) + tombol **Kirim Ulang yang Gagal**, serta **Auto-Alert** jika nomor tiba-tiba *Offline*.
* **Full Multi-Tenant Isolation:** Isolasi data tingkat database menggunakan PostgreSQL **Row-Level Security (RLS)**, isolasi antrean BullMQ per `channel_id`, dan isolasi vektor AI per `tenant_id`.

---

## 2. Tech Stack

| Layer | Teknologi |
| :--- | :--- |
| **WhatsApp Gateway** | Evolution API v2.4+ (Docker: Baileys + Official Cloud API) |
| **Backend Core & API** | NestJS (Node.js / TypeScript) + Prisma / Drizzle ORM |
| **Queue & Worker** | Redis + BullMQ (`inbound-realtime`, `outbound-transactional`, `outbound-broadcast`, `workflow-executions`) |
| **Database & AI Vector** | PostgreSQL 16 + `pgvector` (Row-Level Security) |
| **Media Storage** | MinIO (Self-hosted S3) / Cloudflare R2 (penyimpanan nota PDF, katalog, gambar) |
| **AI & Bot Orchestrator** | Gemini API (`gemini-2.5-flash`) + Function Calling / RAG |
| **Frontend Dashboard** | Next.js (App Router) + Tailwind CSS + shadcn/ui + Socket.io |

---

## 3. Struktur Direktori (Monorepo)

```text
crm-chat-engine-broadcast/
├── apps/
│   ├── api/                 # NestJS Core API, Webhook Receiver, External ERP/POS API, RLS Middleware
│   ├── worker/              # BullMQ Workers (Broadcast Engine, Transactional Sender, AI Bot Orchestrator)
│   └── web/                 # Next.js SaaS Dashboard (Ramah Non-Teknis) & Real-time Live Chat UI
├── packages/
│   ├── database/            # PostgreSQL Schema, Migrations, RLS Policies
│   ├── shared-types/        # DTO, Payload CTA, Webhook Types (Shared FE & BE)
│   └── ui/                  # Shared UI Components (shadcn/ui)
├── infra/
│   ├── docker-compose.yml   # Postgres (pgvector), Redis, MinIO, Evolution API
│   └── init-db.sql          # Auto-create evolution_db & crm_saas_db
├── GEMINI.md                # Aturan global, arsitektur, & skema UI/UX untuk AI Agent
├── SKILL.md                 # Panduan eksekusi teknis & SOP modul untuk AI Agent
└── README.md
```

---

## 4. Roadmap Pengembangan

1. **Fase 1 — Fondasi Infrastruktur & Multi-Tenant Core:** Setup Docker (Postgres, Redis, MinIO, Evolution API), migrasi DB + RLS, Autentikasi JWT Multi-Tenant, manajemen `wa_channels` (`Number Key`, `Atur Jeda`, `Sinkronkan Status`), dan **External Gateway API** untuk ERP/POS.
2. **Fase 2 — Webhook & Live Chat Omnichannel:** Penerima webhook Evolution API, `Webhook Forward` per nomor, penyimpanan pesan/media ke MinIO, serta Inbox Real-time (Socket.io).
3. **Fase 3 — Broadcast Engine & CTA Tracker:** BullMQ worker dengan Spintax, *throttling* per nomor, *Number Pooling*, status granular + *Retry Failed*, dan *short-link redirector* untuk analitik CTR tombol CTA.
4. **Fase 4 — AI Multi-Agent (Sales, Marketing, CS):** Intent Router, RAG `pgvector`, *Function Calling* (cek stok, buat payment link), dan mekanisme *Human Handover*.
5. **Fase 5 — SaaS Commercialization:** Billing/Subscription, *QuotaGuard* enforcement, dan halaman onboarding mandiri untuk klien baru.

---

## 5. Dokumentasi & Buku Panduan Pengguna (Manual Book)

* **Buku Panduan Lengkap:** Lihat [docs/USER_MANUAL.md](docs/USER_MANUAL.md) untuk panduan operasional lengkap (Dashboard, Hybrid WA, Omnichannel Web Chat & Telegram, Live Chat & Ticketing, Broadcast, Click-to-WhatsApp Ads, WhatsApp Flows, Automasi Workflow & Follow-Up Otomatis, Laporan SLA & Agent Scorecard, Commerce & Loyalty, Bot Studio, Integrasi ERP/POS, dan Pengaturan).
* **Manual Teknis Automasi Workflow & Follow-Up:** Lihat [docs/WORKFLOWS_FOLLOWUP_MANUAL.md](docs/WORKFLOWS_FOLLOWUP_MANUAL.md) untuk arsitektur penjadwalan persisten Docker-ready, anti-ban terpusat, Smart Exit, Quiet Hours, validasi graf/anti-loop, dan referensi API.
* **Manual Teknis Laporan & SLA:** Lihat [docs/REPORTS_SLA_MANUAL.md](docs/REPORTS_SLA_MANUAL.md) untuk detail perhitungan SLA jam kerja, Agent Scorecard, export anti-OOM, dan RBAC.
* **Bantuan Dalam Aplikasi (`F1`):** Di dashboard web, tekan tombol **`F1`** kapan saja (atau klik **Bantuan F1** di topbar / menu **Buku Panduan** `/help`) untuk membuka panduan kontekstual sesuai halaman aktif.