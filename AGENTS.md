# AGENTS.md

## Quy tắc bắt buộc

### Bump version mỗi lần sửa

- Mỗi lần thay đổi bất kỳ file nào trong repo (mã nguồn, tài liệu, cấu hình, kiểm thử), phải bump phiên bản trong cùng commit với thay đổi đó.
- Mặc định tăng phiên bản PATCH (ví dụ `0.13.0` -> `0.13.1`); chỉ tăng MINOR hoặc MAJOR khi thay đổi hoặc yêu cầu của người dùng tương ứng.
- Cập nhật đồng bộ cả `package.json` (`version`) và `src/version.js` (`APP_VERSION`) theo cùng một giá trị SemVer.
- Không commit thay đổi nào mà thiếu bump version.
