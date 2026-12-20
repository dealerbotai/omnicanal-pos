use rand::RngCore;
use scrypt::{scrypt, Params};

const KEY_LENGTH: usize = 64;
const SCRYPT_N: u32 = 16384; // 2^14 -> log_n = 14
const SCRYPT_R: u32 = 8;
const SCRYPT_P: u32 = 1;

fn n_to_log2(n: u32) -> Option<u8> {
    if n == 0 || !n.is_power_of_two() {
        return None;
    }
    Some(n.trailing_zeros() as u8)
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// Genera un hash `scrypt` 100% compatible con `src/main/security/passwords.ts`:
/// Node pasa el string hexadecimal de 32 chars como `salt` UTF-8 a `scryptSync`.
pub fn hash_password(plain: &str) -> String {
    let mut salt_bytes = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut salt_bytes);
    let salt_hex = hex::encode(salt_bytes);
    let params = Params::new(14, SCRYPT_R, SCRYPT_P, KEY_LENGTH).expect("valid scrypt params");
    let mut out = [0u8; KEY_LENGTH];
    scrypt(plain.as_bytes(), salt_hex.as_bytes(), &params, &mut out).expect("scrypt derive");
    format!(
        "scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${salt_hex}${}",
        hex::encode(out)
    )
}

pub fn verify_password(plain: &str, stored: &str) -> bool {
    let parts: Vec<&str> = stored.trim().split('$').collect();
    if parts.len() != 6 || parts[0] != "scrypt" {
        return false;
    }
    let Ok(n_val) = parts[1].parse::<u32>() else {
        return false;
    };
    let Some(log_n) = n_to_log2(n_val) else {
        return false;
    };
    let Ok(r_val) = parts[2].parse::<u32>() else {
        return false;
    };
    let Ok(p_val) = parts[3].parse::<u32>() else {
        return false;
    };
    let salt_str = parts[4];
    let hash_hex = parts[5];
    if salt_str.is_empty() || hash_hex.is_empty() {
        return false;
    }
    let Ok(expected) = hex::decode(hash_hex) else {
        return false;
    };
    if expected.len() != KEY_LENGTH {
        return false;
    }
    let Ok(params) = Params::new(log_n, r_val, p_val, KEY_LENGTH) else {
        return false;
    };
    let mut actual = [0u8; KEY_LENGTH];
    if scrypt(plain.as_bytes(), salt_str.as_bytes(), &params, &mut actual).is_err() {
        return false;
    }
    constant_time_eq(&expected, &actual)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verifies_node_scrypt_vector_exact() {
        // Vector real generado con Node.js crypto.scryptSync('admin123', '00112233445566778899aabbccddeeff', 64, { N: 16384, r: 8, p: 1 })
        let node_hash = "scrypt$16384$8$1$00112233445566778899aabbccddeeff$f33984f56f35ec026923f926b3110174c78bc32521bcb7811c08d90a582281af7ce63906919cb55dba8d2d6e1eb4334e2a25220419c921115c5240ea57caad28";
        assert!(verify_password("admin123", node_hash));
        assert!(!verify_password("wrong", node_hash));
    }

    #[test]
    fn roundtrip_hash_and_verify() {
        let hashed = hash_password("omnipass321");
        assert!(verify_password("omnipass321", &hashed));
        assert!(!verify_password("admin123", &hashed));
    }
}
