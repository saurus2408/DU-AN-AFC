# KIẾN TRÚC HỆ THỐNG — AFC OFFLINE TICKETING SYSTEM

## 1. Tổng quan Kiến trúc & Công nghệ (Chi phí 0đ/tháng)

Hệ thống được thiết kế theo kiến trúc Serverless JAMstack tối ưu chi phí vận hành 0đ/tháng trên các gói miễn phí (Free Tier) nhưng đảm bảo tính toàn vẹn dữ liệu ở cấp độ giao dịch nguyên tử (ACID) và bảo mật phân quyền tại máy chủ (RLS + Edge Functions).

```
┌─────────────────────────────────────────────────────────────────────────┐
│                     CLOUDFLARE PAGES (Free Tier)                        │
│   React 18 + TypeScript + Vite + Tailwind CSS + qrcode + html5-qrcode  │
│   • Giao diện Khách hàng (Mobile-first, không cần đăng nhập)            │
│   • Giao diện Nhân viên Check-in (/staff/checkin)                       │
│   • Admin Dashboard (/admin/*)                                          │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ HTTPS / REST / RPC / Auth / Storage
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                       SUPABASE (Free Tier)                              │
│                                                                         │
│  ┌──────────────────┐  ┌────────────────────┐  ┌─────────────────────┐  │
│  │  Supabase Auth   │  │ PostgreSQL (500MB) │  │  Storage (1GB)      │  │
│  │  • Admin         │  │ • Tables + Indexes │  │  • payment-proofs   │  │
│  │  • Staff         │  │ • Row Level Sec.   │  │    (Private bucket) │  │
│  └──────────────────┘  │ • Atomic RPCs      │  │  • public-assets    │  │
│                        │   (FOR UPDATE)     │  │    (Logo/Banner/QR) │  │
│                        └─────────┬──────────┘  └─────────────────────┘  │
│                                  │                                      │
│  ┌───────────────────────────────▼───────────────────────────────────┐  │
│  │                  Supabase Edge Functions (Deno)                   │  │
│  │  • register-order: Nén/upload proof + gọi RPC tạo đơn nguyên tử   │
│  │  • sync-google-sheets: Xử lý hàng đợi đồng bộ Google Sheets API   │
│  │  • manage-staff: Tạo/cập nhật/đổi mật khẩu tài khoản Staff        │
│  │  • cleanup-proofs: Tự động xóa ảnh hết hạn & cập nhật Google Sheet│  │
│  │  • backup-restore: Xuất/nhập sao lưu JSON                         │  │
│  └───────────────────────────────┬───────────────────────────────────┘  │
└──────────────────────────────────┼──────────────────────────────────────┘
                                   │ Service Account JWT (RS256)
                                   ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                    GOOGLE SHEETS API (Miễn phí)                         │
│  5 Sheets: ĐƠN ĐĂNG KÝ | DANH SÁCH KHÁCH HÀNG | LỊCH SỬ SỰ KIỆN |       │
│            LỊCH SỬ CHECK-IN | THỐNG KÊ DOANH THU                        │
└─────────────────────────────────────────────────────────────────────────┘
```

### Tối ưu giới hạn Free Tier:
- **Database (500 MB)**: Không lưu Base64 ảnh trong DB. Không lưu ảnh QR vé (chỉ lưu `qr_code_hash` & `lookup_token`, render QR trực tiếp trên client). Dùng kiểu dữ liệu gọn (`integer`, `smallint`, `timestamptz`, `uuid`).
- **Storage (1 GB)**: Nén ảnh minh chứng chuyển khoản ngay trên trình duyệt khách hàng (Canvas resize max 1200px, WebP/JPEG quality 0.72 -> ~80–180 KB/ảnh). Bucket `payment-proofs` là **Private**, chỉ QTV xem qua Signed URL ngắn hạn. Tự động xóa ảnh sau `auto_delete_proof_days` (mặc định 7 ngày sau khi sự kiện kết thúc), trừ ảnh được đánh dấu giữ lại (`keep_proof = true`).
- **Giám sát dung lượng**: RPC `get_storage_and_db_usage()` đo dung lượng DB (`pg_database_size`) và Storage (`storage.objects`), cảnh báo ở ngưỡng **70%**, **85%**, **95%**.

