use super::package::{
    read_package, validate_path, Package, PackageFile, MANIFEST_PATH, MAX_IMPORT_FILES,
    MAX_PACKAGE_BYTES, MAX_PACKAGE_FILES,
};
use super::{LibraryError, Result};
use std::collections::HashSet;

struct PackageLayout {
    package_count: usize,
    locations: Vec<Option<PackageFileLocation>>,
}

#[derive(Clone, Copy)]
struct PackageFileLocation {
    package: usize,
    prefix_len: usize,
}

fn locate_package_files<'a>(paths: impl Iterator<Item = &'a str>) -> Result<PackageLayout> {
    let mut sorted = Vec::new();
    for (index, path) in paths.enumerate() {
        if index == MAX_IMPORT_FILES {
            return Err(import_too_large());
        }
        validate_path(path)?;
        sorted.push((path.to_lowercase(), index, path));
    }
    sorted.sort_unstable();
    for pair in sorted.windows(2) {
        if pair[0].0 == pair[1].0 {
            return Err(LibraryError::invalid(format!(
                "Duplicate package path {}",
                pair[1].2
            )));
        }
    }
    for (normalized, _, path) in &sorted {
        let prefix = format!("{normalized}/");
        let start = sorted.partition_point(|(candidate, _, _)| candidate < &prefix);
        if sorted
            .get(start)
            .is_some_and(|(candidate, _, _)| candidate.starts_with(&prefix))
        {
            return Err(LibraryError::invalid(format!(
                "Package path {path} is both a file and a directory"
            )));
        }
    }

    // A manifest at the selected root retains the strict single-package layout.
    if sorted.iter().any(|&(_, _, path)| path == MANIFEST_PATH) {
        return Ok(PackageLayout {
            package_count: 1,
            locations: vec![
                Some(PackageFileLocation {
                    package: 0,
                    prefix_len: 0
                });
                sorted.len()
            ],
        });
    }

    let mut locations = vec![None; sorted.len()];
    let mut package_count = 0;
    let mut previous_end = 0;
    for (normalized, _, path) in &sorted {
        let Some((parent, name)) = path.rsplit_once('/') else {
            continue;
        };
        if name != MANIFEST_PATH {
            continue;
        }
        let root = &path[..parent.len() + 1];
        let normalized_root = &normalized[..normalized.len() - MANIFEST_PATH.len()];
        let start =
            sorted.partition_point(|(candidate, _, _)| candidate.as_str() < normalized_root);
        if start < previous_end {
            return Err(LibraryError::invalid(format!(
                "Problem library package roots overlap at {path}"
            )));
        }
        previous_end = start;
        for (candidate, index, path) in &sorted[start..] {
            if !candidate.starts_with(normalized_root) {
                break;
            }
            if !path.starts_with(root) {
                return Err(LibraryError::invalid(format!(
                    "Package path {path} does not match the case of its package root {root}"
                )));
            }
            locations[*index] = Some(PackageFileLocation {
                package: package_count,
                prefix_len: root.len(),
            });
            previous_end += 1;
        }
        package_count += 1;
    }
    if package_count == 0 {
        return Err(LibraryError::new(
            "missing_manifest",
            "The selected import does not contain manifest.json",
        ));
    }
    Ok(PackageLayout {
        package_count,
        locations,
    })
}

#[derive(Default)]
struct PackageGroup {
    files: Vec<PackageFile>,
    bytes: usize,
}

/// Plan all roots before opening any member. Readers enforce the supplied byte limit during I/O.
pub(super) fn load_packages<T>(
    entries: Vec<T>,
    path: impl Fn(&T) -> &str,
    mut read_text: impl FnMut(T, usize) -> Result<String>,
) -> Result<Vec<Package>> {
    let layout = locate_package_files(entries.iter().map(&path))?;
    let mut groups: Vec<_> = (0..layout.package_count)
        .map(|_| PackageGroup::default())
        .collect();
    for (entry, location) in entries.into_iter().zip(layout.locations) {
        let Some(location) = location else { continue };
        let relative = &path(&entry)[location.prefix_len..];
        if relative != MANIFEST_PATH && !relative.ends_with(".md") {
            return Err(LibraryError::invalid(format!(
                "Unexpected package file {relative}"
            )));
        }
        let group = &mut groups[location.package];
        if group.files.len() >= MAX_PACKAGE_FILES {
            return Err(package_too_large());
        }
        let available = (MAX_PACKAGE_BYTES - group.bytes)
            .checked_sub(relative.len())
            .ok_or_else(package_too_large)?;
        let relative = relative.to_owned();
        let text = read_text(entry, available)?;
        if text.len() > available {
            return Err(package_too_large());
        }
        group.bytes += relative.len() + text.len();
        group.files.push(PackageFile {
            path: relative,
            text,
        });
    }

    let mut ids = HashSet::new();
    let mut packages = Vec::with_capacity(groups.len());
    for group in groups {
        let package = read_package(group.files)?;
        if !ids.insert(package.library_id.clone()) {
            return Err(LibraryError::invalid(format!(
                "Duplicate library ID {}",
                package.library_id
            )));
        }
        packages.push(package);
    }
    Ok(packages)
}

pub(super) fn import_too_large() -> LibraryError {
    LibraryError::new(
        "package_too_large",
        "The import exceeds 128 MiB or 131072 files",
    )
}

pub(super) fn package_too_large() -> LibraryError {
    LibraryError::new(
        "package_too_large",
        "An individual package exceeds 32 MiB or 32768 files",
    )
}
