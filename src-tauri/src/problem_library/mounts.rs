use rusqlite::{params, Connection, OptionalExtension, Transaction};

use super::{identity::PackageKind, package::Package, LibraryError, Result};

pub(super) fn check_retired_nodes(transaction: &Transaction<'_>, package: &Package) -> Result<()> {
    let sql = match package.kind {
        PackageKind::ProblemLibrary => return Ok(()),
        PackageKind::ArchiveLibrary => {
            "SELECT id FROM archives WHERE library_id = ?1 AND removed = 1"
        }
        PackageKind::TagLibrary => "SELECT id FROM tags WHERE library_id = ?1 AND removed = 1",
    };
    let mut statement = transaction.prepare_cached(sql)?;
    let mut retired = statement.query([&package.library_id])?;
    while let Some(row) = retired.next()? {
        let id: String = row.get(0)?;
        if package
            .archives
            .binary_search_by(|node| node.id.cmp(&id))
            .is_ok()
            || package
                .tags
                .binary_search_by(|node| node.id.cmp(&id))
                .is_ok()
        {
            return Err(LibraryError::new(
                "retired_node",
                format!("Node {id} in {} has been retired", package.library_id),
            ));
        }
    }
    Ok(())
}

pub(super) fn write_dependencies(transaction: &Transaction<'_>, package: &Package) -> Result<()> {
    let id = &package.library_id;
    transaction.execute(
        "DELETE FROM package_dependencies WHERE library_id = ?1",
        [id],
    )?;
    let mut dependency =
        transaction.prepare_cached("INSERT INTO package_dependencies VALUES (?1, ?2, ?3)")?;
    for required in &package.dependencies {
        dependency.execute(params![
            id,
            required.library_id,
            required.min_release_version
        ])?;
    }
    Ok(())
}

pub(super) fn validate_installation(connection: &Connection, id: &str) -> Result<()> {
    let missing = connection.query_row(
        "SELECT d.required_id, d.min_release_version
         FROM package_dependencies d LEFT JOIN libraries l ON l.id = d.required_id
         WHERE d.library_id = ?1 AND
             (l.id IS NULL OR l.status = 'uninstalled' OR l.release_version < d.min_release_version
              OR (l.status <> 'enabled' AND EXISTS (SELECT 1 FROM libraries o WHERE o.id = ?1 AND o.status = 'enabled')))
         ORDER BY d.required_id LIMIT 1", [id], |row| Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?)),
    ).optional()?;
    if let Some((required, version)) = missing {
        return Err(LibraryError::new(
            "missing_prerequisite",
            format!("{id} requires {required} at release {version} or later"),
        ));
    }
    let cycle = connection.query_row(
        "WITH RECURSIVE required(id) AS (
            SELECT required_id FROM package_dependencies WHERE library_id = ?1
            UNION SELECT d.required_id FROM package_dependencies d JOIN required r ON r.id = d.library_id
         ) SELECT EXISTS (SELECT 1 FROM required WHERE id = ?1)", [id], |row| row.get::<_, bool>(0),
    )?;
    if cycle {
        return Err(LibraryError::new(
            "dependency_cycle",
            format!("Circular package dependency through {id}"),
        ));
    }
    validate_targets(connection, id)
}

fn validate_targets(connection: &Connection, id: &str) -> Result<()> {
    for (table, kind) in [
        ("archives", PackageKind::ArchiveLibrary),
        ("tags", PackageKind::TagLibrary),
    ] {
        let kind = kind.as_str();
        let missing = connection
            .query_row(
                &format!(
                    "SELECT m.library_id, m.target_library_id, m.target_node_id FROM {table} m
             JOIN libraries owner ON owner.id = m.library_id
             LEFT JOIN libraries target ON target.id = m.target_library_id
             LEFT JOIN {table} a ON a.library_id = m.target_library_id AND a.id = m.target_node_id
             WHERE m.target_library_id IS NOT NULL AND m.removed = 0
               AND (m.library_id = ?1 OR m.target_library_id = ?1) AND owner.status <> 'uninstalled'
               AND (target.kind IS NOT ?2 OR a.id IS NULL OR a.removed = 1 OR a.target_library_id IS NOT NULL) LIMIT 1"
                ),
                params![id, kind],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                    ))
                },
            )
            .optional()?;
        if let Some((library, target, node)) = missing {
            return Err(LibraryError::new(
                "invalid_mount",
                format!("{library} references missing {kind} node {target}:{node}"),
            ));
        }
    }
    Ok(())
}

