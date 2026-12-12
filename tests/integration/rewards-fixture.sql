CREATE TABLE quotes(id serial,code text primary key,email text,created_at timestamptz,delivered_at timestamptz,
  valid_until date,status text default 'sent',discount_kind text,discount_value numeric default 0,discount_note text,items jsonb default '[{"line_total":500}]',
  subtotal numeric default 500, total numeric default 500, tax numeric default 0, deposit numeric, paid_amount numeric default 0,
  promo_code text,promo_business_id integer, cancelled_at timestamptz,rush_pct numeric);
  CREATE TABLE quote_payments(quote_code text,kind text,ext_ref text,amount numeric);
  CREATE TABLE stripe_disputes(quote_code text,status text,order_ref text);
