# Manga Translator

[🇬🇧 English](./README.md) · 🇻🇳 Tiếng Việt

Chào mừng bạn đóng góp! Xem [hướng dẫn đóng góp (tiếng Anh)](CONTRIBUTING.md) và [lộ trình](ROADMAP.md).

Trình dịch truyện tranh chạy **hoàn toàn trong trình duyệt**: tự phát hiện bong bóng/ô chữ, OCR, xoá chữ bằng AI (inpainting), dịch, gõ lại bản dịch và xuất ảnh. Ảnh không rời khỏi máy bạn (trừ khi bạn bật dịch bằng Gemini).

## Giao diện

![Manga Translator hiển thị bản gốc bên trái, bản dịch tiếng Việt bên phải và danh sách vùng chữ.](./docs/images/workspace-preview.webp)

## Tính năng

- **Nhận diện bong bóng & ô chữ** bằng model RT-DETR v2 (ONNX, chạy client-side).
- **OCR** (Tesseract.js) theo từng vùng, kèm tiền xử lý ảnh (xám hoá + Otsu) cho chữ truyện sạch hơn.
- **Xoá chữ AI** bằng LaMa manga (inpainting), giữ nét vẽ/viền bong bóng.
- **Cọ tẩy trên bản dịch**: có thể tô trực tiếp trên khung bản gốc hoặc bản dịch; nét cọ được đồng bộ ở cả hai khung và luôn áp dụng lên ảnh gốc/nền sạch của trang.
- **Xoá chữ gốc triệt để**: phân tích nới ngữ cảnh quanh vùng nhận diện để không bỏ sót nét chữ sát mép; AI dùng mask bám nét cho cả chữ tối trên nền sáng, chữ sáng có viền tối trên nền tối/nhiễu và chữ tối có viền sáng trên nền hoa văn/screentone, ghép mềm mép 1 px và lấy lại hạt grain từ nền sạch lân cận để không lộ quầng mịn quanh chữ; chỉ rơi về vùng chữ đầy đủ có giới hạn khi không thể tách đáng tin cậy.
- **Trang mục lục / nhiều hàng**: tự tách vùng chữ ngoài bong bóng bị model gom thành cột thành từng hàng, căn cột và đồng bộ cỡ chữ tiêu đề, đồng thời giữ số trang cuối hàng; Gemini nhận từng crop tách biệt có khóa riêng, chia lô và dịch bù riêng các ô còn thiếu thay vì dừng ở trạng thái dở dang.
- **Dịch**:
  - Offline miễn phí (Transformers.js — opus-mt Anh↔Việt).
  - Hoặc **Gemini API** (đọc chữ + dịch theo ngữ cảnh) — tuỳ chọn, cần API key.
  - **Hồ sơ dịch & xưng hô**: một hồ sơ cho mỗi bộ truyện, gồm văn phong chung/riêng theo loại chữ, hồ sơ nhân vật, quy tắc xưng hô theo cặp hoặc nhóm người nghe, giai đoạn chương/arc và ngữ cảnh chương. Gemini nhận thêm ảnh toàn trang đã che mọi vùng chữ và mép trang làm ngữ cảnh, nhưng vẫn trả kết quả riêng cho từng crop; kết quả chỉ có chữ số luôn được giữ nguyên nét gốc thay vì vẽ đè. AI có thể soạn bản nháp từ mô tả hoặc chữ trong chương; người dùng duyệt và áp dụng, bản dịch bị ảnh hưởng chỉ được đánh dấu “cần dịch lại”, bản sửa tay được giữ nguyên. Glossary có chế độ **Ưu tiên / Khóa cứng**; vi phạm khóa cứng tạo cảnh báo và cần xác nhận trước khi xuất ảnh.
