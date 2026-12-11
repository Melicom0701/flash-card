# Hướng dẫn thêm từ vựng thủ công (dùng với Claude Code)

Cách này **không gọi Gemini**. Nội dung thẻ do bạn (hoặc Claude Code) tự soạn thành JSON, sau đó script `add_cards.py` kiểm tra, tạo furigana và ghi vào `static/cards.json`, file mà trang web đọc trực tiếp.

Mỗi thẻ thuộc **một bộ từ vựng** (`deck`). Bộ hiện có: **EMS**, **PPS**, **OM Thuật ngữ**, **OM Từ vựng**, **OM Ngữ pháp**, **OM Mẫu câu**, **Từ vựng chung**, **Dự báo điện mặt trời**. Một từ có thể nằm trong nhiều bộ, mỗi bộ là một thẻ riêng với tiến độ ôn riêng. Trên web, chọn bộ ở đầu trang. Từ 2 bộ trở lên sẽ có thêm ô "Tất cả bộ".

---

## 1. Quy trình nhanh

1. Soạn một file JSON chứa các thẻ mới, ví dụ `new_cards.json` (định dạng ở mục 2).
2. Kiểm tra trước, chưa ghi gì:
   ```bash
   python3 add_cards.py new_cards.json --deck EMS --dry-run
   ```
3. Ghi thật:
   ```bash
   python3 add_cards.py new_cards.json --deck EMS
   ```
   Muốn tạo bộ mới thì chỉ cần dùng tên bộ mới, ví dụ `--deck "Điện mặt trời"`.
4. Xem thử trên máy: tải lại trang http://localhost:8000 (xem cách chạy trong `README.md`).
5. Đăng lên Cloudflare Pages: commit rồi push, Cloudflare sẽ tự đăng bản mới.
   ```bash
   git add static/cards.json && git commit -m "Thêm từ vựng" && git push
   ```

Có thể bỏ qua file trung gian và truyền thẳng JSON qua stdin:

```bash
cat <<'EOF' | python3 add_cards.py - --deck EMS
[{"word": "充電[じゅうでん]", "meaning": "sạc điện"}]
EOF
```

---

## 2. Định dạng một thẻ

Input có thể là **mảng các thẻ** hoặc **một thẻ đơn lẻ** (object).

```json
[
  {
    "deck": "EMS",
    "word": "蓄電池[ちくでんち]",
    "romaji": "chikudenchi",
    "meaning": "pin lưu trữ, ắc quy",
    "han_viet": "Súc điện trì",
    "word_type": "danh từ",
    "jlpt": "",
    "pitch": [3],
    "example": "工場[こうじょう]に蓄電池[ちくでんち]を設置[せっち]しました。",
    "example_meaning": "Đã lắp đặt pin lưu trữ tại nhà máy."
  }
]
```

| Trường            | Bắt buộc | Mô tả                                                                 |
|-------------------|----------|-----------------------------------------------------------------------|
| `deck`            | ✅*      | Tên bộ, ví dụ `EMS`. *Có thể bỏ, nếu chạy với `--deck EMS` (áp dụng cho các thẻ không ghi `deck`) |
| `word`            | ✅       | Từ tiếng Nhật, **có furigana dạng ngoặc vuông** (xem mục 3)           |
| `meaning`         | ✅       | Nghĩa tiếng Việt                                                      |
| `reading`         |          | Cách đọc hiragana. Bỏ trống thì script tự tạo từ furigana trong `word` |
| `romaji`          |          | Phiên âm La-tinh                                                      |
| `han_viet`        |          | Âm Hán Việt, **mỗi kanji một âm, cách nhau bằng dấu cách** (xem mục 3b) |
| `pitch`           |          | Pitch accent theo ký hiệu NHK: số hoặc mảng số, ví dụ `0`, `[0, 5]`. Bỏ trống thì script tự tra từ điển (xem mục 3a) |
| `pitch_estimated` |          | `true` nếu pitch là ước lượng (không có trong từ điển). App sẽ hiện nhãn "≈ ước lượng" |
| `word_type`       |          | Loại từ: danh từ, động từ nhóm 1/2/3, tính từ đuôi い/な...           |
| `jlpt`            |          | `N5` … `N1`, hoặc để trống                                            |
| `example`         |          | Câu ví dụ, **cũng ghi furigana dạng ngoặc vuông**                     |
| `example_meaning` |          | Bản dịch tiếng Việt của câu ví dụ                                     |