---

## 2. Thiết kế Cơ sở Dữ liệu (PostgreSQL + RLS)

### 2.1. Các bảng chính

1. **`system_settings`** (1 dòng cấu hình toàn cục):
   - `id` (int PK = 1), `site_name`, `logo_url`, `primary_color`, `secondary_color`, `contact_info` (jsonb), `bank_name`, `bank_account_name`, `bank_account_number`, `bank_qr_url`, `auto_delete_proof_days` (default 7), `data_retention_days` (default 1095), `google_sheet_id`, `google_sheets_enabled` (boolean), `updated_at`.
   - *Lưu ý*: `google_service_account_json` được lưu bảo mật trong bảng riêng `system_secrets` (chỉ Service Role / Edge Function đọc, không expose ra client).

2. **`profiles`** (mở rộng từ `auth.users`):
   - `id` (uuid PK -> auth.users), `username` (text unique), `email` (text), `full_name` (text), `role` (`'admin' | 'staff'`), `is_active` (boolean), `created_at`, `updated_at`.

3. **`staff_assignments`** (phân quyền Staff theo sự kiện & địa điểm):
   - `id` (uuid PK), `staff_id` (uuid FK -> profiles), `event_id` (uuid FK -> events), `location_id` (uuid FK -> event_locations nullable — null = tất cả địa điểm của sự kiện đó), `created_at`.

4. **`events`** (Sự kiện / Trận đấu):
   - `id` (uuid PK), `name` (text), `match_name` (text), `banner_url` (text), `event_date` (date), `event_time` (time), `announcement_title` (text), `announcement_content` (text), `contact_info` (text), `rules` (text), `reg_open_at` (timestamptz), `reg_close_at` (timestamptz), `status` (`'upcoming' | 'open' | 'sold_out' | 'closed' | 'ended' | 'archived'`), `ended_at` (timestamptz), `created_at`, `updated_at`.

5. **`event_locations`** (Địa điểm tổ chức theo từng sự kiện):
   - `id` (uuid PK), `event_id` (uuid FK -> events), `name`, `address`, `google_maps_url`, `image_url`, `note`, `ticket_price` (integer >= 0, VNĐ), `total_tickets` (integer >= 0), `remaining_tickets` (integer >= 0), `max_tickets_per_order` (smallint 1..10), `is_open` (boolean), `created_at`, `updated_at`.

6. **`customers`** (Kho dữ liệu khách hàng lâu dài):
   - `id` (uuid PK), `customer_code` (text unique, VD: `KH-000001`), `full_name` (text), `phone_raw` (text), `phone_normalized` (text unique — chuẩn hóa `0xxxxxxxxx`), `first_registered_at`, `last_registered_at`, `total_registered_events` (int), `total_attended_events` (int), `total_tickets_bought` (int), `total_registered_amount` (bigint), `total_reconciled_amount` (bigint), `notes` (text), `is_anonymized` (boolean), `created_at`, `updated_at`.

7. **`orders`** (Đơn đăng ký vé & Hậu kiểm):
   - `id` (uuid PK), `order_code` (text unique, VD: `AFC261212-8F3A`), `idempotency_key` (text unique), `event_id` (uuid FK), `location_id` (uuid FK), `customer_id` (uuid FK), `customer_name` (text), `customer_phone` (text), `customer_note` (text), `quantity` (smallint 1..10), `unit_price` (integer — snapshot tại thời điểm mua), `total_amount` (bigint), `transfer_content` (text), `proof_storage_path` (text nullable), `proof_size_bytes` (integer), `proof_deleted_at` (timestamptz nullable), `keep_proof` (boolean default false), `reconcile_status` (`'pending' | 'paid' | 'need_check' | 'cancelled'`), `reconcile_note` (text), `reconciled_at` (timestamptz), `reconciled_by` (uuid), `qr_code_hash` (text unique — mã bí mật ngẫu nhiên 32 hex chars, không chứa SĐT), `lookup_token` (text unique — token tra cứu vé an toàn), `checked_in_count` (smallint default 0), `ticket_status` (`'active' | 'locked' | 'cancelled'`), `last_checked_in_at` (timestamptz), `last_checked_in_by` (uuid), `sheets_row_index` (integer nullable), `created_at`, `updated_at`.