- **Tự viết hoa theo bản gốc**: mặc định bật khi nguyên văn viết hoa hết và tắt khi nguyên văn có chữ thường; vẫn có thể đặt thủ công cho từng vùng.
- **Khung đối chiếu** bản gốc | bản dịch, zoom sát từng vùng (double-click vào khung).
- **Giữ nguyên trang gốc theo từng trang**: bỏ qua tự động, không dịch/xoá chữ và xuất đúng ảnh gốc cho trang bìa/minh hoạ; vẫn giữ lại vùng chữ và nền sạch nếu bật lại.
- **Sắp xếp danh sách trang** đúng thứ tự (natural sort), báo trạng thái từng trang (chưa nhận diện / chưa dịch / dở dang / đã dịch / giữ gốc) + **lọc nhanh bằng badge**.
- **Tăng tốc WebGPU** (mặc định bật): chạy model detect/inpaint trên **GPU (Metal)** — nhanh và mát máy hơn WASM; tự quay về CPU nếu trình duyệt không hỗ trợ (menu ⋯).
- **Nhiều project / nhiều chương**: mỗi project là một truyện (có thể đồng bộ từ `manga-reader`) gồm nhiều chương; thư viện lưu trong IndexedDB, tự nâng cấp project cũ.
- **Chuyển từ manga-reader**: nút trong trang quản lý truyện mở translator bằng liên kết một lần, ngắn hạn; không có API catalog công khai. Có thể nhập một chương, khoảng chương hoặc cả truyện, tải bù trang thiếu và giữ snapshot cũ nếu nguồn thay đổi.
- **Thêm ảnh thủ công**: từ máy, URL ảnh trực tiếp hoặc URL trang chương qua Jina Reader (tuỳ chọn, mặc định tắt, vẫn lưu khóa như cũ). Ảnh thủ công đi vào chương nhập tay, không ghép vào chương reader.
- **Lưu project** tự động (IndexedDB), xuất/nhập `.mtproj`, xuất PNG/ZIP.
- **Font hỗ trợ tiếng Việt**: bộ font viết tay gần nét truyện gốc (Pangolin, Itim, Playpen Sans, Shantell Sans, Fuzzy Bubbles) và **tự khớp kiểu chữ theo bản gốc**: sau OCR, ứng dụng so khớp mặt nạ nét chữ tại máy để chọn họ font, độ đậm, màu chữ, viền (kể cả viền sáng trên nền hoa văn) và kiểu nghiêng giống ảnh gốc nhất. **Kiểu chữ mặc định của dự án** lưu cùng project và áp dụng theo từng thuộc tính với thứ tự ưu tiên: chỉnh tay > khớp được từ bản gốc > mặc định dự án > mặc định ứng dụng; có nút khôi phục mặc định ứng dụng mà vẫn giữ các phần chỉnh tay/đã khớp. Theme sáng/tối, tuỳ chỉnh kiểu chữ chung + riêng từng khung.

### Phím tắt trình chỉnh sửa

Menu **⋯ → Phím tắt** liệt kê các thao tác chính trong trình chỉnh sửa. Dùng Ctrl
trên Windows/Linux hoặc Command trên macOS cho các phím tắt sau:

| Phím | Thao tác |
| --- | --- |
| `Ctrl/Command+Z` | Hoàn tác. |
| `Ctrl/Command+Shift+Z` hoặc `Ctrl/Command+Y` | Làm lại. |
| `Ctrl/Command+0` | Điều chỉnh mức zoom cho vừa khung nhìn. |
| `K` (hoặc `Alt+K` khi đang nhập) | Bật/tắt chế độ giữ nguyên vùng đang chọn (giữ chữ và pixel gốc thay vì dịch/xoá). |
| `Delete` hoặc `Backspace` | Yêu cầu xoá vùng đang chọn; các cơ chế bảo vệ khi duyệt nền vẫn có hiệu lực. |

