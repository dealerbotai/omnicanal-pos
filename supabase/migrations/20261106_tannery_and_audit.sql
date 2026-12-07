-- ============================================================================
-- OMNICANAL ERP - MÓDULO DE TENERÍA, RENDIMIENTO DE PIEL Y AUDITORÍA DETALLADA
-- Base de Datos Cloud: Supabase (PostgreSQL 15+)
-- Compatible con RLS (Row Level Security), Multi-Tenant y Replicación Offline-First
-- ============================================================================

-- 1. CATÁLOGO DE QUÍMICOS, SALES, CURTIENTES Y ACABADOS
CREATE TABLE IF NOT EXISTS public.tannery_chemicals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  code VARCHAR(50) NOT NULL,
  name VARCHAR(150) NOT NULL,
  category VARCHAR(50) NOT NULL DEFAULT 'curtiente_cromo' CHECK (
    category IN (
      'sal_conservacion',
      'cal_pelambre',
      'desencalante_rendido',
      'acido_piquel',
      'curtiente_cromo',
      'recurtiente_vegetal',
      'engrasante',
      'anilina_colorante',
      'acabado_laca',
      'otro'
    )
  ),
  unit VARCHAR(20) NOT NULL DEFAULT 'kg' CHECK (unit IN ('kg', 'litro')),
  stock_on_hand NUMERIC(14, 3) NOT NULL DEFAULT 0 CHECK (stock_on_hand >= 0),
  min_stock NUMERIC(14, 3) NOT NULL DEFAULT 50 CHECK (min_stock >= 0),
  unit_cost NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  supplier_name VARCHAR(150),
  safety_sheet TEXT,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  version INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT uq_tannery_chemicals_tenant_code UNIQUE (tenant_id, code)
);

CREATE INDEX IF NOT EXISTS idx_tannery_chemicals_tenant_cat ON public.tannery_chemicals(tenant_id, category, is_active);

-- 2. RECETAS MAESTRAS DE CURTIDO Y ACABADO (% Panadero sobre Kg de Piel)
CREATE TABLE IF NOT EXISTS public.tannery_recipes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  code VARCHAR(50) NOT NULL,
  name VARCHAR(150) NOT NULL,
  process_stage VARCHAR(50) NOT NULL DEFAULT 'proceso_completo' CHECK (
    process_stage IN (
      'ribera_pelambre',
      'piquel_curtido',
      'recurtido_tenido_engrase',
      'acabado',
      'proceso_completo'
    )
  ),
  raw_type VARCHAR(50) NOT NULL DEFAULT 'wet_blue' CHECK (
    raw_type IN ('piel_cruda_salada', 'piel_fresca', 'wet_blue', 'crust')
  ),
  target_leather_type VARCHAR(100) NOT NULL DEFAULT 'Crazy Horse',
  target_calibre_mm VARCHAR(50) NOT NULL DEFAULT '1.8 - 2.0 mm',
  expected_yield_dm2_per_kg NUMERIC(8, 2) NOT NULL DEFAULT 16.50 CHECK (expected_yield_dm2_per_kg > 0),
  max_variance_pct NUMERIC(5, 2) NOT NULL DEFAULT 5.00 CHECK (max_variance_pct >= 0),
  estimated_labor_cost_per_kg NUMERIC(10, 2) NOT NULL DEFAULT 4.50,
  estimated_overhead_per_kg NUMERIC(10, 2) NOT NULL DEFAULT 2.00,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  version INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT uq_tannery_recipes_tenant_code UNIQUE (tenant_id, code)
);

CREATE INDEX IF NOT EXISTS idx_tannery_recipes_tenant ON public.tannery_recipes(tenant_id, is_active);