pub(super) fn check_dependents(connection: &Connection, id: &str, uninstall: bool) -> Result<()> {
    let dependent = connection.query_row(
        "SELECT d.library_id FROM package_dependencies d JOIN libraries l ON l.id = d.library_id
         WHERE d.required_id = ?1 AND (l.status = 'enabled' OR (?2 AND l.status = 'disabled')) LIMIT 1",
        params![id, uninstall], |row| row.get::<_, String>(0),
    ).optional()?;
    if let Some(dependent) = dependent {
        return Err(LibraryError::new(
            "package_in_use",
            format!("{id} is required by {dependent}"),
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use serde_json::{json, Value};

    use super::super::{
        db::{self, LibraryStatus},
        package::{read_package, Package, PackageFile},
        Result,
    };

    const BASE: &str = "demo/topics";
    const EXERCISES: &str = "demo/exercises";

    fn package(id: &str, mut manifest: Value) -> Package {
        manifest["libraryId"] = json!(id);
        manifest["name"] = json!({ "en": id });
        manifest["formatVersion"] = json!(1);
        manifest["releaseVersion"] = json!(1);
        read_package(vec![PackageFile {
            path: "manifest.json".into(),
            text: manifest.to_string(),
        }])
        .unwrap()
    }

    fn base() -> Package {
        package(BASE, json!({ "kind": "tag-library", "tags": [] }))
    }

    fn requiring(id: &str, required: &str, minimum: i64) -> Package {
        package(
            id,
            json!({
                "kind": "problem-library",
                "dependencies": [{ "libraryId": required, "minReleaseVersion": minimum }],
                "problems": []
            }),
        )
    }

    #[test]
    fn package_status_respects_installed_and_enabled_dependents() -> Result<()> {
        use LibraryStatus::{Disabled, Enabled, Uninstalled};

        let mut db = db::open(Path::new(":memory:"))?;
        db::install_batch(&mut db, vec![requiring(EXERCISES, BASE, 1), base()])?;
        assert_eq!(
            db::set_library_status(&mut db, BASE, Disabled)
                .unwrap_err()
                .code,
            "package_in_use"
        );
        db::set_library_status(&mut db, EXERCISES, Disabled)?;
        db::set_library_status(&mut db, BASE, Disabled)?;
        assert_eq!(
            db::set_library_status(&mut db, EXERCISES, Enabled)
                .unwrap_err()
                .code,
            "missing_prerequisite"
        );
        assert!(db::list_libraries(&db)?
            .iter()
            .all(|library| library.status == "disabled"));
        assert_eq!(
            db::set_library_status(&mut db, BASE, Uninstalled)
                .unwrap_err()
                .code,
            "package_in_use"
        );
        db::set_library_status(&mut db, EXERCISES, Uninstalled)?;
        db::set_library_status(&mut db, BASE, Uninstalled)?;
        assert!(db::list_libraries(&db)?
            .iter()
            .all(|library| library.status == "uninstalled"));
        Ok(())
    }

    #[test]
    fn cyclic_and_under_versioned_batches_roll_back() -> Result<()> {
        let mut db = db::open(Path::new(":memory:"))?;
        let cycle = vec![
            base(),
            requiring("demo/a", "demo/b", 1),
            requiring("demo/b", "demo/a", 1),
        ];
        assert_eq!(
            db::install_batch(&mut db, cycle).unwrap_err().code,
            "dependency_cycle"
        );
        assert!(db::list_libraries(&db)?.is_empty());

        let outdated = vec![base(), requiring(EXERCISES, BASE, 2)];
        assert_eq!(
            db::install_batch(&mut db, outdated).unwrap_err().code,
            "missing_prerequisite"
        );
        assert!(db::list_libraries(&db)?.is_empty());
        Ok(())
    }
}