Khi ô input, textarea hoặc select đang có tiêu điểm, trình chỉnh sửa không
chặn các phím hoàn tác/làm lại, vừa khung hay Delete/Backspace, để trình
duyệt hoặc ô nhập xử lý; ngoại lệ là giữ nguyên vùng đang chọn khi giữ Alt.
Các phím tắt ở cấp tài liệu này bị vô hiệu khi đang mở project hoặc đang ở
trang duyệt nền.

Hai thao tác trong menu cần dùng chuột hoặc con trỏ, không phải phím tắt:
nhấp đúp vào một vùng mà không kéo để zoom sát vùng đó, và giữ Shift khi
kéo tay nắm xoay để góc xoay tự bắt theo bước 15°.

### Độ phân giải xem trước và ảnh PNG xuất ra

Mức zoom của khung đối chiếu quyết định kích thước hiển thị theo pixel CSS; tỷ lệ pixel thiết bị (DPR) cho biết mỗi pixel CSS tương ứng với bao nhiêu pixel màn hình. Khung bản dịch dùng ảnh xem trước có độ phân giải thấp hơn khi tích của mức zoom và DPR nhỏ hơn 1, và không phóng ảnh xem trước vượt quá kích thước gốc của trang.

Ví dụ, một trang giả lập 1000×2000 ở mức zoom 25% chiếm 250×500 pixel CSS. Với DPR 2, ảnh xem trước có kích thước 500×1000 pixel. Khi xuất PNG, ứng dụng dựng một canvas riêng ở độ phân giải gốc (1000×2000 trong ví dụ này), thay vì xuất từ ảnh xem trước đã giảm độ phân giải. Hãy zoom vào để kiểm tra độ dễ đọc của chữ; tỷ lệ hiển thị chỉ ảnh hưởng đến cách xem trước, không làm thay đổi kích thước ảnh xuất, và độ phân giải gốc không bảo đảm chữ luôn sắc nét, dễ đọc trong mọi ảnh xuất hay trình duyệt.

Xem [các bài kiểm thử offline về giảm độ phân giải ảnh xem trước](./test/preview-downsample.test.js) để biết cách tính kích thước và kiểm tra việc giữ nguyên ảnh nguồn ở độ phân giải gốc.

## Công nghệ

- Vanilla JavaScript (ES Modules), Canvas 2D, không build step.
- **ONNX Runtime Web** (WASM, đa luồng, proxy worker): RT-DETR (detect) + LaMa (inpaint).
- **Tesseract.js** (OCR), **Transformers.js** (dịch offline), **JSZip**.
- Tuỳ chọn **Google Gemini API** (REST) và **Jina Reader** (đọc HTML trang chương).

## Chạy local

