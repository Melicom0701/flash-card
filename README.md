# 単語カード: Flashcard tiếng Nhật

Web app tĩnh (HTML + CSS + JS, không có backend) để học từ vựng tiếng Nhật. Có thể host miễn phí trên **Cloudflare Pages**.

- Từ vựng chia theo **bộ** (ví dụ EMS). Chọn bộ ở đầu trang, mỗi bộ hiện số thẻ, số thẻ đến hạn và tỉ lệ đã thuộc.
- Học từ cả 2 mặt (Nhật → Việt, Việt → Nhật, hoặc trộn). Mặt trước không có furigana, mặt sau có.
- Phát âm bằng giọng tiếng Nhật của trình duyệt.
- Mặt sau hiện **pitch accent** (đường cao/thấp theo mora, ký hiệu NHK) và **Hán Việt** tách theo từng kanji.
- Điều hướng ← → để qua lại, ↑ khi đã nhớ, ↓ khi khó. Thẻ khó xuất hiện thường xuyên hơn.
- Tiến độ ôn tập lưu trong trình duyệt, có thể xuất/nhập file để sao lưu.

## Cấu trúc

```
static/            ← toàn bộ trang web (thư mục được deploy)
  index.html
  app.js
  style.css
  cards.json       ← dữ liệu thẻ (chỉ nội dung, không chứa tiến độ)
  _headers         ← header cho Cloudflare: cards.json luôn được kiểm tra bản mới
add_cards.py       ← thêm / sửa / xoá thẻ trong static/cards.json
GUIDE-THEM-TU-VUNG.md  ← hướng dẫn định dạng thẻ và cách thêm từ bằng Claude Code
```

## Chạy trên máy

```bash
python3 -m http.server 8000 --bind 127.0.0.1 -d static
```

Sau đó mở http://localhost:8000.

> Không mở trực tiếp file `index.html` bằng cách nhấp đúp (`file://`), vì trình duyệt sẽ chặn việc đọc `cards.json`.

## Thêm từ vựng

Xem chi tiết trong [GUIDE-THEM-TU-VUNG.md](GUIDE-THEM-TU-VUNG.md). Tóm tắt:

```bash
python3 add_cards.py new_cards.json --deck EMS --dry-run   # kiểm tra
python3 add_cards.py new_cards.json --deck EMS             # ghi vào bộ EMS trong static/cards.json
python3 add_cards.py --remove 図面               # xoá thẻ
```

## Deploy lên Cloudflare Pages

### Cách A: Qua GitHub (tự deploy mỗi lần push)

1. Tạo repo trên GitHub (nên để **Private** nếu không muốn công khai bộ từ vựng), rồi đẩy code lên:
   ```bash
   cd /Users/nhn.linh/app/flashcard-app
   git init
   git add .
   git commit -m "Flashcard app"
   git branch -M main
   git remote add origin https://github.com/<user>/<repo>.git
   git push -u origin main
   ```
   Kiểm tra `git status` trước khi commit: **không được có `.env`** (file này đã nằm trong `.gitignore`).
2. Vào Cloudflare Dashboard, chọn **Workers & Pages → Create → Pages → Connect to Git**, rồi chọn repo vừa tạo.
3. Cấu hình build:
   - **Framework preset:** `None`
   - **Build command:** *(để trống)*
   - **Build output directory:** `static`
4. Bấm **Save and Deploy**. Trang sẽ có địa chỉ dạng `https://<tên-project>.pages.dev`.
5. Từ đó trở đi, mỗi lần thêm từ chỉ cần chạy:
   ```bash
   git add static/cards.json && git commit -m "Thêm từ vựng" && git push
   ```
   Cloudflare sẽ tự deploy lại sau khoảng 30 giây.

### Cách B: Upload thủ công (không cần git)

**Workers & Pages → Create → Pages → Upload assets**, đặt tên project rồi kéo thả thư mục `static/` vào. Mỗi lần cập nhật từ vựng thì vào project, chọn **Create new deployment** và upload lại thư mục `static/`.

## Tiến độ ôn tập

- Lưu trong `localStorage` của từng trình duyệt, nên mỗi thiết bị có tiến độ riêng.
- Tab **Danh sách** có nút **⬇ Xuất tiến độ** (tải file `.json`) và **⬆ Nhập tiến độ**. Dùng chúng để sao lưu hoặc chuyển tiến độ sang thiết bị khác.
- Tiến độ của phiên bản cũ (lúc còn dùng `server.py`) đã được xuất ra `data/progress-export.json`. Muốn giữ lại thì mở app rồi bấm **⬆ Nhập tiến độ** và chọn file này.
- Xoá dữ liệu trình duyệt (cookie / site data) sẽ làm mất tiến độ, nên hãy xuất file sao lưu định kỳ.

## Nguồn dữ liệu

Pitch accent tra từ [Kanjium](https://github.com/mifunetoshiro/kanjium) (CC BY-SA 4.0). File từ điển được `add_cards.py` tải về `data/kanjium-accents.txt` và không được commit. Những từ không có trong từ điển được ước lượng theo quy tắc trọng âm từ ghép, và có nhãn "≈ ước lượng" trên thẻ.
