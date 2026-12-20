use serde_json::Value;
use sha1::{Digest, Sha1};

/// Serializa un JSON con claves de objeto ordenadas lexicográficamente de forma recursiva.
/// Idéntico a `stableJson` en `server/pocketbase/pb_hooks/omnicanal_sync.pb.js` para evitar
/// incrementar `seq` cuando el contenido de una fila no cambió realmente.
pub fn stable_json(val: &Value) -> String {
    match val {
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::String(_) => {
            serde_json::to_string(val).unwrap_or_else(|_| "null".to_string())
        }
        Value::Array(items) => {
            let mut out = String::from("[");
            for (idx, item) in items.iter().enumerate() {
                if idx > 0 {
                    out.push(',');
                }
                out.push_str(&stable_json(item));
            }
            out.push(']');
            out
        }
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            let mut out = String::from("{");
            for (idx, k) in keys.iter().enumerate() {
                if idx > 0 {
                    out.push(',');
                }
                let encoded_key = serde_json::to_string(k).unwrap_or_else(|_| "\"\"".to_string());
                out.push_str(&encoded_key);
                out.push(':');
                if let Some(v) = map.get(*k) {
                    out.push_str(&stable_json(v));
                } else {
                    out.push_str("null");
                }
            }
            out.push('}');
            out
        }
    }
}

/// Convierte un identificador de documento en UUID determinista v5-like basado en SHA-1,
/// exactamente igual a `docIdToUuid` / `hubDocIdToUuid` en el código TypeScript.
pub fn doc_id_to_uuid(doc_id: &str) -> String {
    let mut hasher = Sha1::new();
    hasher.update(format!("omnicanal-v1:{doc_id}").as_bytes());
    let digest = hasher.finalize();
    let hex: String = digest.iter().map(|b| format!("{b:02x}")).collect();
    format!(
        "{}-{}-5{}-8{}-{}",
        &hex[0..8],
        &hex[8..12],
        &hex[13..16],
        &hex[17..20],
        &hex[20..32]
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn stable_json_sorts_nested_keys_deterministically() {
        let a = json!({"z": 1, "a": {"d": true, "b": [2, 1]}});
        let b = json!({"a": {"b": [2, 1], "d": true}, "z": 1});
        assert_eq!(stable_json(&a), stable_json(&b));
        assert_eq!(stable_json(&a), r#"{"a":{"b":[2,1],"d":true},"z":1}"#);
    }

    #[test]
    fn doc_id_to_uuid_matches_v5_nibbles() {
        let uuid = doc_id_to_uuid("eskinboots:product:123");
        assert_eq!(uuid.len(), 36);
        assert_eq!(&uuid[14..15], "5");
        assert_eq!(&uuid[19..20], "8");
        assert_eq!(uuid, doc_id_to_uuid("eskinboots:product:123"));
    }
}
