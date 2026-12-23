# Vocabulary Challenge – Website Kiểm Tra Từ Vựng Tiếng Anh

Website kiểm tra từ vựng tiếng Anh tương tác dành cho học sinh Việt Nam (trình độ A1–B1), hoạt động trực tiếp trên trình duyệt điện thoại và máy tính, không cần cài đặt hay đăng nhập.

## Cấu trúc thư mục

```text
vocabulary-challenge/
├── index.html          # Giao diện chính
├── css/
│   └── styles.css      # Thiết kế Mobile-First (Modern EdTech)
├── js/
│   ├── app.js          # Điều khiển luồng làm bài, lưu tiến độ, ôn lại câu sai
│   ├── grader.js       # Bộ chấm điểm thông minh (Anh-Anh/Anh-Mỹ, phân biệt lỗi chính tả & sai nghĩa)
│   └── report.js       # Phân tích 5 kỹ năng, nhận xét và xuất file kết quả gửi giáo viên
└── data/
    └── tests.json      # Toàn bộ dữ liệu 100 câu hỏi (Bài 1 & Bài 2)
```

## Hướng dẫn giáo viên bổ sung hoặc chỉnh sửa bài kiểm tra

Toàn bộ câu hỏi, đáp án và giải thích nằm trong file **`data/tests.json`**. Bạn có thể mở file này và chỉnh sửa trực tiếp (trên máy tính hoặc trực tiếp trên GitHub rồi nhấn **Commit changes** — website sẽ tự cập nhật sau khoảng 30 giây).

### Cách thêm một bài kiểm tra mới (ví dụ: Bài kiểm tra 3)

Trong `data/tests.json`, tìm mảng `"tests": [ ... ]` và thêm một đối tượng mới theo mẫu:

```json
{
  "id": "test-3",
  "title": "Bài kiểm tra 3",
  "subtitle": "50 câu hỏi • Chủ đề mới",
  "estimatedMinutes": 25,
  "questions": [
    {
      "id": "t3-q1",
      "number": 1,
      "section": "VIẾT TỪ TIẾNG ANH",
      "sectionInstruction": "Viết từ tiếng Anh đã học theo nghĩa gợi ý.",
      "skill": "en_recall",
      "inputType": "text",
      "prompt": "Hộ chiếu",
      "answer": "passport",
      "accepted": ["passport"],
      "headword": "passport (n)",
      "ipa": "/ˈpɑːspɔːt/",
      "meaning": "hộ chiếu",
      "explanation": "Giải thích ngắn gọn bằng tiếng Việt.",
      "exampleEn": "Don't forget to bring your passport.",
      "exampleVi": "Đừng quên mang theo hộ chiếu.",
      "tip": "Mẹo ghi nhớ (không bắt buộc)."
    }
  ]
}
```

### Giải thích các trường quan trọng của mỗi câu hỏi

- **`skill`**: Chọn 1 trong 5 nhóm kỹ năng để hiển thị đúng biểu đồ kết quả:
  - `en_recall`: Khả năng nhớ từ tiếng Anh
  - `vi_meaning`: Khả năng nhớ nghĩa tiếng Việt
  - `context_use`: Khả năng sử dụng từ trong ngữ cảnh
  - `confusables`: Khả năng phân biệt từ dễ nhầm
  - `writing_translation`: Khả năng viết câu & dịch tình huống
- **`inputType`**:
  - `"text"`: Học sinh tự gõ câu trả lời.
  - `"choice"`: Chọn từ trong danh sách (thêm mảng `"choices": ["watch", "look", "see"]`).
- **`accepted`**: Danh sách tất cả các đáp án tương đương được chấm đúng (ví dụ `["apologize", "apologise"]`).
- **`confusables`** *(tùy chọn)*: Các từ dễ nhầm nghĩa (ví dụ `["bridge"]` cho đáp án `"fridge"`) để hệ thống báo **sai nghĩa** thay vì lỗi chính tả.
- **`allowSelfEval`** *(tùy chọn, `true`/`false`)*: Bật `true` cho các câu dịch nghĩa tiếng Việt mở để học sinh có thể tự đối chiếu và tự đánh giá (được đánh dấu riêng trong bảng kết quả).