Các trường `id`, `word_segments`, `example_segments`, `example_reading` và `created` do script **tự sinh**, không cần viết.

---

## 3. Cách ghi furigana

Đặt cách đọc trong `[...]` **ngay sau cụm kanji**. Phần kana và dấu câu để nguyên.

| Viết trong JSON                     | Hiển thị                       |
|-------------------------------------|--------------------------------|
| `食[た]べ物[もの]`                  | 食(た)べ物(もの)               |
| `今日[きょう]`                       | 今日(きょう), đọc theo cả cụm |
| `系統[けいとう]用[よう]蓄電池[ちくでんち]` | furigana cho từng cụm     |
| `LANケーブル`                        | không có kanji nên không cần ngoặc |

Quy tắc:

- Một cặp ngoặc áp dụng cho **toàn bộ chuỗi kanji liền nhau** đứng ngay trước nó. Muốn tách furigana theo từng chữ thì đặt ngoặc sau từng chữ: `学[がっ]校[こう]`.
- Từ có kanji mà **thiếu furigana** (và không có `reading`) sẽ bị script báo lỗi, không được ghi.
- Mặt trước của thẻ hiện chữ thường (`食べ物`), mặt sau hiện furigana. Nút 🔊 đọc theo `reading`.

---

## 3a. Pitch accent (高低アクセント)

`pitch` là **vị trí mora mà sau đó giọng hạ xuống** (ký hiệu NHK):

| Số     | Kiểu                  | Ví dụ                        | Cao/thấp (+ trợ từ が) |
|--------|-----------------------|------------------------------|-------------------------|
| `0`    | Heiban 平板            | 発電所 はつでんしょ `[0]`     | はL つH でH んH しょH · がH |
| `1`    | Atamadaka 頭高         | 制御 せいぎょ `[1]`           | せH\ いL ぎょL · がL |
| `2…n-1`| Nakadaka 中高          | 儲ける もうける `[3]`         | もL うH けH\ るL |
| `n`    | Odaka 尾高 (n = số mora) | 弟 おとうと `[4]`           | おL とH うH とH\ · がL |

- Đếm mora: ゃゅょぁぃぅぇぉ (nhỏ) gộp với chữ đứng trước; っ, ー, ん tính là 1 mora riêng. Ví dụ しょ・う・ひ = 3 mora.
- Từ có nhiều cách nhấn thì ghi mảng, cách phổ biến nhất ghi đầu tiên: `[0, 5]`.
- **Không ghi `pitch` thì script tự tra** từ điển Kanjium (dựa theo NHK, hơn 124 nghìn từ, tự tải về `data/` ở lần chạy đầu). Từ nào không có trong từ điển sẽ được liệt kê ở dòng `❓`.
- Với từ không có trong từ điển (từ ghép dài, cụm từ), hãy ước lượng theo quy tắc trọng âm từ ghép rồi ghi kèm `"pitch_estimated": true`:
  - **Từ ghép A+B, với B dài từ 3 mora trở lên:** B có trọng âm ở giữa thì giữ nguyên vị trí đó (cộng thêm số mora của A). B là heiban hoặc odaka thì nhấn vào mora đầu tiên của B. Ví dụ: 株式(4)+市場[0] → `[5]`; 入学(4)+試験[2] → `[6]`.
  - **Hậu tố 〜線, 〜化, 〜所 (しょ)** thường làm cả từ thành heiban `[0]`. Ví dụ: 送電線 `[0]`, 最適化 `[0]`.
  - **Danh từ + する:** giữ trọng âm của danh từ. Ví dụ: 喧嘩[0] → 喧嘩する `[0]`.
- Pitch chỉ hiện ở **mặt sau** thẻ, để mặt trước không bị lộ cách đọc.

## 3b. Hán Việt

- Ghi **mỗi kanji một âm, cách nhau bằng dấu cách**, theo đúng thứ tự kanji trong từ. Kana thì bỏ qua.
  - `系統用蓄電池` → `"Hệ thống dụng súc điện trì"` (6 kanji, 6 âm)
  - `儲ける` → `"Trữ"`; `手が足りない` → `"Thủ túc"`
- Khi số âm khớp với số kanji, mặt sau thẻ hiện từng cặp `蓄 SÚC · 電 ĐIỆN · 池 TRÌ`. Nếu không khớp thì hiện cả chuỗi.
- Từ chỉ có katakana/hiragana thì để trống.

