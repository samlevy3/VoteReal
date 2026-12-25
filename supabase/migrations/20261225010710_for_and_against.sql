-- For and against.
-- bill_texts.record_*: the hearing record (DC: committee report sections with testimony and the Mayor's position),
--   stored for the AI step only (bill_texts is service-role only).
-- bills.ai_record: who supported, opposed or had mixed views on the record, plus the executive's position.
--   Every name is checked against the report text before it's stored.
-- bills.ai_tradeoffs: what the bill would do vs. what it would cost or limit, from the bill text. Shown when
--   there's no hearing record. Both are public like the AI summary, and hidden with it (ai_hidden).
alter table public.bill_texts
  add column record_text   text,
  add column record_source text;

alter table public.bills
  add column ai_record    jsonb,
  add column ai_tradeoffs jsonb;
