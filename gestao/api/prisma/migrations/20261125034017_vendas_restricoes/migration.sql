-- Regras de integridade das vendas, garantidas pelo banco (além da validação da API).

ALTER TABLE customers
  ADD CONSTRAINT customers_document_ck CHECK (document IS NULL OR document ~ '^([0-9]{11}|[0-9]{14})$'),
  ADD CONSTRAINT customers_state_ck CHECK (state ~ '^([A-Z]{2})?$'),
  ADD CONSTRAINT customers_city_code_ck CHECK (city_code ~ '^([0-9]{7})?$');

ALTER TABLE sales_orders
  ADD CONSTRAINT sales_orders_values_ck CHECK (discount >= 0 AND freight >= 0 AND items_total >= 0 AND total >= 0),
  ADD CONSTRAINT sales_orders_installments_ck CHECK (
    cardinality(installment_days) BETWEEN 1 AND 24 AND 0 <= ALL (installment_days) AND 3650 >= ALL (installment_days));

ALTER TABLE sales_order_items
  ADD CONSTRAINT sales_order_items_qty_ck CHECK (quantity > 0),
  ADD CONSTRAINT sales_order_items_price_ck CHECK (unit_price >= 0 AND discount >= 0 AND total >= 0),
  ADD CONSTRAINT sales_order_items_reserved_ck CHECK (reserved >= 0 AND reserved <= quantity);

ALTER TABLE sales_order_installments
  ADD CONSTRAINT sales_order_installments_ck CHECK (amount > 0 AND number >= 1);

-- Pedido faturado não muda de conteúdo: só pode ser cancelado. Pedido cancelado não muda mais.
CREATE OR REPLACE FUNCTION sales_orders_guard() RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'CANCELADO' THEN
    RAISE EXCEPTION 'Pedido cancelado não pode ser alterado' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'FATURADO' AND (
       NEW.status NOT IN ('FATURADO', 'CANCELADO')
    OR (NEW.customer_id, NEW.location_id, NEW.discount, NEW.freight, NEW.items_total, NEW.total, NEW.installment_days, NEW.invoiced_at)
       IS DISTINCT FROM (OLD.customer_id, OLD.location_id, OLD.discount, OLD.freight, OLD.items_total, OLD.total, OLD.installment_days, OLD.invoiced_at)) THEN
    RAISE EXCEPTION 'Pedido faturado não pode ser alterado, só cancelado' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER sales_orders_guard BEFORE UPDATE ON sales_orders FOR EACH ROW EXECUTE FUNCTION sales_orders_guard();
CREATE OR REPLACE FUNCTION sales_orders_no_delete() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Pedidos não são apagados; use o cancelamento' USING ERRCODE = 'check_violation';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER sales_orders_no_delete BEFORE DELETE ON sales_orders FOR EACH ROW EXECUTE FUNCTION sales_orders_no_delete();

-- Itens só mudam enquanto o pedido está em rascunho ou aprovado (reserva).
CREATE OR REPLACE FUNCTION sales_order_items_guard() RETURNS trigger AS $$
DECLARE st text;
BEGIN
  SELECT status INTO st FROM sales_orders WHERE id = COALESCE(NEW.order_id, OLD.order_id);
  IF st IN ('FATURADO', 'CANCELADO') THEN
    -- única exceção: zerar a reserva no faturamento/cancelamento, sem mexer no resto
    IF TG_OP = 'UPDATE' AND NEW.reserved = 0
       AND (NEW.product_id, NEW.quantity, NEW.unit_price, NEW.discount, NEW.total, NEW.sku, NEW.description)
           IS NOT DISTINCT FROM (OLD.product_id, OLD.quantity, OLD.unit_price, OLD.discount, OLD.total, OLD.sku, OLD.description) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Itens de pedido % não podem ser alterados', lower(st) USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;
CREATE TRIGGER sales_order_items_guard BEFORE INSERT OR UPDATE OR DELETE ON sales_order_items FOR EACH ROW EXECUTE FUNCTION sales_order_items_guard();

-- Parcelas geradas no faturamento são definitivas.
CREATE OR REPLACE FUNCTION sales_order_installments_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Parcelas faturadas não podem ser alteradas nem apagadas' USING ERRCODE = 'check_violation';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER sales_order_installments_immutable BEFORE UPDATE OR DELETE ON sales_order_installments FOR EACH ROW EXECUTE FUNCTION sales_order_installments_immutable();