-- 3. INGREDIENTES / FORMULACIÓN POR ETAPA EN LA RECETA MAESTRA
CREATE TABLE IF NOT EXISTS public.tannery_recipe_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  recipe_id UUID NOT NULL REFERENCES public.tannery_recipes(id) ON DELETE CASCADE,
  chemical_id UUID NOT NULL REFERENCES public.tannery_chemicals(id) ON DELETE RESTRICT,
  chemical_code VARCHAR(50) NOT NULL,
  chemical_name VARCHAR(150) NOT NULL,
  stage_order INTEGER NOT NULL DEFAULT 1,
  stage_name VARCHAR(100) NOT NULL DEFAULT 'Recurtido y Engrase',
  percentage_on_hide_weight NUMERIC(6, 3) NOT NULL CHECK (percentage_on_hide_weight > 0),
  temperature_c NUMERIC(5, 1) DEFAULT 40.0,
  duration_minutes INTEGER DEFAULT 60,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_tannery_recipe_items_recipe ON public.tannery_recipe_items(recipe_id, stage_order);

-- 4. LOTES Y TAMBORES DE PRODUCCIÓN (Entrada Kg -> Costos de Conversión -> dm2)
CREATE TABLE IF NOT EXISTS public.tannery_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  batch_folio VARCHAR(50) NOT NULL,
  raw_type VARCHAR(50) NOT NULL DEFAULT 'wet_blue' CHECK (
    raw_type IN ('piel_cruda_salada', 'piel_fresca', 'wet_blue', 'crust')
  ),
  supplier_name VARCHAR(150) NOT NULL,
  origin_rastro VARCHAR(150),
  hides_count INTEGER NOT NULL DEFAULT 50 CHECK (hides_count > 0),
  input_weight_kg NUMERIC(12, 3) NOT NULL CHECK (input_weight_kg > 0),
  raw_cost_per_kg NUMERIC(12, 4) NOT NULL DEFAULT 0 CHECK (raw_cost_per_kg >= 0),
  raw_total_cost NUMERIC(14, 2) NOT NULL DEFAULT 0,
  recipe_id UUID REFERENCES public.tannery_recipes(id) ON DELETE SET NULL,
  recipe_code VARCHAR(50),
  recipe_name VARCHAR(150),
  drum_code VARCHAR(50) NOT NULL DEFAULT 'TAMBOR-01',
  target_color VARCHAR(100) DEFAULT 'Tabaco Crazy',
  target_calibre_mm VARCHAR(50) DEFAULT '1.8 - 2.0 mm',
  target_finish VARCHAR(100) DEFAULT 'Crazy Horse',
  current_stage VARCHAR(50) NOT NULL DEFAULT 'recepcion_crudo' CHECK (
    current_stage IN (
      'recepcion_crudo',
      'ribera_pelambre',
      'piquel_curtido',
      'escurrido_dividido_rebajado',
      'recurtido_tenido_engrase',
      'secado_ablandado',
      'acabado_medicion',
      'bloqueado_variacion',
      'terminado_liberado'
    )
  ),
  status VARCHAR(30) NOT NULL DEFAULT 'in_progress' CHECK (
    status IN ('in_progress', 'blocked_variance', 'completed', 'cancelled')
  ),
  theoretical_chemicals_cost NUMERIC(14, 2) NOT NULL DEFAULT 0,
  actual_chemicals_cost NUMERIC(14, 2) NOT NULL DEFAULT 0,
  labor_cost NUMERIC(14, 2) NOT NULL DEFAULT 0,
  overhead_cost NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_batch_cost NUMERIC(14, 2) NOT NULL DEFAULT 0,
  expected_yield_dm2_per_kg NUMERIC(8, 2) NOT NULL DEFAULT 16.50,
  expected_output_dm2 NUMERIC(14, 2) NOT NULL DEFAULT 0,
  actual_output_dm2 NUMERIC(14, 2) NOT NULL DEFAULT 0,
  yield_dm2_per_kg NUMERIC(8, 2) NOT NULL DEFAULT 0,
  yield_efficiency_pct NUMERIC(6, 2) NOT NULL DEFAULT 100.00,
  merma_dm2 NUMERIC(14, 2) NOT NULL DEFAULT 0,
  merma_pct NUMERIC(6, 2) NOT NULL DEFAULT 0,
  unit_cost_per_dm2 NUMERIC(10, 4) NOT NULL DEFAULT 0,
  has_variance_alert BOOLEAN NOT NULL DEFAULT false,
  started_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  completed_at TIMESTAMPTZ,
  notes TEXT,
  created_by VARCHAR(100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  version INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT uq_tannery_batches_tenant_folio UNIQUE (tenant_id, batch_folio)
);

