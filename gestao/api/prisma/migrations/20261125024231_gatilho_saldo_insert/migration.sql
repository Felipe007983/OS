-- O BEFORE INSERT dispara mesmo quando o INSERT ... ON CONFLICT DO NOTHING encontra a linha existente.
-- Criar a linha de saldo com quantidade zero é inofensivo; qualquer outro valor continua exigindo movimentação.
CREATE OR REPLACE FUNCTION check_balance_matches_movement() RETURNS trigger AS $$
DECLARE last_after numeric;
BEGIN
  IF TG_OP = 'INSERT' AND NEW.quantity = 0 THEN
    RETURN NEW;
  END IF;
  SELECT balance_after INTO last_after FROM stock_movements
   WHERE product_id = NEW.product_id AND location_id = NEW.location_id
   ORDER BY id DESC LIMIT 1;
  IF NEW.quantity <> COALESCE(last_after, 0) THEN
    RAISE EXCEPTION 'Saldo do produto % no local % só pode mudar por movimentação', NEW.product_id, NEW.location_id
      USING ERRCODE = 'P0002';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
