-- 070_yes_no_default_options.sql — Seçeneksiz yayımlanmış Evet/Hayır sorularına yes/no seçenek satırı.
-- Eski şablon tohumunda yes_no sorusunun seçeneği yoktu; yayında seçenek satırı olmayınca doldurmadan gelen
-- 'yes'/'no' cevabı eşleşmeyip atlanıyordu (raporda "boş geçti"). Yayımlama artık varsayılanı ekliyor (survey-publish.ts).
-- Bu göçten önce atlanmış cevaplar geri gelmez.
-- Yayın kilidi (032, question_options_lock) yalnız bu ekleme için kapatılır; aynı transaction'da geri açılır.
-- Yalnız EKLEME: var olan seçenek ve sorulara dokunulmaz, yayın içeriği anlamca değişmez.
ALTER TABLE survey.question_options DISABLE TRIGGER question_options_lock;

INSERT INTO survey.question_options (question_id, value, label, is_other, sort)
SELECT q.id, v.value, v.label, false, v.sort
FROM survey.questions q
CROSS JOIN (VALUES ('yes', 'Evet', 1), ('no', 'Hayır', 2)) AS v(value, label, sort)
WHERE q.type = 'yes_no'
  AND NOT EXISTS (SELECT 1 FROM survey.question_options o WHERE o.question_id = q.id);

ALTER TABLE survey.question_options ENABLE TRIGGER question_options_lock;
