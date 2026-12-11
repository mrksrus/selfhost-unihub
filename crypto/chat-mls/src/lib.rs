//! The MLS calls Chat makes, over OpenMLS, for the page (wasm-bindgen).
//!
//! A device's whole state lives in OpenMLS's in-memory store. The page keeps
//! it: `changes()` hands out the entries an operation wrote or deleted, and a
//! fresh `Device` gets them back with `put()`. A group never changes after it
//! is made, so there are no commits to send or merge.
//!
//! Two suites: groups made before keep the classic one (1); new groups may use
//! the hybrid post-quantum one (0x0052). A device has one identity per suite;
//! the hybrid one is added the first time it is needed.
//!
//! Beside the device, X-Wing key encapsulation without any state: `kem_key`,
//! `kem_seal_to` and `kem_open`.
//!
//! Errors reach the page as thrown strings "<kind>: <detail>" (src/lib/chat/mls.ts):
//! `refused` for a message, Welcome or key package from elsewhere that is
//! malformed or fails its checks, `unknown-group`, `no-identity`, and `failed`
//! for anything else.

use std::collections::HashMap;

use openmls::prelude::*;
use openmls_basic_credential::SignatureKeyPair;
use openmls_rust_crypto::OpenMlsRustCrypto;
use openmls_traits::OpenMlsProvider;
use tls_codec::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;
use x_wing::{Decapsulate, Decapsulator, Encapsulate, Generate, KeyExport};

const CLASSIC: Ciphersuite = Ciphersuite::MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519;
const HYBRID: Ciphersuite = Ciphersuite::MLS_128_MLKEM768X25519_CHACHA20POLY1305_SHA384_MLDSA44;
// Our own entries beside OpenMLS's, one per suite: the signature public key, then the credential identity.
const CLASSIC_IDENTITY: &[u8] = b"unihub/identity";
const HYBRID_IDENTITY: &[u8] = b"unihub/identity/0052";

// Every message is padded to a multiple of this, so its length says little about the text.
const PADDING: usize = 256;

// Strings, not JsError: a JsError cannot be made outside the browser, where the tests run.
type Result<T> = std::result::Result<T, String>;

fn refused(error: impl std::fmt::Display) -> String {
    format!("refused: {error}")
}

fn fail(error: impl std::fmt::Display) -> String {
    format!("failed: {error}")
}

fn suite(code: u16) -> Result<Ciphersuite> {
    [CLASSIC, HYBRID].into_iter().find(|suite| *suite as u16 == code).ok_or_else(|| fail(format!("unknown suite {code}")))
}

/// One storage entry an operation changed; no value means it was deleted.
#[wasm_bindgen(getter_with_clone)]
pub struct Entry {
    pub key: Vec<u8>,
    pub value: Option<Vec<u8>>,
}

/// An X-Wing key pair: the 32-byte secret and the 1,216-byte public key.
#[wasm_bindgen(getter_with_clone)]
pub struct KemKey {
    pub secret: Vec<u8>,
    pub public: Vec<u8>,
}

/// An X-Wing encapsulation: the 1,120-byte ciphertext and the 32-byte shared secret it carries.
#[wasm_bindgen(getter_with_clone)]
pub struct KemSeal {
    pub ciphertext: Vec<u8>,
    pub shared: Vec<u8>,
}

/// A new X-Wing key pair.
#[wasm_bindgen]
pub fn kem_key() -> KemKey {
    let key = x_wing::DecapsulationKey::generate();
    KemKey { secret: key.as_bytes().to_vec(), public: key.encapsulation_key().to_bytes().to_vec() }
}

/// A new shared secret for the holder of the X-Wing public key `public`.
#[wasm_bindgen]
pub fn kem_seal_to(public: &[u8]) -> Result<KemSeal> {
    let public = x_wing::EncapsulationKey::try_from(public).map_err(|_| refused("not an X-Wing public key"))?;
    let (ciphertext, shared) = public.encapsulate();
    Ok(KemSeal { ciphertext: ciphertext.to_vec(), shared: shared.to_vec() })
}

