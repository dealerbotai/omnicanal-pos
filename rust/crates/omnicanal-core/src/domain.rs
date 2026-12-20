use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error, PartialEq)]
pub enum DomainError {
    #[error("Blindaje de remates: prohibido aplicar descuentos adicionales a productos con is_clearance = 1")]
    ClearanceDiscountForbidden,
    #[error("Peso esperado inválido para cálculo de variación en tenería: {0}")]
    InvalidTanneryExpectedWeight(f64),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum TanneryVarianceOutcome {
    WithinTolerance { variance_pct: f64 },
    VarianceBlocked { variance_pct: f64 },
}

/// Formatea tallas de calzado en medios puntos (ej. "25.5" o "25.50" -> "25½").
pub fn format_footwear_size(size_str: &str) -> String {
    let trimmed = size_str.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if let Ok(num) = trimmed.parse::<f64>() {
        if num.is_finite() {
            let floor = num.floor();
            let frac = (num - floor).abs();
            if (frac - 0.5).abs() < 0.001 {
                return format!("{}½", floor as i64);
            }
            if frac < 0.001 {
                return format!("{}", floor as i64);
            }
        }
    }
    trimmed.to_string()
}

/// Regla innegociable: si `is_clearance` es true, queda estrictamente prohibido aplicar
/// cualquier descuento adicional (monto o porcentaje > 0).
pub fn validate_line_discount(
    is_clearance: bool,
    requested_discount_amount: f64,
    requested_discount_pct: f64,
) -> Result<(), DomainError> {
    if is_clearance && (requested_discount_amount > 0.0001 || requested_discount_pct > 0.0001) {
        return Err(DomainError::ClearanceDiscountForbidden);
    }
    Ok(())
}

/// Regla de tenería (±5%): si el consumo químico real difiere más del 5% respecto a la receta,
/// el lote debe bloquearse en `variance_blocked` hasta autorización gerencial.
pub fn evaluate_tannery_variance(
    expected_kg: f64,
    actual_kg: f64,
) -> Result<TanneryVarianceOutcome, DomainError> {
    if !expected_kg.is_finite() || expected_kg <= 0.0 {
        return Err(DomainError::InvalidTanneryExpectedWeight(expected_kg));
    }
    let rel = (actual_kg - expected_kg).abs() / expected_kg;
    let variance_pct = ((actual_kg - expected_kg) / expected_kg) * 100.0;
    if rel > 0.05 + 1e-9 {
        Ok(TanneryVarianceOutcome::VarianceBlocked { variance_pct })
    } else {
        Ok(TanneryVarianceOutcome::WithinTolerance { variance_pct })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_half_sizes_to_unicode_half() {
        assert_eq!(format_footwear_size("25.5"), "25½");
        assert_eq!(format_footwear_size("25.50"), "25½");
        assert_eq!(format_footwear_size("26"), "26");
        assert_eq!(format_footwear_size("26.0"), "26");
        assert_eq!(format_footwear_size("CH"), "CH");
    }

    #[test]
    fn clearance_forbids_extra_discounts() {
        assert_eq!(validate_line_discount(true, 0.0, 0.0), Ok(()));
        assert_eq!(
            validate_line_discount(true, 10.0, 0.0),
            Err(DomainError::ClearanceDiscountForbidden)
        );
        assert_eq!(
            validate_line_discount(true, 0.0, 5.0),
            Err(DomainError::ClearanceDiscountForbidden)
        );
        assert_eq!(validate_line_discount(false, 50.0, 10.0), Ok(()));
    }

    #[test]
    fn tannery_blocks_over_five_percent() {
        assert_eq!(
            evaluate_tannery_variance(100.0, 105.0),
            Ok(TanneryVarianceOutcome::WithinTolerance { variance_pct: 5.0 })
        );
        assert_eq!(
            evaluate_tannery_variance(100.0, 105.1),
            Ok(TanneryVarianceOutcome::VarianceBlocked {
                variance_pct: 5.099999999999994
            })
        );
        assert_eq!(
            evaluate_tannery_variance(100.0, 94.0),
            Ok(TanneryVarianceOutcome::VarianceBlocked { variance_pct: -6.0 })
        );
    }
}
