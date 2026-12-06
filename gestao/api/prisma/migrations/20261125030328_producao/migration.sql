-- CreateEnum
CREATE TYPE "ProductionStatus" AS ENUM ('PLANEJADA', 'EM_PRODUCAO', 'CONCLUIDA', 'CANCELADA');

-- CreateEnum
CREATE TYPE "ConsumptionMode" AS ENUM ('NO_ENVIO', 'NA_ENTREGA');

-- CreateTable
CREATE TABLE "boms" (
    "id" SERIAL NOT NULL,
    "product_id" INTEGER NOT NULL,
    "labor_cost" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "notes" TEXT NOT NULL DEFAULT '',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "boms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bom_items" (
    "bom_id" INTEGER NOT NULL,
    "material_id" INTEGER NOT NULL,
    "quantity" DECIMAL(14,4) NOT NULL,
    "loss_percent" DECIMAL(6,2) NOT NULL DEFAULT 0,

    CONSTRAINT "bom_items_pkey" PRIMARY KEY ("bom_id","material_id")
);

-- CreateTable
CREATE TABLE "production_orders" (
    "id" SERIAL NOT NULL,
    "product_id" INTEGER NOT NULL,
    "quantity_planned" DECIMAL(14,3) NOT NULL,
    "status" "ProductionStatus" NOT NULL DEFAULT 'PLANEJADA',
    "consumption_mode" "ConsumptionMode" NOT NULL DEFAULT 'NO_ENVIO',
    "material_location_id" INTEGER NOT NULL,
    "finished_location_id" INTEGER NOT NULL,
    "due_date" TIMESTAMP(3),
    "notes" TEXT NOT NULL DEFAULT '',
    "labor_unit_cost" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "estimated_unit_cost" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "created_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "qty_produced" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "qty_delivered" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "qty_approved" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "qty_rejected" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "external_order_id" TEXT,
    "external_order_number" INTEGER,
    "external_status" TEXT,
    "responsible" TEXT,
    "last_sync_at" TIMESTAMP(3),

    CONSTRAINT "production_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_order_materials" (
    "order_id" INTEGER NOT NULL,
    "material_id" INTEGER NOT NULL,
    "per_unit" DECIMAL(14,4) NOT NULL,
    "required" DECIMAL(14,3) NOT NULL,
    "reserved" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "consumed" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "lost" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "returned" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "unit_cost" DECIMAL(14,4) NOT NULL DEFAULT 0,

    CONSTRAINT "production_order_materials_pkey" PRIMARY KEY ("order_id","material_id")
);

-- CreateTable
CREATE TABLE "production_events" (
    "id" BIGSERIAL NOT NULL,
    "order_id" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "user_id" UUID,
    "dedupe_key" TEXT,
    "data" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "production_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_state" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "integration_state_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "webhook_events" (
    "id" BIGSERIAL NOT NULL,
    "source" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMP(3),
    "error" TEXT,

    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "boms_product_id_key" ON "boms"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "production_orders_external_order_id_key" ON "production_orders"("external_order_id");

-- CreateIndex
CREATE INDEX "production_orders_status_created_at_idx" ON "production_orders"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "production_events_dedupe_key_key" ON "production_events"("dedupe_key");

-- CreateIndex
CREATE INDEX "production_events_order_id_created_at_idx" ON "production_events"("order_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_events_source_event_id_key" ON "webhook_events"("source", "event_id");

-- AddForeignKey
ALTER TABLE "boms" ADD CONSTRAINT "boms_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bom_items" ADD CONSTRAINT "bom_items_bom_id_fkey" FOREIGN KEY ("bom_id") REFERENCES "boms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bom_items" ADD CONSTRAINT "bom_items_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_material_location_id_fkey" FOREIGN KEY ("material_location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_finished_location_id_fkey" FOREIGN KEY ("finished_location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_order_materials" ADD CONSTRAINT "production_order_materials_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "production_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_order_materials" ADD CONSTRAINT "production_order_materials_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_events" ADD CONSTRAINT "production_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "production_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_events" ADD CONSTRAINT "production_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Regras de integridade da produção
ALTER TABLE "bom_items" ADD CONSTRAINT "bom_items_qty_pos" CHECK ("quantity" > 0);
ALTER TABLE "bom_items" ADD CONSTRAINT "bom_items_loss_range" CHECK ("loss_percent" >= 0 AND "loss_percent" < 100);
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_qty_pos" CHECK ("quantity_planned" > 0);
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_progress_nonneg" CHECK ("qty_produced" >= 0 AND "qty_delivered" >= 0 AND "qty_approved" >= 0 AND "qty_rejected" >= 0);
ALTER TABLE "production_order_materials" ADD CONSTRAINT "pom_nonneg" CHECK ("required" >= 0 AND "reserved" >= 0 AND "consumed" >= 0 AND "lost" >= 0 AND "returned" >= 0);

-- Linha do tempo da produção é histórico: não se altera nem se apaga (exceto junto com a ordem)
CREATE TRIGGER production_events_immutable BEFORE UPDATE ON "production_events"
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
