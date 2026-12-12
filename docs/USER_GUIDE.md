# HƯỚNG DẪN SỬ DỤNG HỆ THỐNG AFC OFFLINE TICKETING

## 1. Dành cho Quản trị viên (QTV / Admin)
- Đăng nhập tại `/login` bằng tài khoản Admin.
- **Cài đặt ban đầu (`/admin/settings`)**: Tải lên Logo AFC, Banner mặc định, nhập thông tin tài khoản ngân hàng, tải lên ảnh mã QR ngân hàng cố định, và cấu hình Google Sheets.
- **Tạo sự kiện & địa điểm (`/admin/events`)**:
  - Tạo sự kiện mới hoặc bấm **Sao chép** sự kiện cũ (chỉ sao chép thông tin & địa điểm, không sao chép đơn cũ).
  - Thêm các địa điểm tổ chức: thiết lập giá vé, tổng số vé, số vé tối đa mỗi đơn (1–10), trạng thái mở/đóng độc lập.
  - Chuyển trạng thái sự kiện sang **Đang mở đăng ký** để hiển thị cho khách.
- **Quản lý đơn hàng & Hậu kiểm (`/admin/orders`)**:
  - Xem ảnh minh chứng chuyển khoản của khách (nút hình con mắt).
  - Đổi trạng thái đối soát: *Chưa đối soát / Đã nhận tiền / Cần kiểm tra lại / Đã hủy đơn*.
  - Nếu hủy đơn, hệ thống tự động hoàn lại số vé chưa sử dụng về kho.
  - Có thể **Khóa vé** tạm thời hoặc **Điều chỉnh lượt check-in** nếu nhân viên quét nhầm.
- **Quản lý nhân viên (`/admin/staff`)**:
  - Tạo tài khoản nhân viên, đặt lại mật khẩu, bật/tắt tài khoản.
  - Phân quyền nhân viên chỉ được check-in ở những sự kiện & địa điểm cụ thể.
- **Quản lý lưu trữ (`/admin/storage`)**:
  - Theo dõi dung lượng Database (500 MB) và Storage (1 GB).
  - Xóa ảnh minh chứng theo đơn, theo sự kiện, hoặc bấm dọn dẹp tự động (mặc định xóa ảnh sau 7 ngày kể từ khi sự kiện kết thúc; các ảnh được đánh dấu giữ lại sẽ không bị xóa).
  - Xuất sao lưu JSON toàn bộ dữ liệu định kỳ.

## 2. Dành cho Nhân viên Check-in (Staff)
- Truy cập `/login` trên điện thoại và đăng nhập bằng tài khoản do QTV cấp.
- Chọn **Sự kiện** và **Địa điểm** được phân quyền.
- Bấm **Bật camera quét QR** và hướng camera vào mã QR trên điện thoại khách hàng:
  - **Màn hình XANH + tiếng Bíp**: Hợp lệ! Hệ thống trừ đúng **1 lượt** check-in và tự tạm dừng camera. Hãy bấm **Quét tiếp** để check-in người tiếp theo (nếu nhóm đi 5 người cùng 1 mã QR, nhân viên bấm Quét tiếp và quét đủ 5 lần cho từng người).
  - **Màn hình ĐỎ + tiếng Cảnh báo**: Không hợp lệ (sai địa điểm, vé đã hủy/khóa, hoặc đã dùng hết lượt).
- Trường hợp màn hình điện thoại khách bị mờ/vỡ không quét được: chuyển sang tab **Tra cứu vé**, tìm theo mã đơn hoặc SĐT và bấm **Check-in 1 vé**.