CREATE INDEX IF NOT EXISTS idx_tannery_batches_tenant_status ON public.tannery_batches(tenant_id, status, started_at DESC);

-- 5. CONSUMO DE QUÍMICOS TEÓRICO VS REAL (Control de Variación y Bloqueo Administrativo)
CREATE TABLE IF NOT EXISTS public.tannery_batch_consumptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  batch_id UUID NOT NULL REFERENCES public.tannery_batches(id) ON DELETE CASCADE,
  chemical_id UUID NOT NULL REFERENCES public.tannery_chemicals(id) ON DELETE RESTRICT,
  chemical_code VARCHAR(50) NOT NULL,
  chemical_name VARCHAR(150) NOT NULL,
  stage_name VARCHAR(100) NOT NULL DEFAULT 'Recurtido y Engrase',
  unit VARCHAR(20) NOT NULL DEFAULT 'kg',
  recipe_percentage NUMERIC(6, 3) NOT NULL DEFAULT 0,
  theoretical_qty_kg NUMERIC(12, 3) NOT NULL DEFAULT 0,
  actual_qty_kg NUMERIC(12, 3) NOT NULL DEFAULT 0,
  variance_kg NUMERIC(12, 3) NOT NULL DEFAULT 0,
  variance_pct NUMERIC(6, 2) NOT NULL DEFAULT 0,
  max_allowed_variance_pct NUMERIC(5, 2) NOT NULL DEFAULT 5.00,
  unit_cost NUMERIC(14, 4) NOT NULL DEFAULT 0,
  theoretical_cost NUMERIC(14, 2) NOT NULL DEFAULT 0,
  actual_cost NUMERIC(14, 2) NOT NULL DEFAULT 0,
  requires_approval BOOLEAN NOT NULL DEFAULT false,
  approval_status VARCHAR(30) NOT NULL DEFAULT 'auto_approved' CHECK (
    approval_status IN ('auto_approved', 'pending_supabase_approval', 'approved_remote', 'rejected')
  ),
  approved_by VARCHAR(100),
  approved_at TIMESTAMPTZ,
  approval_signature VARCHAR(100),
  justification TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  version INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_tannery_consumptions_batch ON public.tannery_batch_consumptions(batch_id);
CREATE INDEX IF NOT EXISTS idx_tannery_consumptions_tenant_approval ON public.tannery_batch_consumptions(tenant_id, approval_status);

-- 6. MEDICIÓN Y SALIDAS DE PIEL EN dm2 (Clasificación e Integración con Corte de Calzado)
CREATE TABLE IF NOT EXISTS public.tannery_outputs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  batch_id UUID NOT NULL REFERENCES public.tannery_batches(id) ON DELETE CASCADE,
  batch_folio VARCHAR(50) NOT NULL,
  output_folio VARCHAR(50) NOT NULL,
  leather_sku VARCHAR(60) NOT NULL,
  leather_name VARCHAR(150) NOT NULL,
  calibre_mm VARCHAR(50) NOT NULL DEFAULT '1.8 - 2.0 mm',
  color VARCHAR(100) NOT NULL,
  finish_type VARCHAR(100) NOT NULL DEFAULT 'Crazy Horse',
  quality_grade VARCHAR(30) NOT NULL DEFAULT 'primera' CHECK (
    quality_grade IN ('primera', 'segunda', 'tercera', 'retazo')
  ),
  hides_count INTEGER NOT NULL DEFAULT 1,
  output_dm2 NUMERIC(12, 2) NOT NULL CHECK (output_dm2 > 0),
  allocated_cost_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  unit_cost_per_dm2 NUMERIC(10, 4) NOT NULL DEFAULT 0,
  production_material_id UUID,
  synced_to_footwear_warehouse BOOLEAN NOT NULL DEFAULT true,
  available_dm2 NUMERIC(12, 2) NOT NULL DEFAULT 0,
  consumed_by_cutting_dm2 NUMERIC(12, 2) NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  version INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT uq_tannery_outputs_tenant_folio UNIQUE (tenant_id, output_folio)
);