Chạy các công cụ phát triển và build với Node.js **24.x** (từ 24.0.0, chưa hỗ trợ Node 25/26). CI và cấu hình build đọc bản ghim trong `.node-version`. Người dùng mở bản web trên trình duyệt không cần cài Node.js.

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm run serve
# mở http://localhost:5173
```

Server tĩnh (`scripts/serve.mjs`) đã set header **COOP/COEP** để bật đa luồng WASM (nhanh hơn). Nếu dùng server khác không có header này, tool vẫn chạy nhưng chậm hơn.

## Lần đầu sử dụng

- Các model (detect ~11MB, inpaint ~60MB) sẽ **tải một lần** rồi được cache trong trình duyệt.
- Dịch offline tải model opus-mt (~100MB) lần đầu.
- Muốn dùng Gemini: lấy API key ở Google AI Studio → menu **⋯ → Nguồn dịch: Gemini** → dán key (lưu trong máy).

## Ghi chú

- URL ảnh trực tiếp được tải trực tiếp trước; proxy `images.weserv.nl` mặc định tắt và chỉ gửi URL ra ngoài khi người dùng tự bật. Jina cũng mặc định tắt và không tự fallback sang dịch vụ khác.
- Dữ liệu project, xuất/nhập `.mtproj`, lịch sử chương và trạng thái thiếu trang được kiểm tra bằng bộ test và mô hình kiểm chứng hình thức trong `verification/formal/`.
- Vài site dùng Cloudflare nâng cao / URL ký hạn / gallery render bằng JS phức tạp có thể không trích được.
- Tôn trọng bản quyền: chỉ dùng cho mục đích cá nhân/học tập.

## Deploy (ví dụ Firebase Hosting)

Cần set header COOP/COEP để có đa luồng, ví dụ `firebase.json`:

```json
{
  "hosting": {
    "public": ".",
    "ignore": ["firebase.json", "**/.*", "**/node_modules/**"],
    "headers": [
      {
        "source": "**",
        "headers": [
          { "key": "Cross-Origin-Opener-Policy", "value": "same-origin" },
          { "key": "Cross-Origin-Embedder-Policy", "value": "require-corp" }
        ]
      }
    ]
  }
}
```

## Kiểm chứng hình thức

```bash
npm run verify:formal
```

Mô hình hữu hạn kiểm tra revision đồng thời nhiều project, cô lập chương reader/nhập tay, tải bù trang, dừng khi lỗi nghiêm trọng, chính sách retry/proxy ảnh, pipeline downsample riêng cho preview bản dịch, quy tắc tự viết hoa theo nguyên văn, chính sách giữ nguyên trang gốc, ánh xạ cọ tẩy giữa hai khung và mục tiêu ảnh gốc, chính sách vùng phân tích/xoá dự phòng khi tách chữ, mask thích ứng cho chữ sáng trên nền tối, ghép mềm và bù hạt grain gốc theo độ phân giải native, suy ra màu/viền/nghiêng và bảo vệ chỉnh tay, tách vùng nhiều hàng, dịch bù Gemini và hồ sơ dịch/xưng hô (ưu tiên quy tắc, phạm vi chương, cảnh báo khóa cứng và bảo vệ bản sửa tay). Đặc tả, giả định, ánh xạ mã nguồn và giới hạn nằm tại `verification/formal/SPEC.md`, `verification/inpaint-texture/SPEC.md`, `verification/source-style/SPEC.md` và `verification/formal/translation-profile.md`; kết quả PASS không bao gồm hành vi pixel/GPU/IndexedDB thực tế của Chromium.

Chiều cao nút, ô chọn và ô nhập liệu ở thanh trên cùng thanh chương có mô hình kiểm tra hữu hạn riêng cho cascade CSS và box model:

```bash
npm run verify:controls
```

Mô hình kiểm tra mọi nút, ô chọn và ô nhập chữ đang hiển thị ở hai hàng này trên các tổ hợp kích thước màn hình, theme và trạng thái tương tác hữu hạn. Đặc tả, giả định, kết quả và bước kiểm tra bổ sung trên Chromium nằm tại `verification/control-heights/SPEC.md`.

## Người đóng góp cho fork này

Cảm ơn những người đóng góp có pull request đã được hợp nhất vào `fork-main`:

- [@jinshanshan1237](https://github.com/jinshanshan1237) — tài liệu về chất lượng preview và xuất PNG gốc ([#98](https://github.com/altsun/manga-translator/pull/98)).
- [@YousufJumani](https://github.com/YousufJumani) — tài liệu phím tắt trình biên tập bằng tiếng Anh và tiếng Việt, cùng kiểm thử tự động viết hoa chữ Hy Lạp/Cyrillic ([#101](https://github.com/altsun/manga-translator/pull/101), [#107](https://github.com/altsun/manga-translator/pull/107)).

<!-- agent-ops:contributors:acknowledged-ids=203031792,343280189 -->
<!-- agent-ops:contributors:start -->
- [@ziYou-cc](https://github.com/ziYou-cc) ([#117](https://github.com/altsun/manga-translator/pull/117)) <!-- contributor-id:225318095 -->
<!-- agent-ops:contributors:end -->

## Giấy phép

MIT — xem [LICENSE](./LICENSE).
