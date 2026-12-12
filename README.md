# AFC OFFLINE TICKETING SYSTEM

Hệ thống đăng ký vé Offline AFC, tích hợp QR chuyển khoản, tự động cấp vé điện tử QR Code, check-in bằng camera điện thoại, hậu kiểm thanh toán, đồng bộ Google Sheets và lưu trữ dữ liệu lâu dài — tối ưu vận hành **0 đồng/tháng** trên Cloudflare Pages Free + Supabase Free Tier.

## Tài liệu
- [Kiến trúc hệ thống & Thiết kế CSDL](docs/ARCHITECTURE.md)
- [Hướng dẫn cài đặt & Triển khai](docs/DEPLOYMENT.md)
- [Hướng dẫn sử dụng QTV & Nhân viên](docs/USER_GUIDE.md)

## Cấu trúc thư mục
- `src/` — Mã nguồn Frontend React + TypeScript + Tailwind CSS
- `supabase/migrations/` — Schema PostgreSQL, RLS Policies & Atomic RPC Functions
- `supabase/functions/` — Edge Functions (`register-order`, `sync-google-sheets`, `manage-staff`, `cleanup-proofs`)
- `supabase/seed.sql` — Dữ liệu kiểm thử mẫu
