# HƯỚNG DẪN CÀI ĐẶT & TRIỂN KHAI (CHI PHÍ 0Đ/THÁNG)

## 1. Yêu cầu môi trường
- **Node.js LTS** (v18 hoặc v20 trở lên) + `npm`
- Tài khoản **Supabase** (Free Tier)
- Tài khoản **Cloudflare** (Pages Free Tier)
- Tài khoản **Google Cloud** (tạo Service Account miễn phí để ghi Google Sheets)

---

## 2. Thiết lập Supabase (Database, Auth, Storage, Edge Functions)

### Bước 2.1: Tạo Project & Chạy SQL Migrations
1. Tạo project mới trên [supabase.com](https://supabase.com) (chọn region gần Việt Nam nhất như **Singapore**).
2. Vào **SQL Editor**, chạy lần lượt 3 file trong thư mục `supabase/migrations/`:
   - `001_schema.sql`
   - `002_rls.sql`
   - `003_rpc_functions.sql`
3. *(Tùy chọn)* Chạy `supabase/seed.sql` để tạo sự kiện mẫu kiểm thử.

### Bước 2.2: Tạo tài khoản Quản trị viên (Admin) đầu tiên
1. Vào **Authentication → Users → Add user → Create new user**.
   - Email: `admin@afc-offline.local` (hoặc email thật của bạn)
   - Password: Mật khẩu mạnh của bạn
   - Tick **Auto Confirm User**
2. Copy `User UID` vừa tạo, vào **SQL Editor** chạy:
   ```sql
   INSERT INTO public.profiles (id, username, email, full_name, role, is_active)
   VALUES ('<USER_UID_VUA_TAO>', 'admin', 'admin@afc-offline.local', 'Quản Trị Viên AFC', 'admin', true);
   ```

### Bước 2.3: Triển khai Supabase Edge Functions
Cài đặt Supabase CLI (`npm i -g supabase`), đăng nhập và deploy 4 functions:
```bash
supabase login
supabase link --project-ref <YOUR_PROJECT_REF>

supabase functions deploy register-order --no-verify-jwt
supabase functions deploy sync-google-sheets --no-verify-jwt
supabase functions deploy manage-staff --no-verify-jwt
supabase functions deploy cleanup-proofs --no-verify-jwt
```
*(Lưu ý: Mỗi function đều tự kiểm tra quyền Admin/Service Role bên trong code khi cần bảo mật).*

---

## 3. Thiết lập Google Sheets API (Miễn phí)
1. Truy cập [Google Cloud Console](https://console.cloud.google.com/), tạo Project mới.
2. Bật **Google Sheets API**.
3. Vào **IAM & Admin → Service Accounts → Create Service Account** → Tạo khóa **JSON** và tải về.
4. Tạo một file Google Sheets mới trên Google Drive của QTV, bấm **Share (Chia sẻ)** cho địa chỉ `client_email` trong file JSON với quyền **Editor (Người chỉnh sửa)**.
5. Copy **Spreadsheet ID** trên URL (`https://docs.google.com/spreadsheets/d/<SHEET_ID>/edit`).
6. Đăng nhập `/admin/settings` trên website:
   - Bật **Tự động đồng bộ Google Sheets**
   - Nhập **Google Spreadsheet ID**
   - Dán nội dung file **Service Account JSON**
   - Bấm **Lưu tất cả**, sau đó bấm **Đồng bộ toàn bộ 5 Sheets** để hệ thống tự động tạo 5 sheet chuẩn (`ĐƠN ĐĂNG KÝ`, `DANH SÁCH KHÁCH HÀNG`, `LỊCH SỬ SỰ KIỆN`, `LỊCH SỬ CHECK-IN`, `THỐNG KÊ DOANH THU`).

---

## 4. Cài đặt & Deploy Frontend lên Cloudflare Pages

### Chạy thử ở máy cá nhân:
```bash
cp .env.example .env
# Điền VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY vào .env
npm install
npm run dev
```

### Build & Deploy Cloudflare Pages:
1. Đưa mã nguồn lên GitHub (hoặc build trực tiếp bằng `npm run build` để lấy thư mục `dist/`).
2. Trên **Cloudflare Dashboard → Workers & Pages → Create → Pages**:
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Environment variables:
     - `VITE_SUPABASE_URL` = `https://<project-ref>.supabase.co`
     - `VITE_SUPABASE_ANON_KEY` = `<anon-key>`
3. Cloudflare Pages tự động cấp **HTTPS** miễn phí (bắt buộc để mở camera quét QR trên điện thoại).
4. File `public/_redirects` đã được cấu hình sẵn để hỗ trợ React Router SPA.
