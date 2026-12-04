use std::{
    collections::{BTreeMap, HashSet},
    io::Cursor,
    time::Duration,
};

use reqwest::{Client, Response, StatusCode};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager, Url};

use super::{
    db::{self, ImportSummary, LibraryInfo},
    identity::{package_namespace, valid_counter, validate_dependencies, Dependency, PackageKind},
    package::{LocalizedText, Package, FORMAT_VERSION, MAX_IMPORT_BYTES},
    run, zip_package, LibraryError, Result,
};
use crate::{settings, storage::Storage};

const MAX_CATALOG_BYTES: usize = 8 * 1024 * 1024;
const MAX_ZIP_BYTES: usize = 40 * 1024 * 1024;

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CloudLibrary {
    format_version: u32,
    kind: PackageKind,
    library_id: String,
    name: LocalizedText,
    release_version: i64,
    problem_count: u64,
    author_id: String,
    author_name: Option<LocalizedText>,
    dependencies: Vec<Dependency>,
    size_bytes: usize,
    sha256: String,
}

#[derive(Deserialize)]
struct Catalog {
    libraries: Vec<CloudLibrary>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MissingPrerequisite {
    required_by: String,
    #[serde(flatten)]
    required: Dependency,
    available_release_version: Option<i64>,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InstallPlan {
    packages: Vec<CloudLibrary>,
    missing_prerequisites: Vec<MissingPrerequisite>,
    #[serde(skip)]
    local_requirements: BTreeMap<String, i64>,
}

struct CloudClient {
    client: Client,
    base: Url,
}

fn response_error(message: impl Into<String>) -> LibraryError {
    LibraryError::new("cloud_response", message)
}

fn network_error(error: reqwest::Error) -> LibraryError {
    LibraryError::new("cloud_connection", error.without_url().to_string())
}

impl CloudClient {
    fn new(base: Url) -> Result<Self> {
        let builder = Client::builder()
            .connect_timeout(Duration::from_secs(8))
            .timeout(Duration::from_secs(60))
            .redirect(reqwest::redirect::Policy::none());
        // Android's platform verifier requires a JVM bridge. Use the bundled public roots there.
        #[cfg(target_os = "android")]
        let builder = builder.tls_backend_preconfigured(
            rustls::ClientConfig::builder()
                .with_root_certificates(rustls::RootCertStore {
                    roots: webpki_roots::TLS_SERVER_ROOTS.to_vec(),
                })
                .with_no_client_auth(),
        );
        let client = builder.build().map_err(network_error)?;
        Ok(Self { client, base })
    }

    fn from_settings(app: &AppHandle) -> Result<Self> {
        let base = settings::library_server_url(&app.state::<Storage>())
            .map_err(|error| LibraryError::new("storage", error.to_string()))?
            .ok_or_else(|| {
                LibraryError::new(
                    "cloud_not_configured",
                    "Set the library server address first",
                )
            })?;
        Self::new(base)
    }

    fn endpoint(&self, suffix: &[&str]) -> Url {
        let mut url = self.base.clone();
        url.path_segments_mut()
            .expect("validated HTTP URL")
            .pop_if_empty()
            .extend(["api", "libraries"])
            .extend(suffix);
        url
    }

    async fn get(&self, url: Url) -> Result<Response> {
        let response = self.client.get(url).send().await.map_err(network_error)?;
        let status = response.status();
        match status {
            StatusCode::OK => Ok(response),
            StatusCode::NOT_FOUND | StatusCode::CONFLICT => Err(LibraryError::new(
                "cloud_release_changed",
                format!("The requested resource changed or is unavailable (HTTP {status})"),
            )),
            _ => Err(response_error(format!("Unexpected HTTP status {status}"))),
        }
    }

    async fn catalog(&self) -> Result<Catalog> {
        let response = self.get(self.endpoint(&[])).await?;
        let bytes = read_response(response, MAX_CATALOG_BYTES).await?;
        let mut catalog: Catalog =
            serde_json::from_slice(&bytes).map_err(|error| response_error(error.to_string()))?;
        catalog
            .libraries
            .sort_by(|a, b| a.library_id.cmp(&b.library_id));
        for library in &mut catalog.libraries {
            if package_namespace(&library.library_id)? != library.author_id {
                return Err(response_error(
                    "The advertised author does not match the package namespace",
                ));
            }
            if library.format_version != FORMAT_VERSION
                || !valid_counter(library.release_version)
                || library.size_bytes == 0
                || library.size_bytes > MAX_ZIP_BYTES
                || library.sha256.len() != 64
                || !library
                    .sha256
                    .bytes()
                    .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
            {
                return Err(response_error(
                    "The server returned invalid release metadata",
                ));
            }
            library
                .dependencies
                .sort_unstable_by(|left, right| left.library_id.cmp(&right.library_id));
            validate_dependencies(&library.library_id, &library.dependencies)
                .map_err(|error| response_error(error.message))?;
        }
        if catalog
            .libraries
            .windows(2)
            .any(|pair| pair[0].library_id == pair[1].library_id)
        {
            return Err(response_error("The server returned duplicate library IDs"));
        }
        Ok(catalog)
    }

    async fn download(&self, library: &CloudLibrary) -> Result<Vec<u8>> {
        let route_id = library.library_id.replace('/', "~");
        let mut url = self.endpoint(&[&route_id, "download"]);
        url.query_pairs_mut().append_pair("sha256", &library.sha256);
        let response = self.get(url).await?;
        let bytes = read_response(response, library.size_bytes).await?;
        if bytes.len() != library.size_bytes
            || format!("{:x}", Sha256::digest(&bytes)) != library.sha256
        {
            return Err(LibraryError::new(
                "cloud_checksum",
                "The downloaded ZIP does not match the advertised release",
            ));
        }
        Ok(bytes)
    }
}

async fn read_response(mut response: Response, limit: usize) -> Result<Vec<u8>> {
    if response
        .content_length()
        .is_some_and(|size| size > limit as u64)
    {
        return Err(response_error(
            "The server response exceeds the expected size",
        ));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(network_error)? {
        if chunk.len() > limit - bytes.len() {
            return Err(response_error(
                "The server response exceeds the expected size",
            ));
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

impl Catalog {
    fn get(&self, id: &str) -> Option<&CloudLibrary> {
        self.libraries
            .binary_search_by(|library| library.library_id.as_str().cmp(id))
            .ok()
            .map(|index| &self.libraries[index])
    }

    fn plan(&self, target: &str, locals: &[LibraryInfo]) -> Result<InstallPlan> {
        let root = self.get(target).ok_or_else(|| {
            LibraryError::new(
                "cloud_release_changed",
                "The requested library is no longer in the catalog",
            )
        })?;
        let local: BTreeMap<_, _> = locals
            .iter()
            .map(|library| (library.id.as_str(), library))
            .collect();
        let mut result = InstallPlan::default();
        if let Some(existing) = local.get(target) {
            if existing.release_version > root.release_version && existing.status == "uninstalled" {
                return Err(LibraryError::new(
                    "stale_release",
                    "The server only has an older release",
                ));
            }
            if existing.release_version >= root.release_version && existing.status != "uninstalled"
            {
                return Ok(result);
            }
        }

        enum Step<'a> {
            Require(&'a str, &'a Dependency),
            Enter(&'a CloudLibrary),
            Leave(&'a CloudLibrary),
        }

        let mut pending = vec![Step::Enter(root)];
        let mut active = HashSet::new();
        let mut complete = HashSet::new();
        while let Some(step) = pending.pop() {
            match step {
                Step::Require(required_by, dependency) => {
                    let id = dependency.library_id.as_str();
                    let current = local.get(id);
                    let available = self.get(id);
                    if active.contains(id) {
                        return Err(LibraryError::new(
                            "cloud_cycle",
                            "The server reported a circular dependency",
                        ));
                    }
                    if current.is_some_and(|library| library.status == "disabled") {
                        return Err(LibraryError::new(
                            "missing_prerequisite",
                            format!("Enable the prerequisite package {id} first"),
                        ));
                    }
                    if current.is_some_and(|library| {
                        library.status == "enabled"
                            && library.release_version >= dependency.min_release_version
                    }) {
                        let minimum = result.local_requirements.entry(id.to_owned()).or_default();
                        *minimum = (*minimum).max(dependency.min_release_version);
                    } else if let Some(available) = available.filter(|library| {
                        library.release_version >= dependency.min_release_version
                            && current
                                .is_none_or(|item| item.release_version <= library.release_version)
                    }) {
                        pending.push(Step::Enter(available));
                    } else {
                        result.missing_prerequisites.push(MissingPrerequisite {
                            required_by: required_by.to_owned(),
                            required: dependency.clone(),
                            available_release_version: available
                                .map(|library| library.release_version),
                        });
                    }
                }
                Step::Enter(library) => {
                    let id = library.library_id.as_str();
                    if complete.contains(id) {
                        continue;
                    }
                    active.insert(id);
                    pending.push(Step::Leave(library));
                    pending.extend(
                        library
                            .dependencies
                            .iter()
                            .rev()
                            .map(|dependency| Step::Require(id, dependency)),
                    );
                }
                Step::Leave(library) => {
                    active.remove(library.library_id.as_str());
                    complete.insert(library.library_id.as_str());
                    result.packages.push(library.clone());
                }
            }
        }
        if !result.missing_prerequisites.is_empty() {
            result.packages.clear();
        }
        result
            .local_requirements
            .retain(|id, _| !complete.contains(id.as_str()));
        Ok(result)
    }
}

#[tauri::command]
pub(crate) async fn list_cloud_problem_libraries(app: AppHandle) -> Result<Vec<CloudLibrary>> {
    Ok(CloudClient::from_settings(&app)?.catalog().await?.libraries)
}

async fn make_plan(
    app: AppHandle,
    client: &CloudClient,
    library_id: String,
) -> Result<InstallPlan> {
    let catalog = client.catalog().await?;
    run(app, move |path| {
        let connection = db::open(path)?;
        catalog.plan(&library_id, &db::list_libraries(&connection)?)
    })
    .await
}

fn decode_download(
    bytes: Vec<u8>,
    release: &CloudLibrary,
    remaining: &mut usize,
) -> Result<Package> {
    let mut decoded = zip_package::read_archive_with_budget(Cursor::new(bytes), remaining)?;
    if decoded.len() == 1 {
        let package = decoded.pop().expect("one decoded package");
        if package.library_id == release.library_id
            && package.release_version == release.release_version
            && package.author_id == release.author_id
            && package.kind == release.kind
            && package.dependencies == release.dependencies
            && package.problems.len() as u64 == release.problem_count
        {
            return Ok(package);
        }
    }
    Err(response_error(
        "The ZIP manifest does not match the advertised release",
    ))
}

#[tauri::command]
pub(crate) async fn plan_cloud_problem_library(
    app: AppHandle,
    library_id: String,
) -> Result<InstallPlan> {
    let client = CloudClient::from_settings(&app)?;
    make_plan(app, &client, library_id).await
}

#[tauri::command]
pub(crate) async fn download_cloud_problem_library(
    app: AppHandle,
    library_id: String,
    expected: Vec<String>,
) -> Result<Vec<ImportSummary>> {
    let client = CloudClient::from_settings(&app)?;
    let plan = make_plan(app.clone(), &client, library_id).await?;
    if plan.packages.is_empty()
        || !plan
            .packages
            .iter()
            .map(|item| &item.sha256)
            .eq(expected.iter())
    {
        return Err(LibraryError::new(
            "cloud_release_changed",
            "The installation plan changed. Review it again.",
        ));
    }
    let mut remaining = MAX_IMPORT_BYTES;
    let mut expanded_budget = MAX_IMPORT_BYTES;
    let mut packages = Vec::new();
    for release in plan.packages {
        remaining = remaining
            .checked_sub(release.size_bytes)
            .ok_or_else(super::import::import_too_large)?;
        let bytes = client.download(&release).await?;
        let package = tauri::async_runtime::spawn_blocking(move || {
            let package = decode_download(bytes, &release, &mut expanded_budget)?;
            Ok::<_, LibraryError>((package, expanded_budget))
        })
        .await
        .map_err(|error| LibraryError::new("worker", error.to_string()))??;
        packages.push(package.0);
        expanded_budget = package.1;
    }
    run(app, move |path| {
        db::install_batch_checked(&mut db::open(path)?, packages, |connection| {
            let locals = db::list_libraries(connection)?;
            for (id, version) in plan.local_requirements {
                if !locals.iter().any(|library| {
                    library.id == id
                        && library.status == "enabled"
                        && library.release_version >= version
                }) {
                    return Err(LibraryError::new(
                        "cloud_release_changed",
                        "An installed prerequisite changed during download",
                    ));
                }
            }
            Ok(())
        })
    })
    .await
}

#[cfg(test)]
mod tests {
    use std::{
        io::{BufRead, BufReader, Write},
        net::TcpListener,
        thread,
    };

    use serde_json::json;

    use super::*;

    fn release(id: &str, version: i64, dependencies: &[(&str, i64)]) -> CloudLibrary {
        serde_json::from_value(json!({
            "libraryId": id, "name": {"en": id}, "releaseVersion": version, "problemCount": 0,
            "formatVersion": 1, "kind": "problem-library", "authorId": package_namespace(id).unwrap(),
            "dependencies": dependencies.iter().map(|(id, version)| json!({
                "libraryId": id, "minReleaseVersion": version,
            })).collect::<Vec<_>>(), "sizeBytes": 1, "sha256": "0".repeat(64),
        }))
        .unwrap()
    }

    #[test]
    fn plan_orders_dependencies_and_reuses_a_sufficient_local_release() -> Result<()> {
        let catalog = Catalog {
            libraries: vec![
                release("test/base", 1, &[]),
                release("test/left", 1, &[("test/base", 2)]),
                release("test/right", 1, &[("test/base", 1)]),
                release("test/top", 1, &[("test/left", 1), ("test/right", 1)]),
            ],
        };
        let missing = catalog.plan("test/top", &[])?;
        assert!(missing.packages.is_empty());
        assert_eq!(missing.missing_prerequisites[0].required_by, "test/left");
        assert_eq!(
            missing.missing_prerequisites[0].available_release_version,
            Some(1)
        );

        let mut local = LibraryInfo {
            id: "test/base".into(),
            kind: "problem-library".into(),
            dependencies: vec![],
            name: LocalizedText {
                zh_cn: None,
                en: Some("Base".into()),
            },
            author_id: "test".into(),
            author_name: None,
            release_version: 2,
            status: "enabled".into(),
            problem_count: 0,
        };
        let plan = catalog.plan("test/top", std::slice::from_ref(&local))?;
        assert_eq!(
            plan.packages
                .iter()
                .map(|item| item.library_id.as_str())
                .collect::<Vec<_>>(),
            ["test/left", "test/right", "test/top"]
        );
        assert_eq!(plan.local_requirements["test/base"], 2);
        local.status = "disabled".into();
        let failure = catalog
            .plan("test/top", &[local])
            .err()
            .expect("disabled prerequisite must block installation");
        assert_eq!(failure.code, "missing_prerequisite");
        Ok(())
    }

    #[test]
    fn download_uses_the_base_path_and_verifies_the_advertised_digest() -> Result<()> {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind local fixture");
        let address = listener.local_addr().unwrap();
        let served = thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            socket
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            let mut input = BufReader::new(&mut socket);
            let mut line = String::new();
            input.read_line(&mut line).unwrap();
            assert_eq!(
                line.trim(),
                format!(
                    "GET /catalog/api/libraries/publisher~base/download?sha256={} HTTP/1.1",
                    "0".repeat(64)
                )
            );
            while !line.trim().is_empty() {
                line.clear();
                input.read_line(&mut line).unwrap();
            }
            socket
                .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 1\r\nConnection: close\r\n\r\nX")
                .unwrap();
        });
        let client = CloudClient::new(Url::parse(&format!("http://{address}/catalog")).unwrap())?;
        let release = release("publisher/base", 1, &[]);
        let outcome = tauri::async_runtime::block_on(client.download(&release));
        assert_eq!(outcome.unwrap_err().code, "cloud_checksum");
        served.join().unwrap();
        Ok(())
    }

    #[test]
    fn an_installed_cloud_library_can_be_updated_with_the_normal_importer() -> Result<()> {
        let folder = tempfile::tempdir().unwrap();
        let mut db = db::open(&folder.path().join(db::DATABASE_FILE))?;
        for version in [1, 2] {
            let release = release("test/base", version, &[]);
            let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
            zip.start_file(
                "wrapped/manifest.json",
                zip::write::SimpleFileOptions::default(),
            )
            .unwrap();
            zip.write_all(
                &serde_json::to_vec(&json!({
                    "formatVersion": 1, "kind": "problem-library", "libraryId": "test/base",
                    "name": { "en": "Base" }, "releaseVersion": version, "problems": [],
                }))
                .unwrap(),
            )
            .unwrap();
            let mut budget = MAX_IMPORT_BYTES;
            let downloaded =
                decode_download(zip.finish().unwrap().into_inner(), &release, &mut budget)?;
            let summary = db::install_batch(&mut db, vec![downloaded])?;
            assert_eq!(summary[0].library.release_version, version);
        }
        assert_eq!(db::list_libraries(&db)?[0].release_version, 2);
        Ok(())
    }
}