8. **`check_in_logs`** (Kho lịch sử check-in từng lượt):
   - `id` (uuid PK), `order_id` (uuid FK), `customer_id` (uuid FK), `event_id` (uuid FK), `location_id` (uuid FK), `staff_id` (uuid FK -> profiles), `action` (`'check_in' | 'admin_adjust'`), `delta` (smallint, +1 hoặc -1/+1 khi admin điều chỉnh), `reason` (text), `scanned_at` (timestamptz default now()).

9. **`sheets_sync_queue`** (Hàng đợi đồng bộ Google Sheets chống mất dữ liệu):
   - `id` (bigint identity PK), `entity_type` (`'order_upsert' | 'checkin_append' | 'event_sync' | 'customer_sync' | 'proof_cleared'`), `entity_id` (uuid), `payload` (jsonb), `status` (`'pending' | 'processing' | 'done' | 'failed'`), `retry_count` (smallint default 0), `last_error` (text), `next_retry_at` (timestamptz), `created_at`, `processed_at`.

10. **`audit_logs`** (Nhật ký thao tác quản trị quan trọng):
    - `id` (bigint identity PK), `actor_id` (uuid), `actor_role` (text), `action` (text), `target_type` (text), `target_id` (text), `details` (jsonb), `created_at`.

---

## 3. Các Trang Chức năng (Routes)

| Route | Đối tượng | Mô tả |
|---|---|---|
| `/` | Khách hàng | Trang chủ: Banner, sự kiện đang mở đăng ký, quy trình đăng ký 5 bước (xem thông tin -> chọn địa điểm & số vé -> nhập thông tin -> chuyển khoản QR & tải ảnh -> nhận vé QR). |
| `/ticket/:lookupToken` | Khách hàng | Trang vé điện tử an toàn: Hiển thị vé AFC, mã QR, số vé đã dùng / còn lại, trạng thái, nút tải ảnh vé PNG chất lượng cao. |
| `/lookup` | Khách hàng | Trang hướng dẫn / tra cứu vé bằng Mã đơn + SĐT (chỉ trả về khi khớp cả Mã đơn & 4 số cuối SĐT hoặc link token bí mật, tránh lộ thông tin). |
| `/login` | QTV & Staff | Trang đăng nhập chung (tự điều hướng `/admin` hoặc `/staff/checkin` theo role). |
| `/staff/checkin` | Nhân viên | Giao diện quét QR tối ưu điện thoại: Chọn sự kiện & địa điểm được phân quyền, bật camera `html5-qrcode`, màn hình xanh/đỏ + âm thanh, tạm dừng sau mỗi lần quét thành công chờ bấm "Quét tiếp", tra cứu vé theo mã đơn. |
| `/admin` | QTV | Tổng quan: KPIs, tỷ lệ check-in, dung lượng DB/Storage (70/85/95%), biểu đồ doanh thu & khách tham gia. |
| `/admin/events` | QTV | Tạo, sửa, sao chép sự kiện, mở/đóng/kết thúc/lưu trữ, quản lý địa điểm (giá vé, tổng vé, max/đơn, trạng thái độc lập). |
| `/admin/orders` | QTV | Quản lý đơn hàng, xem ảnh CK (Signed URL), đối soát (Chưa đối soát / Đã nhận tiền / Cần kiểm tra / Đã hủy), khóa/hủy vé hoàn vé chưa dùng, điều chỉnh lượt check-in, xuất Excel/CSV. |
| `/admin/customers` | QTV | Kho dữ liệu khách hàng lâu dài, lịch sử trận đấu & địa điểm, xử lý trùng SĐT / ẩn danh hóa dữ liệu. |
| `/admin/revenue` | QTV | Thống kê doanh thu theo ngày/tháng/quý/năm/sự kiện/địa điểm, lọc theo ngày đăng ký hoặc ngày tổ chức, phân biệt doanh thu đăng ký vs thực thu đối soát, xuất Excel/CSV. |
| `/admin/staff` | QTV | Tạo tài khoản nhân viên, đặt lại mật khẩu, phân quyền sự kiện & địa điểm, bật/tắt tài khoản, xem lịch sử check-in theo nhân viên. |
| `/admin/storage` | QTV | Giám sát dung lượng DB & Storage, xóa ảnh CK theo đơn hoặc theo sự kiện, giữ ảnh cần đối soát, cấu hình tự động xóa, sao lưu & khôi phục JSON. |
| `/admin/settings` | QTV | Logo, banner, màu sắc, liên hệ, QR ngân hàng & thông tin TK, cấu hình Google Sheets & kiểm tra hàng đợi đồng bộ. |