## 4. Tuỳ chọn của script

| Lệnh                                           | Tác dụng                                                    |
|------------------------------------------------|-------------------------------------------------------------|
| `python3 add_cards.py file.json --deck EMS`    | Thêm thẻ mới vào bộ EMS, **bỏ qua** từ đã có trong bộ đó (so khớp theo bộ + `word`) |
| `python3 add_cards.py file.json --dry-run`     | Chỉ kiểm tra và báo kết quả, không ghi file                  |
| `python3 add_cards.py file.json --replace`     | Ghi đè nội dung thẻ trùng bộ + `word`, **giữ nguyên tiến độ ôn**. Không ghi `deck` thì dùng bộ đang chứa từ đó (báo lỗi nếu từ có trong nhiều bộ) |
| `python3 add_cards.py --remove 図面 敷地`       | Xoá thẻ theo `word` ở **mọi bộ**. Thêm `--deck PPS` để chỉ xoá trong bộ PPS (dùng được cùng `--dry-run`) |
| `python3 add_cards.py -`                       | Đọc JSON từ stdin                                            |

Ví dụ kết quả:

```
✅ Thêm 2: 蓄電池 [EMS]、充電 [EMS]
⏭  Bỏ qua 1 (đã có, dùng --replace để ghi đè): 放電
Tổng số thẻ: 106 (EMS: 106)
```

Các lỗi thường gặp:

| Thông báo                                        | Cách sửa                                       |
|--------------------------------------------------|------------------------------------------------|
| `thiếu trường bắt buộc 'word'` / `'meaning'`      | Bổ sung trường còn thiếu                       |
| `chưa có bộ`                                      | Thêm `"deck"` vào thẻ hoặc chạy với `--deck EMS` |
| `có kanji nhưng thiếu furigana [..]`              | Thêm `[cách đọc]` sau kanji, hoặc thêm `reading` |
| `Ngoặc furigana không hợp lệ`                     | Đặt `[..]` ngay sau kanji, không đặt sau kana   |
| `JSONDecodeError`                                 | JSON sai cú pháp (thiếu dấu phẩy, ngoặc kép...) |

Nếu có lỗi, script **không ghi bất kỳ thẻ nào**. Sửa lỗi rồi chạy lại.

---

## 5. Prompt mẫu cho Claude Code

Mở Claude Code trong thư mục project rồi gõ một trong các yêu cầu sau:

**Thêm từ danh sách có sẵn:**

> Đọc GUIDE-THEM-TU-VUNG.md rồi thêm các từ sau vào bộ EMS: 変電所、送電線、周波数、電圧. Viết đủ nghĩa tiếng Việt, Hán Việt, loại từ và câu ví dụ có furigana. Chạy dry-run trước rồi mới ghi.

**Thêm theo chủ đề:**

> Theo GUIDE-THEM-TU-VUNG.md, tạo bộ mới "Điện mặt trời" và thêm 15 từ vựng chuyên ngành chưa có trong static/cards.json. Thêm xong thì commit và push.

**Thêm từ tài liệu:**

> Đọc file `docs/spec.pdf`, lấy các thuật ngữ tiếng Nhật quan trọng và thêm vào flashcard theo GUIDE-THEM-TU-VUNG.md.

**Sửa thẻ:**

> Sửa nghĩa và câu ví dụ của thẻ 制御 cho đúng ngữ cảnh kỹ thuật, dùng `add_cards.py --replace`.

---

## 6. Ghi chú

- Thêm và xoá thẻ đều làm qua `add_cards.py`, vì trang web chỉ đọc dữ liệu, không ghi được.
- Nên dùng `add_cards.py` thay vì sửa trực tiếp `static/cards.json`, vì script kiểm tra lỗi, tạo furigana và giữ đúng cấu trúc dữ liệu.
- `static/cards.json` chỉ chứa **nội dung** thẻ và được commit lên git, nên git đã đóng vai trò bản sao lưu.
- **Tiến độ ôn tập** (nhớ / khó / lịch ôn) lưu trong trình duyệt, gắn với `id` của thẻ. Vì vậy `--replace` giữ nguyên tiến độ, còn `--remove` rồi thêm lại sẽ mất tiến độ của thẻ đó.
- Muốn sao lưu tiến độ hoặc chuyển sang thiết bị khác: vào tab **Danh sách**, bấm **⬇ Xuất tiến độ** / **⬆ Nhập tiến độ**.
