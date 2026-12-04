use std::collections::{BTreeMap, HashSet};

use serde::{Deserialize, Serialize};

use super::{LibraryError, Result};

const MAX_SAFE_INTEGER: i64 = (1 << 53) - 1;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(super) enum PackageKind {
    ProblemLibrary,
    ArchiveLibrary,
    TagLibrary,
}

impl PackageKind {
    pub(super) fn as_str(self) -> &'static str {
        match self {
            Self::ProblemLibrary => "problem-library",
            Self::ArchiveLibrary => "archive-library",
            Self::TagLibrary => "tag-library",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Dependency {
    pub(super) library_id: String,
    #[serde(default = "initial_version")]
    pub(super) min_release_version: i64,
}

fn initial_version() -> i64 {
    1
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct NodeRef {
    pub(super) package_id: String,
    pub(super) node_id: String,
}

#[derive(Debug, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Mounts {
    #[serde(default, deserialize_with = "unique_mounts")]
    pub(super) tags: BTreeMap<String, NodeRef>,
    #[serde(default, deserialize_with = "unique_mounts")]
    pub(super) archives: BTreeMap<String, NodeRef>,
}

fn unique_mounts<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> std::result::Result<BTreeMap<String, NodeRef>, D::Error> {
    struct Visitor;
    impl<'de> serde::de::Visitor<'de> for Visitor {
        type Value = BTreeMap<String, NodeRef>;

        fn expecting(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            formatter.write_str("an object with unique mount IDs")
        }

        fn visit_map<M: serde::de::MapAccess<'de>>(
            self,
            mut map: M,
        ) -> std::result::Result<Self::Value, M::Error> {
            let mut mounts = BTreeMap::new();
            while let Some((key, value)) = map.next_entry()? {
                if mounts.insert(key, value).is_some() {
                    return Err(serde::de::Error::custom("Duplicate mount ID"));
                }
            }
            Ok(mounts)
        }
    }
    deserializer.deserialize_map(Visitor)
}

pub(super) fn package_namespace(id: &str) -> Result<&str> {
    let (namespace, name) = id.split_once('/').ok_or_else(|| {
        LibraryError::invalid(format!("Package ID {id:?} must use namespace/name"))
    })?;
    validate_segment(namespace, "Publisher namespace")?;
    validate_segment(name, "Package name")?;
    Ok(namespace)
}

pub(super) fn validate_segment(value: &str, field: &str) -> Result<()> {
    let mut bytes = value.bytes();
    let is_alphanumeric = |byte: u8| byte.is_ascii_lowercase() || byte.is_ascii_digit();
    if value.len() > 64
        || !bytes.next().is_some_and(is_alphanumeric)
        || !bytes.all(|byte| is_alphanumeric(byte) || matches!(byte, b'-' | b'_'))
    {
        return Err(LibraryError::invalid(format!("Invalid {field} {value:?}")));
    }
    Ok(())
}

pub(super) fn valid_counter(value: i64) -> bool {
    (1..=MAX_SAFE_INTEGER).contains(&value)
}

pub(crate) fn valid_problem_id(id: &str) -> bool {
    let Some((package, sequence)) = id.split_once(':') else {
        return false;
    };
    package_namespace(package).is_ok()
        && matches!(sequence.as_bytes().first(), Some(b'1'..=b'9'))
        && sequence.parse::<i64>().is_ok_and(valid_counter)
}

pub(super) fn validate_dependencies<'a>(
    package_id: &str,
    dependencies: &'a [Dependency],
) -> Result<HashSet<&'a str>> {
    let mut dependency_ids = HashSet::new();
    for required in dependencies {
        package_namespace(&required.library_id)?;
        if required.library_id == package_id
            || !valid_counter(required.min_release_version)
            || !dependency_ids.insert(required.library_id.as_str())
        {
            return Err(LibraryError::invalid(
                "Invalid or duplicate package dependency",
            ));
        }
    }
    Ok(dependency_ids)
}

pub(super) fn validate_mounts<'a>(
    package_id: &str,
    dependencies: &[Dependency],
    mounts: &'a Mounts,
    ids: [&mut HashSet<&'a str>; 2],
) -> Result<()> {
    let dependency_ids = validate_dependencies(package_id, dependencies)?;
    for (references, local_ids) in [&mounts.tags, &mounts.archives].into_iter().zip(ids) {
        for (local_id, target) in references {
            validate_segment(local_id, "Mount ID")?;
            validate_segment(&target.node_id, "Mounted node ID")?;
            if !local_ids.insert(local_id) {
                return Err(LibraryError::invalid(format!(
                    "Mount ID {local_id} duplicates a local definition"
                )));
            }
            if !dependency_ids.contains(target.package_id.as_str()) {
                return Err(LibraryError::invalid(format!(
                    "Mount {local_id} requires a declared dependency on {}",
                    target.package_id
                )));
            }
        }
    }
    Ok(())
}