/// The shared secrets of concatenated X-Wing ciphertexts, concatenated. The
/// library expands the secret key again for each ciphertext (about 2 ms each).
/// A wrong key or a changed ciphertext gives another secret, not an error
/// (X-Wing's implicit rejection).
#[wasm_bindgen]
pub fn kem_open(secret: &[u8], ciphertexts: &[u8]) -> Result<Vec<u8>> {
    let secret: [u8; 32] = secret.try_into().map_err(|_| refused("not an X-Wing secret key"))?;
    if ciphertexts.len() % x_wing::CIPHERTEXT_SIZE != 0 {
        return Err(refused("not X-Wing ciphertexts"));
    }
    let key = x_wing::DecapsulationKey::from(secret);
    Ok(ciphertexts
        .chunks(x_wing::CIPHERTEXT_SIZE)
        .flat_map(|ciphertext| key.decapsulate(ciphertext.try_into().expect("ciphertext size")))
        .collect())
}

#[wasm_bindgen]
pub struct Device {
    provider: OpenMlsRustCrypto,
    // The entries as the page last received them, to tell what changed since.
    saved: HashMap<Vec<u8>, Vec<u8>>,
}

#[wasm_bindgen]
impl Device {
    /// An empty device, to be filled with `put()` from stored entries.
    #[wasm_bindgen(constructor)]
    pub fn new() -> Device {
        Device { provider: OpenMlsRustCrypto::default(), saved: HashMap::new() }
    }

    /// A device with a new signature key; `name` is its credential's identity.
    pub fn create(name: &[u8]) -> Result<Device> {
        let device = Device::new();
        device.new_identity(CLASSIC, name)?;
        Ok(device)
    }

    /// Puts back one entry that `changes()` handed out earlier.
    pub fn put(&mut self, key: &[u8], value: &[u8]) {
        self.values().insert(key.to_vec(), value.to_vec());
        self.saved.insert(key.to_vec(), value.to_vec());
    }

    /// The entries written or deleted since the last call (or since `put`).
    pub fn changes(&mut self) -> Vec<Entry> {
        let now = self.values().clone();
        let mut changed: Vec<Entry> = now
            .iter()
            .filter(|(key, value)| self.saved.get(*key) != Some(*value))
            .map(|(key, value)| Entry { key: key.clone(), value: Some(value.clone()) })
            .collect();
        changed.extend(self.saved.keys().filter(|key| !now.contains_key(*key)).map(|key| Entry { key: key.clone(), value: None }));
        self.saved = now;
        changed
    }

    /// A new key package (TLS-encoded) of `suite`, for someone to put this device
    /// into a group. A last-resort package stays usable after a group used it.
    pub fn key_package(&mut self, last_resort: bool, suite: u16) -> Result<Vec<u8>> {
        let suite = self::suite(suite)?;
        let (signer, credential) = self.identity(suite)?;
        // The server's device list decides which devices are valid; an expiry would only
        // make a device that was away for months, or whose clock is off, impossible to add.
        let mut builder = KeyPackage::builder().key_package_lifetime(Lifetime::init(0, u64::MAX));
        if last_resort {
            let capabilities = Capabilities::new(None, None, Some(&[ExtensionType::LastResort]), None, None);
            builder = builder.mark_as_last_resort().leaf_node_capabilities(capabilities);
        }
        let bundle = builder.build(suite, &self.provider, &signer, credential).map_err(fail)?;
        bundle.key_package().tls_serialize_detached().map_err(fail)
    }

    /// Makes group `group_id` of `suite` with this device and the devices of the
    /// concatenated key packages, and returns the one Welcome for all of them.
    pub fn create_group(&mut self, group_id: &[u8], key_packages: &[u8], suite: u16) -> Result<Vec<u8>> {
        let suite = self::suite(suite)?;
        let (signer, credential) = self.identity(suite)?;
        let mut members = Vec::new();
        let mut rest = key_packages;
        while !rest.is_empty() {
            let package = KeyPackageIn::tls_deserialize(&mut rest).map_err(refused)?;
            let package = package.validate(self.provider.crypto(), ProtocolVersion::Mls10).map_err(refused)?;
            if package.ciphersuite() != suite {
                return Err(refused("a key package of another suite"));
            }
            members.push(package);
        }
        let mut group = MlsGroup::builder()
            .ciphersuite(suite)
            .with_group_id(GroupId::from_slice(group_id))
            .use_ratchet_tree_extension(true)
            .padding_size(PADDING)
            .build(&self.provider, &signer, credential)
            .map_err(fail)?;
        let (_commit, welcome, _info) = group.add_members(&self.provider, &signer, &members).map_err(fail)?;
        group.merge_pending_commit(&self.provider).map_err(fail)?;
        welcome.tls_serialize_detached().map_err(fail)
    }