CREATE INDEX IF NOT EXISTS idx_tannery_outputs_tenant ON public.tannery_outputs(tenant_id, quality_grade, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tannery_outputs_batch ON public.tannery_outputs(batch_id);

-- 7. AUDITORÍA DETALLADA DEL SISTEMA (System Audit Logs)
CREATE TABLE IF NOT EXISTS public.system_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  user_id UUID,
  username VARCHAR(100) NOT NULL,
  user_role VARCHAR(50) NOT NULL,
  action VARCHAR(100) NOT NULL,
  module VARCHAR(60) NOT NULL,
  severity VARCHAR(20) NOT NULL DEFAULT 'INFO' CHECK (severity IN ('INFO', 'WARN', 'SECURITY', 'ERROR')),
  entity_type VARCHAR(60),
  entity_id VARCHAR(100),
  description TEXT NOT NULL,
  details_json JSONB,
  ip_address VARCHAR(45),
  status VARCHAR(20) NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'failed', 'blocked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_system_audit_logs_tenant ON public.system_audit_logs(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_system_audit_logs_module ON public.system_audit_logs(tenant_id, module, severity);
CREATE INDEX IF NOT EXISTS idx_system_audit_logs_user ON public.system_audit_logs(tenant_id, username);

-- ============================================================================
-- VISTAS ANALÍTICAS PARA EL DASHBOARD GERENCIAL REMOTO EN SUPABASE
-- ============================================================================

-- Vista 1: Inventario de Tenería en Proceso (WIP) y Terminado
CREATE OR REPLACE VIEW public.view_tannery_wip_and_finished AS
SELECT
  b.tenant_id,
  t.name AS tenant_name,
  b.id AS batch_id,
  b.batch_folio,
  b.drum_code,
  b.raw_type,
  b.hides_count,
  b.input_weight_kg,
  b.current_stage,
  b.status,
  b.raw_total_cost,
  b.actual_chemicals_cost,
  b.labor_cost,
  b.overhead_cost,
  b.total_batch_cost,
  b.actual_output_dm2,
  b.yield_dm2_per_kg,
  b.unit_cost_per_dm2,
  COALESCE(SUM(o.available_dm2), 0) AS inventory_available_dm2,
  COALESCE(SUM(o.consumed_by_cutting_dm2), 0) AS inventory_consumed_by_cutting_dm2,
  b.started_at,
  b.completed_at
FROM public.tannery_batches b
JOIN public.tenants t ON t.id = b.tenant_id
LEFT JOIN public.tannery_outputs o ON o.batch_id = b.id
GROUP BY b.tenant_id, t.name, b.id, b.batch_folio, b.drum_code, b.raw_type, b.hides_count,
         b.input_weight_kg, b.current_stage, b.status, b.raw_total_cost, b.actual_chemicals_cost,
         b.labor_cost, b.overhead_cost, b.total_batch_cost, b.actual_output_dm2, b.yield_dm2_per_kg,
         b.unit_cost_per_dm2, b.started_at, b.completed_at;

-- Vista 2: Gasto en Insumos Químicos y Variación por Período
CREATE OR REPLACE VIEW public.view_tannery_chemical_expenses AS
SELECT
  c.tenant_id,
  c.chemical_id,
  c.chemical_code,
  c.chemical_name,
  c.unit,
  DATE_TRUNC('month', c.created_at) AS period_month,
  COUNT(DISTINCT c.batch_id) AS batches_processed,
  SUM(c.theoretical_qty_kg) AS total_theoretical_kg,
  SUM(c.actual_qty_kg) AS total_actual_kg,
  SUM(c.variance_kg) AS total_variance_kg,
  ROUND(
    CASE WHEN SUM(c.theoretical_qty_kg) > 0
      THEN ((SUM(c.actual_qty_kg) - SUM(c.theoretical_qty_kg)) / SUM(c.theoretical_qty_kg) * 100.0)
      ELSE 0
    END, 2
  ) AS net_variance_pct,
  SUM(c.theoretical_cost) AS total_theoretical_cost,
  SUM(c.actual_cost) AS total_actual_cost,
  SUM(c.actual_cost - c.theoretical_cost) AS cost_overrun,
  COUNT(CASE WHEN c.requires_approval THEN 1 END) AS alerts_count,
  COUNT(CASE WHEN c.approval_status = 'pending_supabase_approval' THEN 1 END) AS pending_approvals
FROM public.tannery_batch_consumptions c
GROUP BY c.tenant_id, c.chemical_id, c.chemical_code, c.chemical_name, c.unit, DATE_TRUNC('month', c.created_at);

-- Vista 3: Rendimiento de Piel, Mermas y Alertas Gerenciales
CREATE OR REPLACE VIEW public.view_tannery_yield_and_shrinkage_alerts AS
SELECT
  b.tenant_id,
  b.id AS batch_id,
  b.batch_folio,
  b.supplier_name,
  b.raw_type,
  b.input_weight_kg,
  b.expected_yield_dm2_per_kg,
  b.expected_output_dm2,
  b.actual_output_dm2,
  b.yield_dm2_per_kg,
  b.yield_efficiency_pct,
  b.merma_dm2,
  b.merma_pct,
  b.unit_cost_per_dm2,
  b.has_variance_alert,
  CASE
    WHEN b.status = 'blocked_variance' THEN 'CRÍTICO: Lote bloqueado por sobreconsumo de químicos'
    WHEN b.merma_pct > 10.0 THEN 'ALERTA: Merma elevada superior al 10%'
    WHEN b.yield_efficiency_pct < 90.0 THEN 'PRECAUCIÓN: Rendimiento inferior al 90% del estándar'
    ELSE 'ÓPTIMO: Dentro de parámetros normales'
  END AS yield_diagnostic,
  b.started_at,
  b.completed_at
FROM public.tannery_batches b
WHERE b.status IN ('completed', 'blocked_variance');

-- Vista 4: Dashboard Ejecutivo Consolidado Multi-Empresa (Admin / Superadmin)
CREATE OR REPLACE VIEW public.view_multi_tenant_executive_summary AS
SELECT
  t.id AS tenant_id,
  t.slug,
  t.name AS company_name,
  t.plan,
  t.license_status,
  t.license_expires_at,
  (SELECT COUNT(*) FROM public.users u WHERE u.tenant_id = t.id AND u.is_active = true) AS active_users,
  (SELECT COUNT(*) FROM public.hr_employees e WHERE e.tenant_id = t.id AND e.status = 'active') AS active_employees,
  (SELECT COUNT(*) FROM public.tannery_batches tb WHERE tb.tenant_id = t.id AND tb.status = 'in_progress') AS tannery_batches_in_progress,
  (SELECT COUNT(*) FROM public.tannery_batch_consumptions tc WHERE tc.tenant_id = t.id AND tc.approval_status = 'pending_supabase_approval') AS pending_chemical_approvals,
  (SELECT COALESCE(SUM(o.available_dm2), 0) FROM public.tannery_outputs o WHERE o.tenant_id = t.id) AS leather_stock_dm2,
  (SELECT COUNT(*) FROM public.production_orders po WHERE po.tenant_id = t.id AND po.status IN ('pending', 'scheduled', 'in_production')) AS active_footwear_orders,
  (SELECT COALESCE(SUM(s.total_amount), 0) FROM public.sales s WHERE s.tenant_id = t.id AND s.status = 'paid' AND s.created_at >= CURRENT_DATE) AS sales_today,
  (SELECT COUNT(*) FROM public.system_audit_logs al WHERE al.tenant_id = t.id AND al.severity IN ('WARN', 'SECURITY', 'ERROR') AND al.created_at >= CURRENT_DATE) AS security_alerts_today
FROM public.tenants t;

-- ============================================================================
-- FUNCIONES PROCEDURALES EN POSTGRESQL (Cálculo de Costo, Rendimiento y Desbloqueo)
-- ============================================================================

-- Función 1: Recalcular costo total y unitario por dm2 de un lote
CREATE OR REPLACE FUNCTION public.fn_calculate_tannery_batch_cost(p_batch_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_batch public.tannery_batches%ROWTYPE;
  v_actual_chem NUMERIC(14, 2);
  v_theo_chem NUMERIC(14, 2);
  v_total_cost NUMERIC(14, 2);
  v_unit_cost_dm2 NUMERIC(10, 4) := 0;
BEGIN
  SELECT * INTO v_batch FROM public.tannery_batches WHERE id = p_batch_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lote % no encontrado', p_batch_id;
  END IF;

  SELECT
    COALESCE(SUM(actual_cost), 0),
    COALESCE(SUM(theoretical_cost), 0)
  INTO v_actual_chem, v_theo_chem
  FROM public.tannery_batch_consumptions
  WHERE batch_id = p_batch_id;

  v_total_cost := v_batch.raw_total_cost + v_actual_chem + v_batch.labor_cost + v_batch.overhead_cost;

  IF v_batch.actual_output_dm2 > 0 THEN
    v_unit_cost_dm2 := ROUND(v_total_cost / v_batch.actual_output_dm2, 4);
  END IF;

  UPDATE public.tannery_batches
  SET
    theoretical_chemicals_cost = v_theo_chem,
    actual_chemicals_cost = v_actual_chem,
    total_batch_cost = v_total_cost,
    unit_cost_per_dm2 = v_unit_cost_dm2,
    updated_at = timezone('utc'::text, now())
  WHERE id = p_batch_id;

  RETURN jsonb_build_object(
    'batch_id', p_batch_id,
    'raw_total_cost', v_batch.raw_total_cost,
    'actual_chemicals_cost', v_actual_chem,
    'total_batch_cost', v_total_cost,
    'actual_output_dm2', v_batch.actual_output_dm2,
    'unit_cost_per_dm2', v_unit_cost_dm2
  );
END;
$$;

-- Función 2: Autorización Remota en Supabase de Sobrecostos/Variación de Químicos
CREATE OR REPLACE FUNCTION public.fn_approve_remote_chemical_variance(
  p_consumption_id UUID,
  p_approved_by VARCHAR(100),
  p_justification TEXT,
  p_signature VARCHAR(100)
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_batch_id UUID;
  v_remaining_pending INTEGER;
BEGIN
  UPDATE public.tannery_batch_consumptions
  SET
    approval_status = 'approved_remote',
    approved_by = p_approved_by,
    approved_at = timezone('utc'::text, now()),
    approval_signature = p_signature,
    justification = p_justification,
    updated_at = timezone('utc'::text, now())
  WHERE id = p_consumption_id
  RETURNING batch_id INTO v_batch_id;

  IF v_batch_id IS NULL THEN
    RAISE EXCEPTION 'Registro de consumo % no encontrado', p_consumption_id;
  END IF;

  -- Comprobar si quedan más consumos pendientes de aprobación en el lote
  SELECT COUNT(*) INTO v_remaining_pending
  FROM public.tannery_batch_consumptions
  WHERE batch_id = v_batch_id AND approval_status = 'pending_supabase_approval';

  IF v_remaining_pending = 0 THEN
    UPDATE public.tannery_batches
    SET
      status = 'in_progress',
      current_stage = 'acabado_medicion',
      has_variance_alert = false,
      updated_at = timezone('utc'::text, now())
    WHERE id = v_batch_id AND status = 'blocked_variance';
  END IF;

  RETURN jsonb_build_object(
    'consumption_id', p_consumption_id,
    'batch_id', v_batch_id,
    'remaining_pending', v_remaining_pending,
    'status', 'approved_remote'
  );
END;
$$;
