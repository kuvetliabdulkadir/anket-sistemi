-- 086_answers_once_comment.sql — K10: liste (repeat_list) ve çok alanlı metin (multi_text) sorusu
-- aynı soruya birden çok yorum satırı yazar; eski tekillik (yanıt, soru, satır, seçenek) ikinci
-- satırı reddediyor, kişi anketi gönderemiyordu. Yorum kimliği de anahtara girer: her yorum ayrı
-- satırdır; seçenek / ölçek / matris cevaplarında (yorumsuz) tekillik aynen korunur.

DROP INDEX resp.answers_once_uq;
CREATE UNIQUE INDEX answers_once_uq ON resp.answers
  (response_id, question_id, COALESCE(row_id, 0), COALESCE(option_id, 0), COALESCE(comment_id, 0));