---

## 4. Luồng Nghiệp vụ Trọng tâm

### 4.1. Luồng Đăng ký & Chống bán vượt vé (Atomic)
1. Khách chọn sự kiện, địa điểm, số lượng vé, điền Họ tên + SĐT + Ghi chú.
2. Hệ thống sinh `idempotency_key` (UUID gắn với phiên form) và mã nội dung chuyển khoản dự kiến.
3. Khách chuyển khoản theo QR ngân hàng cố định, chọn ảnh minh chứng -> Client tự nén ảnh bằng Canvas (`maxWidth = 1200`, `WebP/JPEG 0.72` ~ 100–200 KB).
4. Khách bấm "Hoàn tất đăng ký":
   - Gửi ảnh + dữ liệu tới Edge Function `register-order` (hoặc upload signed/anon vào folder tạm rồi gọi RPC `register_ticket_order`).
   - **Khuyến nghị dùng Edge Function `register-order`**: Kiểm tra rate/validate, upload ảnh vào private bucket `payment-proofs`, gọi RPC `register_ticket_order` (trong Transaction `SELECT ... FOR UPDATE` trên `event_locations`).
   - Nếu `idempotency_key` đã tồn tại -> trả về đơn đã tạo (chống bấm gửi nhiều lần).
   - Nếu `remaining_tickets < quantity` -> rollback, xóa ảnh vừa upload, trả thông báo rõ ràng kèm thông tin liên hệ QTV nếu khách lỡ chuyển khoản.
   - Nếu hợp lệ -> trừ `remaining_tickets`, nếu về 0 tự đóng địa điểm, upsert `customers`, tạo `orders` với `qr_code_hash` & `lookup_token`, thêm vào `sheets_sync_queue`, trả về `lookup_token` -> chuyển ngay sang `/ticket/:lookupToken`.
   - Kích hoạt bất đồng bộ `sync-google-sheets` (không chặn phản hồi cho khách).

### 4.2. Luồng Check-in QR & Chống quét trùng / vượt vé
1. Staff đăng nhập, chọn sự kiện & địa điểm được phân quyền.
2. Camera `html5-qrcode` quét mã QR -> đọc `qr_code_hash`.
3. Gọi RPC `process_check_in(p_qr_hash, p_event_id, p_location_id)`:
   - Khóa dòng `orders` bằng `SELECT ... FOR UPDATE`.
   - Kiểm tra quyền `staff_assignments` (hoặc `admin`).
   - Kiểm tra tồn tại, đúng `event_id`, đúng `location_id`, `ticket_status = 'active'`, `reconcile_status != 'cancelled'`, `checked_in_count < quantity`.
   - Nếu hợp lệ: `checked_in_count = checked_in_count + 1`, ghi `check_in_logs`, đẩy job `order_upsert` & `checkin_append` vào `sheets_sync_queue`.
4. UI hiển thị màn hình **XANH** + tiếng *Bíp* thành công + thông tin khách & số vé còn lại, đồng thời **tạm dừng camera** cho đến khi nhân viên bấm **"Quét tiếp"**.
5. Nếu lỗi: UI hiển thị màn hình **ĐỎ** + tiếng *Cảnh báo* + lý do cụ thể (sai sự kiện, sai địa điểm, vé đã hủy/khóa, đã hết lượt check-in).