    /// Joins the group of a Welcome and returns its group id.
    pub fn join(&mut self, welcome: &[u8]) -> Result<Vec<u8>> {
        let welcome = match MlsMessageIn::tls_deserialize_exact(welcome).map_err(refused)?.extract() {
            MlsMessageBodyIn::Welcome(welcome) => welcome,
            _ => return Err(refused("not a Welcome")),
        };
        let config = MlsGroupJoinConfig::builder().use_ratchet_tree_extension(true).padding_size(PADDING).build();
        // Lifetimes are not checked: a group never changes, and a device may join one made long ago.
        let group = StagedWelcome::build_from_welcome(&self.provider, &config, welcome)
            .and_then(|builder| builder.skip_lifetime_validation().build())
            .and_then(|staged| staged.into_group(&self.provider))
            .map_err(refused)?;
        Ok(group.group_id().as_slice().to_vec())
    }

    /// Encrypts an application message to the group.
    pub fn encrypt(&mut self, group_id: &[u8], text: &[u8]) -> Result<Vec<u8>> {
        let mut group = self.group(group_id)?;
        let (signer, _) = self.identity(group.ciphersuite())?;
        let message = group.create_message(&self.provider, &signer, text).map_err(fail)?;
        message.tls_serialize_detached().map_err(fail)
    }

    /// Decrypts an application message of another member of the group.
    pub fn decrypt(&mut self, group_id: &[u8], message: &[u8]) -> Result<Vec<u8>> {
        let mut group = self.group(group_id)?;
        let message = MlsMessageIn::tls_deserialize_exact(message).map_err(refused)?;
        let message = message.try_into_protocol_message().map_err(refused)?;
        match group.process_message(&self.provider, message).map_err(refused)?.into_content() {
            ProcessedMessageContent::ApplicationMessage(text) => Ok(text.into_bytes()),
            _ => Err(refused("not an application message")),
        }
    }

    /// The credential names of the group's members, this device included.
    pub fn members(&self, group_id: &[u8]) -> Result<Vec<String>> {
        let group = self.group(group_id)?;
        Ok(group.members().map(|member| String::from_utf8_lossy(member.credential.serialized_content()).into_owned()).collect())
    }

    /// Forgets a group: its state entries are handed out as deleted by `changes()`.
    pub fn delete_group(&mut self, group_id: &[u8]) -> Result<()> {
        self.group(group_id)?.delete(self.provider.storage()).map_err(fail)
    }
}

impl Default for Device {
    fn default() -> Self {
        Device::new()
    }
}

impl Device {
    fn values(&self) -> std::sync::RwLockWriteGuard<'_, HashMap<Vec<u8>, Vec<u8>>> {
        self.provider.storage().values.write().expect("storage lock")
    }

    fn new_identity(&self, suite: Ciphersuite, name: &[u8]) -> Result<()> {
        let signer = SignatureKeyPair::new(suite.signature_algorithm()).map_err(fail)?;
        signer.store(self.provider.storage()).map_err(fail)?;
        let mut identity = signer.to_public_vec();
        identity.extend_from_slice(name);
        self.values().insert(if suite == CLASSIC { CLASSIC_IDENTITY } else { HYBRID_IDENTITY }.to_vec(), identity);
        Ok(())
    }

    /// The device's identity in `suite`. A device made before the hybrid suite
    /// gets that identity here, under the same name.
    fn identity(&self, suite: Ciphersuite) -> Result<(SignatureKeyPair, CredentialWithKey)> {
        if suite == HYBRID && !self.values().contains_key(HYBRID_IDENTITY) {
            let (_, classic) = self.identity(CLASSIC)?;
            self.new_identity(HYBRID, classic.credential.serialized_content())?;
        }
        // Ed25519 public keys have 32 bytes, ML-DSA-44 ones 1,312.
        let (entry, length) = if suite == CLASSIC { (CLASSIC_IDENTITY, 32) } else { (HYBRID_IDENTITY, 1312) };
        let stored = self.values().get(entry).cloned().ok_or("no-identity: no device identity")?;
        let (public, name) = stored.split_at(length);
        let signer = SignatureKeyPair::read(self.provider.storage(), public, suite.signature_algorithm())
            .ok_or("no-identity: no signature key")?;
        let credential = CredentialWithKey {
            credential: BasicCredential::new(name.to_vec()).into(),
            signature_key: public.into(),
        };
        Ok((signer, credential))
    }

    fn group(&self, group_id: &[u8]) -> Result<MlsGroup> {
        MlsGroup::load(self.provider.storage(), &GroupId::from_slice(group_id))
            .map_err(fail)?
            .ok_or_else(|| "unknown-group: unknown group".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SUITES: [u16; 2] = [CLASSIC as u16, HYBRID as u16];

    // What the page does at a reload: a new device from every entry handed out so far.
    fn reload(store: &mut HashMap<Vec<u8>, Vec<u8>>, device: &mut Device) -> Device {
        for entry in device.changes() {
            match entry.value {
                Some(value) => store.insert(entry.key, value),
                None => store.remove(&entry.key),
            };
        }
        let mut fresh = Device::new();
        for (key, value) in store.iter() {
            fresh.put(key, value);
        }
        fresh
    }

    fn unhex(text: &str) -> Vec<u8> {
        (0..text.len()).step_by(2).map(|at| u8::from_str_radix(&text[at..at + 2], 16).unwrap()).collect()
    }

    #[test]
    fn three_devices_exchange_messages_and_one_survives_a_reload() {
        for suite in SUITES {
            let mut alex = Device::create(b"alex-1").unwrap();
            let mut blair = Device::create(b"blair-1").unwrap();
            let mut blair2 = Device::create(b"blair-2").unwrap();
            let packages = [blair.key_package(false, suite).unwrap(), blair2.key_package(false, suite).unwrap()].concat();
            let welcome = alex.create_group(b"group-1", &packages, suite).unwrap();
            assert_eq!(blair.join(&welcome).unwrap(), b"group-1");
            assert_eq!(blair2.join(&welcome).unwrap(), b"group-1");

            let hello = alex.encrypt(b"group-1", b"hello").unwrap();
            assert_eq!(blair.decrypt(b"group-1", &hello).unwrap(), b"hello");
            assert_eq!(blair2.decrypt(b"group-1", &hello).unwrap(), b"hello");
            let reply = blair2.encrypt(b"group-1", b"hi alex").unwrap();
            assert_eq!(alex.decrypt(b"group-1", &reply).unwrap(), b"hi alex");
            assert_eq!(blair.decrypt(b"group-1", &reply).unwrap(), b"hi alex");

            let mut stored = HashMap::new();
            let mut blair = reload(&mut stored, &mut blair);
            let later = alex.encrypt(b"group-1", b"after the reload").unwrap();
            assert_eq!(blair.decrypt(b"group-1", &later).unwrap(), b"after the reload");
            // The reloaded device sends too, and its new entries are handed out again.
            let back = blair.encrypt(b"group-1", b"still here").unwrap();
            assert!(!blair.changes().is_empty());
            assert_eq!(alex.decrypt(b"group-1", &back).unwrap(), b"still here");
        }
    }

    #[test]
    fn a_device_outside_the_group_cannot_read_it() {
        for suite in SUITES {
            let mut alex = Device::create(b"alex-1").unwrap();
            let mut blair = Device::create(b"blair-1").unwrap();
            let mut casey = Device::create(b"casey-1").unwrap();
            let welcome = alex.create_group(b"group-2", &blair.key_package(false, suite).unwrap(), suite).unwrap();
            blair.join(&welcome).unwrap();
            assert!(casey.join(&welcome).is_err());
            let secret = alex.encrypt(b"group-2", b"only for blair").unwrap();
            assert!(casey.decrypt(b"group-2", &secret).is_err());
            assert_eq!(blair.decrypt(b"group-2", &secret).unwrap(), b"only for blair");
        }
    }

    #[test]
    fn changes_report_deleted_entries() {
        for suite in SUITES {
            let mut alex = Device::create(b"alex-1").unwrap();
            let mut blair = Device::create(b"blair-1").unwrap();
            blair.key_package(false, suite).unwrap();
            blair.changes();
            // Joining consumes the key package: its private part is deleted.
            let welcome = alex.create_group(b"group-3", &blair.key_package(false, suite).unwrap(), suite).unwrap();
            blair.changes();
            blair.join(&welcome).unwrap();
            assert!(blair.changes().iter().any(|entry| entry.value.is_none()));
        }
    }

    #[test]
    fn a_last_resort_package_serves_two_groups() {
        for suite in SUITES {
            let mut alex = Device::create(b"alex-1").unwrap();
            let mut blair = Device::create(b"blair-1").unwrap();
            let last = blair.key_package(true, suite).unwrap();
            for group in [b"group-4", b"group-5"] {
                let welcome = alex.create_group(group, &last, suite).unwrap();
                blair.join(&welcome).unwrap();
                assert_eq!(blair.decrypt(group, &alex.encrypt(group, b"hi").unwrap()).unwrap(), b"hi");
            }
            // An ordinary package is used up by its group.
            let once = blair.key_package(false, suite).unwrap();
            blair.join(&alex.create_group(b"group-6", &once, suite).unwrap()).unwrap();
            assert!(blair.join(&alex.create_group(b"group-7", &once, suite).unwrap()).unwrap_err().starts_with("refused: "));
        }
    }

    #[test]
    fn members_are_listed_and_a_deleted_group_is_gone() {
        for suite in SUITES {
            let mut alex = Device::create(b"alex-1").unwrap();
            let mut blair = Device::create(b"blair-1").unwrap();
            let welcome = alex.create_group(b"group-8", &blair.key_package(false, suite).unwrap(), suite).unwrap();
            blair.join(&welcome).unwrap();
            let mut members = blair.members(b"group-8").unwrap();
            members.sort();
            assert_eq!(members, ["alex-1", "blair-1"]);

            blair.changes();
            blair.delete_group(b"group-8").unwrap();
            assert!(blair.changes().iter().all(|entry| entry.value.is_none()));
            assert!(blair.members(b"group-8").unwrap_err().starts_with("unknown-group: "));
            assert!(blair.decrypt(b"group-8", &alex.encrypt(b"group-8", b"gone").unwrap()).unwrap_err().starts_with("unknown-group: "));
        }
    }

    #[test]
    fn messages_are_padded_and_a_bad_one_is_refused() {
        for suite in SUITES {
            let mut alex = Device::create(b"alex-1").unwrap();
            let mut blair = Device::create(b"blair-1").unwrap();
            let package = blair.key_package(false, suite).unwrap();
            blair.join(&alex.create_group(b"group-9", &package, suite).unwrap()).unwrap();
            let short = alex.encrypt(b"group-9", b"a").unwrap();
            assert_eq!(short.len(), alex.encrypt(b"group-9", &[b'a'; 100]).unwrap().len());

            let mut tampered = short.clone();
            let last = tampered.len() - 1;
            tampered[last] ^= 1;
            assert!(blair.decrypt(b"group-9", &tampered).unwrap_err().starts_with("refused: "));
            assert!(blair.decrypt(b"group-9", b"not a message").unwrap_err().starts_with("refused: "));
            assert!(Device::new().key_package(false, suite).unwrap_err().starts_with("no-identity: "));
        }
        assert!(Device::create(b"alex-1").unwrap().key_package(false, 3).unwrap_err().starts_with("failed: "));
    }

    #[test]
    fn a_group_takes_only_key_packages_of_its_suite() {
        let mut alex = Device::create(b"alex-1").unwrap();
        let mut blair = Device::create(b"blair-1").unwrap();
        let mut casey = Device::create(b"casey-1").unwrap();
        let hybrid = blair.key_package(false, HYBRID as u16).unwrap();
        let classic = casey.key_package(false, CLASSIC as u16).unwrap();
        let mixed = [hybrid.clone(), classic.clone()].concat();
        assert!(alex.create_group(b"group-10", &mixed, HYBRID as u16).unwrap_err().starts_with("refused: "));
        assert!(alex.create_group(b"group-10", &mixed, CLASSIC as u16).unwrap_err().starts_with("refused: "));
        // A device in groups of both suites reads each with the identity of its suite.
        blair.join(&alex.create_group(b"group-11", &hybrid, HYBRID as u16).unwrap()).unwrap();
        let classic = blair.key_package(false, CLASSIC as u16).unwrap();
        blair.join(&alex.create_group(b"group-12", &classic, CLASSIC as u16).unwrap()).unwrap();
        for group in [b"group-11", b"group-12"] {
            assert_eq!(alex.decrypt(group, &blair.encrypt(group, b"both").unwrap()).unwrap(), b"both");
        }
    }

    #[test]
    fn a_device_stored_before_the_hybrid_suite_still_works_and_joins_hybrid_groups() {
        // Written by the module before the hybrid suite: two devices in a classic group, and a message.
        let mut devices: HashMap<&str, Device> = HashMap::new();
        let mut message = Vec::new();
        for line in include_str!("../tests/classic-devices.txt").lines() {
            let fields: Vec<&str> = line.split(' ').collect();
            match fields[..] {
                ["message", bytes] => message = unhex(bytes),
                [name, key, value] => devices.entry(name).or_default().put(&unhex(key), &unhex(value)),
                _ => panic!("bad fixture line"),
            }
        }
        let mut alex = devices.remove("alex").unwrap();
        let mut blair = devices.remove("blair").unwrap();
        assert_eq!(blair.decrypt(b"group-1", &message).unwrap(), b"before the upgrade");
        assert_eq!(alex.decrypt(b"group-1", &blair.encrypt(b"group-1", b"still classic").unwrap()).unwrap(), b"still classic");

        let hybrid = blair.key_package(false, HYBRID as u16).unwrap();
        assert!(blair.changes().iter().any(|entry| entry.key == HYBRID_IDENTITY));
        blair.join(&alex.create_group(b"group-2", &hybrid, HYBRID as u16).unwrap()).unwrap();
        assert_eq!(blair.decrypt(b"group-2", &alex.encrypt(b"group-2", b"now hybrid").unwrap()).unwrap(), b"now hybrid");
        let mut members = alex.members(b"group-2").unwrap();
        members.sort();
        assert_eq!(members, ["alex-1", "blair-1"]);
        assert_eq!(alex.decrypt(b"group-1", &blair.encrypt(b"group-1", b"old group").unwrap()).unwrap(), b"old group");
    }

    #[test]
    fn x_wing_round_trips_and_a_wrong_key_or_ciphertext_gives_another_secret() {
        let key = kem_key();
        assert_eq!((key.secret.len(), key.public.len()), (32, 1216));
        let first = kem_seal_to(&key.public).unwrap();
        let second = kem_seal_to(&key.public).unwrap();
        assert_eq!((first.ciphertext.len(), first.shared.len()), (1120, 32));
        assert_ne!(first.shared, second.shared);
        let both = [first.ciphertext.clone(), second.ciphertext.clone()].concat();
        assert_eq!(kem_open(&key.secret, &both).unwrap(), [first.shared.clone(), second.shared].concat());

        assert_ne!(kem_open(&kem_key().secret, &first.ciphertext).unwrap(), first.shared);
        let mut changed = first.ciphertext.clone();
        changed[0] ^= 1;
        assert_ne!(kem_open(&key.secret, &changed).unwrap(), first.shared);

        assert!(kem_seal_to(&key.public[1..]).err().unwrap().starts_with("refused: "));
        assert!(kem_open(&key.secret[1..], &first.ciphertext).unwrap_err().starts_with("refused: "));
        assert!(kem_open(&key.secret, &first.ciphertext[1..]).unwrap_err().starts_with("refused: "));
    }

    #[test]
    fn x_wing_opens_the_draft_test_vector() {
        // The first vector of draft-connolly-cfrg-xwing-kem-06; the server's side must give the same secret.
        let secret = unhex("7f9c2ba4e88f827d616045507605853ed73b8093f6efbc88eb1a6eacfa66ef26");
        let ciphertext = unhex(include_str!("../tests/x-wing-ciphertext.txt").trim());
        assert_eq!(kem_open(&secret, &ciphertext).unwrap(), unhex("d2df0522128f09dd8e2c92b1e905c793d8f57a54c3da25861f10bf4ca613e384"));
    }
}
