use std::{fs, path::Path};

use rusqlite::Connection;
use serde_json::{json, Value};
use tempfile::TempDir;

use super::{
    db::{self, ImportSummary, LibraryStatus},
    package::{self, PackageFile},
    personal::{self, CollectionRequest},
    query::{self, Dimension, PersonalScope, ProblemQuery},
    Result,
};

const BASICS: &str = "demo/example-basics";
const GRAPHS: &str = "demo/example-graphs";
const RANGE_SUMS: &str = "demo/example-basics:1";
const PARENTHESIS_DEPTH: &str = "demo/example-basics:2";
const COMPONENTS: &str = "demo/example-graphs:1";

fn fixture_files(library: &str) -> Vec<PackageFile> {
    let (mut manifest, documents): (Value, &[(&str, &str)]) = match library {
        BASICS => (
            json!({
                "name": {"zhCN": "基础算法示例库", "en": "Basic Algorithms Example Library"},
                "archives": [
                    {"id": "algorithms", "name": {"en": "Basic Algorithms"}},
                    {"id": "sequences", "parentId": "algorithms", "name": {"en": "Sequences"}}
                ],
                "tags": [
                    {"id": "prefix-sums", "name": {"zhCN": "前缀和", "en": "Prefix Sums"}},
                    {"id": "scan", "name": {"zhCN": "线性扫描", "en": "Linear Scan"}}
                ],
                "problems": [
                    {
                        "sequence": 1, "folder": "range-sums", "rating": 900,
                        "archiveId": "sequences", "tags": ["prefix-sums"],
                        "title": {"zhCN": "区间求和", "en": "Range Sums"},
                        "solutions": [{"id": "prefix-sums", "title": {"zhCN": "前缀和", "en": "Prefix Sums"}}]
                    },
                    {
                        "sequence": 2, "folder": "parenthesis-depth", "rating": 800,
                        "archiveId": "sequences", "tags": ["scan"],
                        "title": {"zhCN": "括号深度", "en": "Parenthesis Depth"},
                        "solutions": [{"id": "counter", "title": {"zhCN": "维护深度", "en": "Track the Depth"}}]
                    }
                ]
            }),
            &[
                ("range-sums/statement.zh-cn.md", "求区间和，包含两端。"),
                (
                    "range-sums/statement.en.md",
                    "Sum each interval with inclusive endpoints.",
                ),
                ("range-sums/solution.zh-cn.md", "用前缀和求区间和。"),
                ("range-sums/solution.en.md", "Subtract the prefix sums."),
                (
                    "parenthesis-depth/statement.zh-cn.md",
                    "求括号序列的最大深度。",
                ),
                (
                    "parenthesis-depth/statement.en.md",
                    "Find the maximum nesting depth.",
                ),
                (
                    "parenthesis-depth/solution.zh-cn.md",
                    "扫描时维护当前深度。",
                ),
                (
                    "parenthesis-depth/solution.en.md",
                    "Track the current depth while scanning.",
                ),
            ],
        ),
        GRAPHS => (
            json!({
                "name": {"zhCN": "图论示例库", "en": "Graph Theory Example Library"},
                "archives": [{"id": "graphs", "name": {"en": "Graph Theory"}}],
                "tags": [{"id": "traversal", "name": {"zhCN": "图遍历", "en": "Graph Traversal"}}],
                "problems": [{
                    "sequence": 1, "folder": "connected-components", "rating": 1000,
                    "archiveId": "graphs", "tags": ["traversal"],
                    "title": {"zhCN": "连通分量", "en": "Connected Components"},
                    "solutions": [{"id": "traversal", "title": {"zhCN": "逐个遍历分量", "en": "Traverse Each Component"}}]
                }]
            }),
            &[
                (
                    "connected-components/statement.zh-cn.md",
                    "求无向图的连通分量数。",
                ),
                (
                    "connected-components/statement.en.md",
                    "Count the connected components.",
                ),
                (
                    "connected-components/solution.zh-cn.md",
                    "从未访问的顶点开始遍历。",
                ),
                (
                    "connected-components/solution.en.md",
                    "Traverse from each unvisited vertex.",
                ),
            ],
        ),
        _ => panic!("unknown test library {library}"),
    };
    manifest["formatVersion"] = json!(1);
    manifest["kind"] = json!("problem-library");
    manifest["libraryId"] = json!(library);
    manifest["releaseVersion"] = json!(1);
    manifest["authorName"] = json!({"zhCN": "示例作者", "en": "Example Author"});

    let mut files = vec![PackageFile {
        path: package::MANIFEST_PATH.into(),
        text: manifest.to_string(),
    }];
    files.extend(documents.iter().map(|&(path, text)| PackageFile {
        path: path.into(),
        text: text.into(),
    }));
    files
}

fn package_files(root: &Path) -> Vec<PackageFile> {
    fn read_directory(root: &Path, directory: &Path, files: &mut Vec<PackageFile>) {
        for entry in fs::read_dir(directory).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                read_directory(root, &path, files);
            } else {
                files.push(PackageFile {
                    path: path
                        .strip_prefix(root)
                        .unwrap()
                        .to_str()
                        .unwrap()
                        .replace('\\', "/"),
                    text: fs::read_to_string(&path).unwrap(),
                });
            }
        }
    }

    let mut files = Vec::new();
    read_directory(root, root, &mut files);
    files.sort_by(|left, right| left.path.cmp(&right.path));
    files
}

fn edit_manifest(files: &mut [PackageFile], update: impl FnOnce(&mut Value)) {
    let file = files
        .iter_mut()
        .find(|file| file.path == "manifest.json")
        .unwrap();
    let mut manifest = serde_json::from_str(&file.text).unwrap();
    update(&mut manifest);
    file.text = manifest.to_string();
}

fn graph_fixture_with_sequences_archive() -> Vec<PackageFile> {
    let mut files = fixture_files(GRAPHS);
    edit_manifest(&mut files, |manifest| {
        manifest["archives"][0]["id"] = json!("sequences");
        manifest["problems"][0]["archiveId"] = json!("sequences");
    });
    files
}

fn replace_text(files: &mut [PackageFile], path: &str, text: &str) {
    files
        .iter_mut()
        .find(|file| file.path == path)
        .unwrap()
        .text = text.to_owned();
}

fn single_problem_release(version: i64, statement: &str) -> Vec<PackageFile> {
    let mut files = fixture_files(BASICS);
    files.retain(|file| !file.path.starts_with("parenthesis-depth/"));
    edit_manifest(&mut files, |manifest| {
        manifest["releaseVersion"] = json!(version);
        manifest["problems"].as_array_mut().unwrap().truncate(1);
    });
    replace_text(&mut files, "range-sums/statement.en.md", statement);
    files
}

fn test_database() -> (TempDir, Connection) {
    let directory = tempfile::tempdir().unwrap();
    let connection = db::open(&directory.path().join(db::DATABASE_FILE)).unwrap();
    (directory, connection)
}

#[cfg(desktop)]
#[test]
fn resolves_shared_nodes_when_installing_the_public_examples() {
    use std::io::Write;

    let (directory, mut connection) = test_database();
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/problem-libraries");
    let contest = "haloneko/contest-archives";
    let shenyang = "haloneko/icpc-2026-shenyang";
    let tag = "haloneko/algorithm-tags:graph-traversal";
    let alone = super::local_directory::read_directory(&root.join("icpc-2026-shenyang")).unwrap();
    assert_eq!(
        db::install_batch(&mut connection, alone).unwrap_err().code,
        "missing_prerequisite"
    );
    assert!(db::list_libraries(&connection).unwrap().is_empty());

    let mut broken = super::local_directory::read_directory(&root).unwrap();
    let shenyang_package = broken
        .iter_mut()
        .find(|package| package.library_id == shenyang)
        .unwrap();
    shenyang_package
        .mounts
        .tags
        .get_mut("graph-walk")
        .unwrap()
        .node_id = "missing".into();
    assert_eq!(
        db::install_batch(&mut connection, broken).unwrap_err().code,
        "invalid_mount"
    );
    assert!(db::list_libraries(&connection).unwrap().is_empty());

    let mut packages = Vec::new();
    for name in [
        "icpc-2026-shenyang",
        "example-library",
        "contest-archives",
        "algorithm-tags",
    ] {
        let path = directory.path().join(format!("{name}.zip"));
        let mut zip = zip::ZipWriter::new(fs::File::create(&path).unwrap());
        for file in package_files(&root.join(name).join("library")) {
            zip.start_file(
                format!("library/{}", file.path),
                zip::write::SimpleFileOptions::default(),
            )
            .unwrap();
            zip.write_all(file.text.as_bytes()).unwrap();
        }
        drop(zip.finish().unwrap());
        packages.extend(super::zip_package::read_zip(&path).unwrap());
    }
    db::install_batch(&mut connection, packages).unwrap();
    let all_archives = navigation(&connection, Dimension::Archives, None, None);
    let icpc = format!("{contest}:icpc");
    let icpc_root = all_archives
        .as_array()
        .unwrap()
        .iter()
        .find(|node| node["id"] == icpc)
        .unwrap();
    assert_eq!(icpc_root["subtreeProblemCount"], 8);
    let scoped = archives(&connection, shenyang, None);
    assert_eq!(scoped[0]["id"], icpc);
    assert_eq!(scoped[0]["subtreeProblemCount"], 8);
    assert_eq!(
        listed_ids(
            &connection,
            ProblemQuery {
                library_id: Some(shenyang.into()),
                archive_id: Some(icpc),
                include_descendants: true,
                ..ProblemQuery::default()
            }
        )
        .len(),
        8
    );
    assert_eq!(
        listed_ids(
            &connection,
            ProblemQuery {
                tag_id: Some(tag.into()),
                ..ProblemQuery::default()
            }
        ),
        [
            "haloneko/example-library:2",
            "haloneko/icpc-2026-shenyang:8"
        ]
    );
    let groups = navigation(
        &connection,
        Dimension::Tags,
        None,
        Some("haloneko/algorithm-tags:graph-theory"),
    );
    let graph = groups
        .as_array()
        .unwrap()
        .iter()
        .find(|group| group["id"] == tag)
        .unwrap();
    assert_eq!(graph["problemCount"], 2);

    let mut tag_package = vec![PackageFile {
        path: "manifest.json".into(),
        text: fs::read_to_string(root.join("algorithm-tags/library/manifest.json")).unwrap(),
    }];
    edit_manifest(&mut tag_package, |manifest| {
        manifest["releaseVersion"] = json!(manifest["releaseVersion"].as_i64().unwrap() + 1);
        let graph = manifest["tags"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .find(|node| node["id"] == "graph-traversal")
            .unwrap();
        graph["name"]["en"] = json!("Traversing graphs");
    });
    install(&mut connection, tag_package).unwrap();
    let graph_problem = detail(&connection, "haloneko/example-library:2", None);
    assert_eq!(graph_problem["tags"][0]["name"]["en"], "Traversing graphs");
    assert_eq!(
        db::set_library_status(&mut connection, contest, LibraryStatus::Uninstalled)
            .unwrap_err()
            .code,
        "package_in_use"
    );
}

fn scoped_archive(id: &str, version: i64, nodes: Value) -> PackageFile {
    PackageFile {
        path: "manifest.json".into(),
        text: json!({
            "formatVersion": 1, "kind": "archive-library", "libraryId": id,
            "name": {"en": "Archive"}, "releaseVersion": version,
            "archives": nodes
        })
        .to_string(),
    }
}

#[test]
fn namespaced_author_nickname_changes_without_a_new_problem_version() {
    let (_directory, mut connection) = test_database();
    let release = |version, nickname| {
        let mut files = fixture_files(GRAPHS);
        edit_manifest(&mut files, |manifest| {
            manifest["libraryId"] = json!("curator/graph-problems");
            manifest["releaseVersion"] = json!(version);
            manifest["authorName"] = json!({"en": nickname});
        });
        files
    };
    let first = install(&mut connection, release(1, "Original nickname")).unwrap();
    assert_eq!(first.library.author_id, "curator");
    let id = "curator/graph-problems:1";
    assert_eq!(
        detail(&connection, id, None)["authorName"]["en"],
        "Original nickname"
    );

    let updated = install(&mut connection, release(2, "New nickname")).unwrap();
    assert_eq!((updated.updated, updated.unchanged), (0, 1));
    let problem = detail(&connection, id, None);
    assert_eq!(problem["contentVersion"], 1);
    assert_eq!(problem["authorId"], "curator");
    assert_eq!(problem["authorName"]["en"], "New nickname");

    let mut spoofed = release(3, "New nickname");
    edit_manifest(&mut spoofed, |manifest| {
        manifest["authorId"] = json!("different")
    });
    assert_eq!(
        install(&mut connection, spoofed).unwrap_err().code,
        "invalid_package"
    );
}

#[test]
fn isolates_archive_ids_and_rejects_retired_nodes() {
    let (_directory, mut connection) = test_database();
    let install_archive = |connection: &mut Connection, id, version, nodes| {
        install(connection, vec![scoped_archive(id, version, nodes)])
    };
    let a = "first/contest";
    let b = "first/other";
    install_archive(
        &mut connection,
        a,
        1,
        json!([{"id": "round", "name": {"en": "First"}}]),
    )
    .unwrap();
    install_archive(
        &mut connection,
        b,
        1,
        json!([{"id": "round", "name": {"en": "Second"}}]),
    )
    .unwrap();
    assert_eq!(archives(&connection, a, None)[0]["name"]["en"], "First");
    assert_eq!(archives(&connection, b, None)[0]["name"]["en"], "Second");
    install_archive(&mut connection, a, 2, json!([])).unwrap();
    assert_eq!(
        install_archive(
            &mut connection,
            a,
            3,
            json!([{"id": "round", "name": {"en": "Reused"}}]),
        )
        .unwrap_err()
        .code,
        "retired_node"
    );
    assert_eq!(archives(&connection, a, None), json!([]));
}

fn install(connection: &mut Connection, files: Vec<PackageFile>) -> Result<ImportSummary> {
    db::install(connection, package::read_package(files)?)
}

fn detail(connection: &Connection, id: &str, version: Option<i64>) -> Value {
    serde_json::to_value(query::get_problem(connection, id, version).unwrap()).unwrap()
}

fn navigation(
    connection: &Connection,
    dimension: Dimension,
    library: Option<&str>,
    parent: Option<&str>,
) -> Value {
    serde_json::to_value(
        query::navigation_children(connection, dimension, library, parent).unwrap(),
    )
    .unwrap()
}

fn archives(connection: &Connection, library: &str, parent: Option<&str>) -> Value {
    navigation(connection, Dimension::Archives, Some(library), parent)
}

fn listed_ids(connection: &Connection, filters: ProblemQuery) -> Vec<String> {
    page_ids(query::list_problems(connection, filters).unwrap())
}

fn page_ids(page: query::ProblemPage) -> Vec<String> {
    serde_json::to_value(page).unwrap()["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item["id"].as_str().unwrap().to_owned())
        .collect()
}

#[test]
fn lists_problems_in_numeric_id_order_across_pages_and_libraries() {
    let (_directory, mut connection) = test_database();
    install(&mut connection, fixture_files(GRAPHS)).unwrap();
    let mut basics = fixture_files(BASICS);
    basics.retain(|file| !file.path.starts_with("parenthesis-depth/"));
    edit_manifest(&mut basics, |manifest| {
        let template = manifest["problems"][0].clone();
        manifest["problems"] = Value::Array(
            (1..=52)
                .rev()
                .map(|sequence| {
                    let mut problem = template.clone();
                    problem["sequence"] = json!(sequence);
                    problem
                })
                .collect(),
        );
    });
    install(&mut connection, basics).unwrap();

    let first = query::list_problems(&connection, ProblemQuery::default()).unwrap();
    assert_eq!(first.next_cursor.as_deref(), Some("demo/example-basics:50"));
    let after = first.next_cursor.clone();
    assert_eq!(
        page_ids(first),
        (1..=50)
            .map(|sequence| format!("{BASICS}:{sequence}"))
            .collect::<Vec<_>>()
    );
    let second = query::list_problems(
        &connection,
        ProblemQuery {
            after,
            ..Default::default()
        },
    )
    .unwrap();
    assert!(second.next_cursor.is_none());
    assert_eq!(
        page_ids(second),
        [
            "demo/example-basics:51",
            "demo/example-basics:52",
            COMPONENTS
        ]
    );
}

#[test]
fn installs_two_bilingual_libraries_with_independent_releases() {
    let (_directory, mut connection) = test_database();
    let basics = install(&mut connection, fixture_files(BASICS)).unwrap();
    assert_eq!((basics.inserted, basics.library.problem_count), (2, 2));
    let graphs = install(&mut connection, graph_fixture_with_sequences_archive()).unwrap();
    assert_eq!((graphs.inserted, graphs.library.problem_count), (1, 1));

    let mut reordered = fixture_files(BASICS);
    reordered.reverse();
    let replay = install(&mut connection, reordered).unwrap();
    assert!(replay.replayed);
    assert_eq!(replay.library.problem_count, 2);
    assert_eq!(
        (replay.inserted, replay.updated, replay.unchanged),
        (0, 0, 2)
    );

    let libraries = db::list_libraries(&connection).unwrap();
    assert_eq!(
        libraries
            .iter()
            .map(|entry| (
                entry.id.as_str(),
                entry.release_version,
                entry.problem_count
            ))
            .collect::<Vec<_>>(),
        [(BASICS, 1, 2), (GRAPHS, 1, 1)]
    );
    let serialized = serde_json::to_value(&libraries[0]).unwrap();
    assert_eq!(serialized["problemCount"], 2);
    assert_eq!(
        serialized["name"],
        json!({
            "zhCN": "基础算法示例库", "en": "Basic Algorithms Example Library"
        })
    );

    let basic = detail(&connection, RANGE_SUMS, None);
    assert_eq!(basic["id"], RANGE_SUMS);
    assert_eq!(
        basic["title"],
        json!({ "zhCN": "区间求和", "en": "Range Sums" })
    );
    assert_eq!(
        basic["authorName"],
        json!({ "zhCN": "示例作者", "en": "Example Author" })
    );
    assert!(basic["statement"]["zhCN"]
        .as_str()
        .unwrap()
        .contains("包含两端"));
    assert!(basic["statement"]["en"]
        .as_str()
        .unwrap()
        .contains("inclusive"));
    assert_eq!(
        basic["solutions"][0]["title"],
        json!({ "zhCN": "前缀和", "en": "Prefix Sums" })
    );
    assert!(basic["solutions"][0]["body"]["zhCN"]
        .as_str()
        .unwrap()
        .contains("前缀和"));
    assert!(basic["solutions"][0]["body"]["en"]
        .as_str()
        .unwrap()
        .contains("prefix sums"));
    assert_eq!(basic["archiveId"], format!("{BASICS}:sequences"));
    assert_eq!(basic["rating"], 900);

    let graph = detail(&connection, COMPONENTS, None);
    assert_eq!(
        graph["title"],
        json!({ "zhCN": "连通分量", "en": "Connected Components" })
    );
    assert_eq!(graph["contentVersion"], 1);
    assert_eq!(graph["authorId"], basic["authorId"]);
    assert_eq!(graph["sequence"], basic["sequence"]);

    assert_eq!(
        listed_ids(&connection, ProblemQuery::default()),
        [RANGE_SUMS, PARENTHESIS_DEPTH, COMPONENTS]
    );
    assert_eq!(
        listed_ids(
            &connection,
            ProblemQuery {
                library_id: Some(BASICS.to_owned()),
                tag_id: Some(format!("{BASICS}:prefix-sums")),
                ..ProblemQuery::default()
            }
        ),
        [RANGE_SUMS]
    );
    let roots = archives(&connection, BASICS, None);
    assert_eq!(roots[0]["id"], format!("{BASICS}:algorithms"));
    assert_eq!(roots[0]["problemCount"], 0);
    assert_eq!(roots[0]["subtreeProblemCount"], 2);

    let children = archives(&connection, BASICS, Some(&format!("{BASICS}:algorithms")));
    assert_eq!(children[0]["id"], format!("{BASICS}:sequences"));
    assert_eq!(children[0]["problemCount"], 2);
    assert_eq!(children[0]["subtreeProblemCount"], 2);

    let graph_roots = archives(&connection, GRAPHS, None);
    assert_eq!(graph_roots[0]["id"], format!("{GRAPHS}:sequences"));
    assert_eq!(graph_roots[0]["subtreeProblemCount"], 1);
}

#[test]
fn counts_each_problem_once_across_descendant_tags() {
    let (_directory, mut connection) = test_database();
    let mut files = fixture_files(BASICS);
    edit_manifest(&mut files, |manifest| {
        let tags = manifest["tags"].as_array_mut().unwrap();
        for tag in tags.iter_mut() {
            tag["parentId"] = json!("sequences");
        }
        tags.push(json!({"id": "sequences", "name": {"en": "Sequences"}}));
        manifest["problems"][0]["tags"] = json!(["sequences", "prefix-sums", "scan"]);
    });
    install(&mut connection, files).unwrap();

    let roots = navigation(&connection, Dimension::Tags, None, None);
    let sequences = format!("{BASICS}:sequences");
    assert_eq!(roots[0]["id"], sequences);
    assert_eq!(roots[0]["problemCount"], 1);
    assert_eq!(roots[0]["subtreeProblemCount"], 2);

    let list = |include_descendants| {
        listed_ids(
            &connection,
            ProblemQuery {
                tag_id: Some(sequences.clone()),
                include_descendants,
                ..ProblemQuery::default()
            },
        )
    };
    assert_eq!(list(false), [RANGE_SUMS]);
    assert_eq!(list(true), [RANGE_SUMS, PARENTHESIS_DEPTH]);
}

#[test]
fn groups_local_tags_without_merging_same_ids_across_libraries() {
    let (_directory, mut connection) = test_database();
    let shared_tag = "prefix-sums";
    let basics_tag = format!("{BASICS}:{shared_tag}");
    let graphs_tag = format!("{GRAPHS}:{shared_tag}");
    let scan_tag = format!("{BASICS}:scan");
    let mut graph = fixture_files(GRAPHS);
    edit_manifest(&mut graph, |manifest| {
        manifest["tags"].as_array_mut().unwrap().push(json!({
            "id": shared_tag,
            "name": { "en": "Graph Prefix Sums" }
        }));
        manifest["problems"][0]["tags"] = json!(["traversal", shared_tag]);
    });
    install(&mut connection, graph).unwrap();

    let mut basics = fixture_files(BASICS);
    edit_manifest(&mut basics, |manifest| {
        manifest["problems"][0]["tags"] = json!([shared_tag, "scan"]);
        manifest["problems"][1]["tags"] = json!([]);
    });
    install(&mut connection, basics).unwrap();

    let groups =
        |connection: &Connection, library| navigation(connection, Dimension::Tags, library, None);
    let untagged = json!({ "id": null, "name": null, "problemCount": 1, "subtreeProblemCount": 1 });
    assert_eq!(
        groups(&connection, None),
        json!([
            { "id": basics_tag, "name": { "zhCN": "前缀和", "en": "Prefix Sums" }, "problemCount": 1, "subtreeProblemCount": 1 },
            { "id": scan_tag, "name": { "zhCN": "线性扫描", "en": "Linear Scan" }, "problemCount": 1, "subtreeProblemCount": 1 },
            { "id": graphs_tag, "name": { "zhCN": null, "en": "Graph Prefix Sums" }, "problemCount": 1, "subtreeProblemCount": 1 },
            { "id": format!("{GRAPHS}:traversal"), "name": { "zhCN": "图遍历", "en": "Graph Traversal" }, "problemCount": 1, "subtreeProblemCount": 1 },
            untagged
        ])
    );
    assert_eq!(
        groups(&connection, Some(GRAPHS))[0],
        json!({ "id": graphs_tag, "name": { "zhCN": null, "en": "Graph Prefix Sums" }, "problemCount": 1, "subtreeProblemCount": 1 })
    );
    assert_eq!(
        listed_ids(
            &connection,
            ProblemQuery {
                tag_id: Some(basics_tag),
                ..ProblemQuery::default()
            }
        ),
        [RANGE_SUMS]
    );
    assert_eq!(
        listed_ids(
            &connection,
            ProblemQuery {
                tag_id: Some(graphs_tag.clone()),
                ..ProblemQuery::default()
            }
        ),
        [COMPONENTS]
    );
    assert_eq!(
        listed_ids(
            &connection,
            ProblemQuery {
                untagged: true,
                ..ProblemQuery::default()
            }
        ),
        [PARENTHESIS_DEPTH]
    );
    assert_eq!(
        query::list_problems(
            &connection,
            ProblemQuery {
                tag_id: Some(shared_tag.to_owned()),
                untagged: true,
                ..ProblemQuery::default()
            }
        )
        .unwrap_err()
        .code,
        "invalid_query"
    );

    let mut update = single_problem_release(2, "Updated range sums statement.");
    edit_manifest(&mut update, |manifest| {
        manifest["problems"][0]["tags"] = json!([]);
    });
    install(&mut connection, update).unwrap();
    assert_eq!(groups(&connection, Some(BASICS)), json!([untagged]));
    db::set_library_status(&mut connection, GRAPHS, LibraryStatus::Disabled).unwrap();
    assert_eq!(groups(&connection, None), json!([untagged]));
    assert_eq!(groups(&connection, Some(GRAPHS)), json!([]));
    assert!(listed_ids(
        &connection,
        ProblemQuery {
            tag_id: Some(graphs_tag),
            ..ProblemQuery::default()
        }
    )
    .is_empty());
}

#[test]
fn records_the_organizer_in_an_empty_library_release() {
    let (_directory, mut connection) = test_database();
    let mut files = fixture_files(BASICS);
    files.retain(|file| file.path == "manifest.json");
    edit_manifest(&mut files, |manifest| manifest["problems"] = json!([]));

    let imported = install(
        &mut connection,
        vec![PackageFile {
            path: files[0].path.clone(),
            text: files[0].text.clone(),
        }],
    )
    .unwrap();
    assert_eq!(imported.inserted, 0);
    assert_eq!(imported.library.author_id, "demo");
    assert_eq!(imported.library.problem_count, 0);

    let listed = db::list_libraries(&connection).unwrap();
    assert_eq!(listed[0].problem_count, 0);
    let name = listed[0].author_name.as_ref().unwrap();
    assert_eq!(name.zh_cn.as_deref(), Some("示例作者"));
    assert_eq!(name.en.as_deref(), Some("Example Author"));

    edit_manifest(&mut files, |manifest| {
        manifest["authorName"]["en"] = json!("Different Author");
    });
    assert_eq!(
        install(&mut connection, files).unwrap_err().code,
        "release_conflict"
    );
}

#[test]
fn uncategorized_and_unarchived_buckets_follow_the_current_release() {
    let (_directory, mut connection) = test_database();
    install(&mut connection, fixture_files(BASICS)).unwrap();
    let mut graph = fixture_files(GRAPHS);
    edit_manifest(&mut graph, |manifest| {
        let problem = manifest["problems"][0].as_object_mut().unwrap();
        problem.remove("archiveId");
        problem.remove("tags");
    });
    install(&mut connection, graph).unwrap();
    for scope in [None, Some(GRAPHS), Some(BASICS)] {
        for dimension in [Dimension::Archives, Dimension::Tags] {
            let roots = navigation(&connection, dimension, scope, None);
            let bucket = roots
                .as_array()
                .unwrap()
                .iter()
                .find(|node| node["id"].is_null());
            if scope == Some(BASICS) {
                assert!(bucket.is_none());
            } else {
                assert_eq!(bucket.unwrap()["subtreeProblemCount"], 1);
            }
        }
    }
    assert_eq!(
        listed_ids(
            &connection,
            ProblemQuery {
                unarchived: true,
                ..Default::default()
            }
        ),
        [COMPONENTS]
    );
    assert_eq!(
        listed_ids(
            &connection,
            ProblemQuery {
                untagged: true,
                ..Default::default()
            }
        ),
        [COMPONENTS]
    );
    let mut update = fixture_files(GRAPHS);
    edit_manifest(&mut update, |manifest| {
        manifest["releaseVersion"] = json!(2)
    });
    install(&mut connection, update).unwrap();
    for dimension in [Dimension::Archives, Dimension::Tags] {
        let roots = navigation(&connection, dimension, None, None);
        assert!(roots
            .as_array()
            .unwrap()
            .iter()
            .all(|node| !node["id"].is_null()));
    }
}

#[test]
fn archive_problem_lists_can_include_descendants() {
    let (_directory, mut connection) = test_database();
    install(&mut connection, fixture_files(BASICS)).unwrap();
    install(&mut connection, graph_fixture_with_sequences_archive()).unwrap();

    let problems = |filters| listed_ids(&connection, serde_json::from_value(filters).unwrap());
    assert!(
        problems(json!({ "libraryId": BASICS, "archiveId": format!("{BASICS}:algorithms") }))
            .is_empty()
    );
    assert_eq!(
        problems(json!({
            "libraryId": BASICS, "archiveId": format!("{BASICS}:algorithms"), "includeDescendants": true
        })),
        [RANGE_SUMS, PARENTHESIS_DEPTH]
    );
    let direct_child =
        problems(json!({ "libraryId": BASICS, "archiveId": format!("{BASICS}:sequences") }));
    assert_eq!(direct_child, [RANGE_SUMS, PARENTHESIS_DEPTH]);
    assert_eq!(
        problems(json!({
            "libraryId": BASICS, "archiveId": format!("{BASICS}:sequences"), "includeDescendants": true
        })),
        direct_child
    );
    assert_eq!(
        problems(json!({
            "libraryId": BASICS, "archiveId": format!("{BASICS}:algorithms"), "includeDescendants": true,
            "keyword": "Range Sums"
        })),
        [RANGE_SUMS]
    );
}

#[test]
fn full_releases_remove_omitted_problems_and_later_releases_can_restore_them() {
    let (_directory, mut connection) = test_database();
    install(&mut connection, fixture_files(BASICS)).unwrap();
    install(&mut connection, fixture_files(GRAPHS)).unwrap();
    let original = detail(&connection, RANGE_SUMS, None);

    let revised = "Return the inclusive sum for each query.";
    let full = install(&mut connection, single_problem_release(2, revised)).unwrap();
    assert_eq!((full.updated, full.removed), (1, 1));
    assert_eq!(full.library.problem_count, 1);
    let replay = install(&mut connection, single_problem_release(2, revised)).unwrap();
    assert!(replay.replayed);
    assert_eq!(replay.library.problem_count, 1);
    assert_eq!(
        detail(&connection, RANGE_SUMS, None)["statement"]["en"],
        revised
    );
    assert_eq!(
        detail(&connection, RANGE_SUMS, Some(1))["statement"],
        original["statement"]
    );
    assert_eq!(detail(&connection, RANGE_SUMS, None)["contentVersion"], 2);
    assert_eq!(
        detail(&connection, PARENTHESIS_DEPTH, None)["removed"],
        true
    );
    assert_eq!(
        listed_ids(&connection, ProblemQuery::default()),
        [RANGE_SUMS, COMPONENTS]
    );
    assert_eq!(
        archives(&connection, BASICS, None)[0]["subtreeProblemCount"],
        1
    );

    let mut restored_files = fixture_files(BASICS);
    edit_manifest(&mut restored_files, |manifest| {
        manifest["releaseVersion"] = json!(3)
    });
    replace_text(&mut restored_files, "range-sums/statement.en.md", revised);
    let restored = install(&mut connection, restored_files).unwrap();
    assert_eq!(restored.library.problem_count, 2);
    assert_eq!(
        (restored.updated, restored.restored, restored.inserted),
        (0, 1, 0)
    );
    let problem = detail(&connection, PARENTHESIS_DEPTH, None);
    assert_eq!(problem["id"], PARENTHESIS_DEPTH);
    assert_eq!(problem["removed"], false);
    assert_eq!(problem["contentVersion"], 1);
    assert_eq!(detail(&connection, COMPONENTS, None)["contentVersion"], 1);
    assert_eq!(
        archives(&connection, BASICS, None)[0]["subtreeProblemCount"],
        2
    );
}

#[test]
fn rejects_conflicting_older_and_incomplete_packages_without_mutating_data() {
    let (_directory, mut connection) = test_database();
    install(&mut connection, fixture_files(BASICS)).unwrap();
    install(
        &mut connection,
        single_problem_release(2, "Previously installed text."),
    )
    .unwrap();
    let snapshot = detail(&connection, RANGE_SUMS, None);

    let conflicting = single_problem_release(2, "Different text at the same release.");
    assert_eq!(
        install(&mut connection, conflicting).unwrap_err().code,
        "release_conflict"
    );
    assert_eq!(
        install(&mut connection, fixture_files(BASICS))
            .unwrap_err()
            .code,
        "stale_release"
    );

    let mut missing_statement = single_problem_release(3, "Newer text.");
    missing_statement.retain(|file| file.path != "range-sums/statement.zh-cn.md");
    assert_eq!(
        install(&mut connection, missing_statement)
            .unwrap_err()
            .code,
        "invalid_package"
    );

    assert_eq!(
        db::list_libraries(&connection).unwrap()[0].release_version,
        2
    );
    assert_eq!(detail(&connection, RANGE_SUMS, None), snapshot);
    assert_eq!(
        detail(&connection, PARENTHESIS_DEPTH, None)["removed"],
        true
    );
}

#[cfg(desktop)]
#[test]
fn installs_from_native_directory_and_zip_paths() {
    use std::io::Write;

    let directory = tempfile::tempdir().unwrap();
    let database = directory.path().join(db::DATABASE_FILE);
    let folder = directory.path().join("example-basics");
    for file in fixture_files(BASICS) {
        let path = folder.join(file.path);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, file.text).unwrap();
    }
    let source = super::infer_import_source(&folder).unwrap();
    assert!(matches!(source, super::ImportSource::Directory));
    let imported = super::install_from_path(&database, &folder, source).unwrap();
    assert_eq!(imported[0].inserted, 2);
    assert_eq!(imported[0].library.release_version, 1);

    let path = directory.path().join("graph-library.ZIP");
    let mut zip = zip::ZipWriter::new(fs::File::create(&path).unwrap());
    for file in fixture_files(GRAPHS) {
        zip.start_file(file.path, zip::write::SimpleFileOptions::default())
            .unwrap();
        zip.write_all(file.text.as_bytes()).unwrap();
    }
    drop(zip.finish().unwrap());
    let source = super::infer_import_source(&path).unwrap();
    assert!(matches!(source, super::ImportSource::Zip));
    let imported = super::install_from_path(&database, &path, source).unwrap();
    assert_eq!(imported[0].inserted, 1);
    assert_eq!(
        listed_ids(&db::open(&database).unwrap(), ProblemQuery::default()),
        [RANGE_SUMS, PARENTHESIS_DEPTH, COMPONENTS]
    );
}

#[cfg(desktop)]
#[test]
fn rejects_relative_missing_and_unsupported_native_paths() {
    let directory = tempfile::tempdir().unwrap();
    let unsupported = directory.path().join("notes.txt");
    fs::write(&unsupported, "Not a package").unwrap();
    let missing = directory.path().join("missing.zip");
    for path in [Path::new("relative.zip"), &missing, &unsupported] {
        assert_eq!(
            super::infer_import_source(path).unwrap_err().code,
            "invalid_import_source"
        );
    }
}

#[cfg(desktop)]
#[test]
fn rolls_back_the_batch_when_a_later_library_conflicts() {
    let (_directory, mut connection) = test_database();
    install(&mut connection, fixture_files(GRAPHS)).unwrap();
    let original_graph = detail(&connection, COMPONENTS, None);
    let mut conflicting = fixture_files(GRAPHS);
    replace_text(
        &mut conflicting,
        "connected-components/statement.en.md",
        "Different text at the same version.",
    );
    let batch = vec![
        package::read_package(fixture_files(BASICS)).unwrap(),
        package::read_package(conflicting).unwrap(),
    ];
    assert_eq!(
        db::install_batch(&mut connection, batch).unwrap_err().code,
        "release_conflict"
    );
    assert_eq!(
        listed_ids(&connection, ProblemQuery::default()),
        [COMPONENTS]
    );
    assert_eq!(detail(&connection, COMPONENTS, None), original_graph);
    assert_eq!(db::list_libraries(&connection).unwrap().len(), 1);

    let batch = [BASICS, GRAPHS]
        .map(|id| package::read_package(fixture_files(id)).unwrap())
        .into();
    let summaries = db::install_batch(&mut connection, batch).unwrap();
    assert_eq!(summaries[0].inserted, 2);
    assert!(summaries[1].replayed);
    assert_eq!(db::list_libraries(&connection).unwrap().len(), 2);
}

#[test]
fn install_rolls_back_an_earlier_write_when_a_later_write_fails() {
    let (_directory, mut connection) = test_database();
    install(&mut connection, fixture_files(BASICS)).unwrap();
    let original = detail(&connection, RANGE_SUMS, None);
    connection
        .execute_batch(
            "CREATE TEMP TRIGGER fail_second_problem_version
         BEFORE INSERT ON problem_versions
         WHEN NEW.problem_id = 'demo/example-basics:2'
         BEGIN SELECT RAISE(ABORT, 'test write failure'); END;",
        )
        .unwrap();

    let update = || {
        let mut files = fixture_files(BASICS);
        edit_manifest(&mut files, |manifest| {
            manifest["releaseVersion"] = json!(2);
            manifest["archives"][1]["name"]["en"] = json!("Updated Sequences");
        });
        replace_text(
            &mut files,
            "range-sums/statement.en.md",
            "New range sums statement.",
        );
        replace_text(
            &mut files,
            "parenthesis-depth/statement.en.md",
            "New parenthesis depth statement.",
        );
        files
    };

    assert_eq!(
        install(&mut connection, update()).unwrap_err().code,
        "database"
    );
    assert_eq!(
        db::list_libraries(&connection).unwrap()[0].release_version,
        1
    );
    assert_eq!(detail(&connection, RANGE_SUMS, None), original);
    let archive_name: String = connection
        .query_row(
            "SELECT name_en FROM archives WHERE library_id = ?1 AND id = 'sequences'",
            [BASICS],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(archive_name, "Sequences");

    connection
        .execute_batch("DROP TRIGGER fail_second_problem_version")
        .unwrap();
    let retried = install(&mut connection, update()).unwrap();
    assert_eq!((retried.library.release_version, retried.updated), (2, 2));
}

#[test]
fn lists_submission_metadata_for_a_single_problem_across_versions() {
    let (_directory, mut connection) = test_database();
    install(&mut connection, fixture_files(BASICS)).unwrap();
    install(
        &mut connection,
        single_problem_release(2, "Updated range sums statement."),
    )
    .unwrap();

    let created_at = 1_795_580_000_000_i64;
    let insert = "INSERT INTO submissions (id, problem_id, content_version, source, language, created_at, status)
                  VALUES (?1, ?2, ?3, 'int main() {}', 'cpp', ?4, 'accepted')";
    let write = connection.transaction().unwrap();
    for index in 0..=50 {
        write
            .execute(
                insert,
                rusqlite::params![
                    format!("entry-{index:02}"),
                    RANGE_SUMS,
                    (index % 2) + 1,
                    created_at
                ],
            )
            .unwrap();
    }
    write
        .execute(
            insert,
            rusqlite::params!["earliest", RANGE_SUMS, 1, created_at - 1],
        )
        .unwrap();
    write
        .execute(
            insert,
            rusqlite::params!["other-problem", PARENTHESIS_DEPTH, 1, created_at + 1],
        )
        .unwrap();
    write.commit().unwrap();
    db::set_library_status(&mut connection, BASICS, LibraryStatus::Disabled).unwrap();

    let first = serde_json::to_value(
        query::list_problem_submissions(&connection, RANGE_SUMS, None).unwrap(),
    )
    .unwrap();
    assert_eq!(first["items"].as_array().unwrap().len(), 50);
    assert_eq!(
        first["items"][0],
        json!({
            "id": "entry-00", "language": "cpp", "createdAt": created_at,
            "status": "accepted", "contentVersion": 1
        })
    );
    assert_eq!(first["items"][1]["contentVersion"], 2);
    assert_eq!(first["nextCursor"], "entry-49");
    for (index, item) in first["items"].as_array().unwrap().iter().enumerate() {
        assert_eq!(item["id"], format!("entry-{index:02}"));
    }

    let second = serde_json::to_value(
        query::list_problem_submissions(&connection, RANGE_SUMS, first["nextCursor"].as_str())
            .unwrap(),
    )
    .unwrap();
    assert_eq!(second["items"].as_array().unwrap().len(), 2);
    assert_eq!(second["items"][0]["id"], "entry-50");
    assert_eq!(second["items"][1]["id"], "earliest");
    assert!(second["nextCursor"].is_null());
    assert_eq!(
        query::list_problem_submissions(&connection, RANGE_SUMS, Some("other-problem"))
            .unwrap_err()
            .code,
        "invalid_query"
    );
}

#[test]
fn disable_and_uninstall_hide_problems_but_reinstall_keeps_saved_references() {
    let (_directory, mut connection) = test_database();
    install(&mut connection, fixture_files(BASICS)).unwrap();
    install(&mut connection, fixture_files(GRAPHS)).unwrap();
    connection.execute_batch(
        "INSERT INTO personal_favorite_groups (id, name) VALUES ('saved', 'Saved');
         INSERT INTO favorites (group_id, problem_id, created_at) VALUES ('saved', 'demo/example-basics:1', 1);
         INSERT INTO submissions (id, problem_id, content_version, source, language, created_at, status)
             VALUES ('entry', 'demo/example-basics:1', 1, 'int main() {}', 'cpp', 1, 'accepted');",
    ).unwrap();

    let disabled =
        db::set_library_status(&mut connection, BASICS, LibraryStatus::Disabled).unwrap();
    assert_eq!(disabled.problem_count, 2);
    assert_eq!(
        listed_ids(&connection, ProblemQuery::default()),
        [COMPONENTS]
    );
    assert!(
        query::navigation_children(&connection, Dimension::Archives, Some(BASICS), None)
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        detail(&connection, RANGE_SUMS, None)["libraryStatus"],
        "disabled"
    );
    let replay = install(&mut connection, fixture_files(BASICS)).unwrap();
    assert_eq!(replay.library.status, "disabled");
    assert_eq!(replay.library.problem_count, 2);

    db::set_library_status(&mut connection, BASICS, LibraryStatus::Enabled).unwrap();
    assert_eq!(
        listed_ids(&connection, ProblemQuery::default()),
        [RANGE_SUMS, PARENTHESIS_DEPTH, COMPONENTS]
    );
    let uninstalled =
        db::set_library_status(&mut connection, BASICS, LibraryStatus::Uninstalled).unwrap();
    assert_eq!(uninstalled.problem_count, 2);
    assert_eq!(db::list_libraries(&connection).unwrap()[0].problem_count, 2);
    assert_eq!(
        listed_ids(&connection, ProblemQuery::default()),
        [COMPONENTS]
    );
    assert_eq!(
        detail(&connection, RANGE_SUMS, Some(1))["libraryStatus"],
        "uninstalled"
    );

    let reinstalled = install(&mut connection, fixture_files(BASICS)).unwrap();
    assert!(reinstalled.replayed);
    assert_eq!(reinstalled.library.status, "enabled");
    assert_eq!(reinstalled.library.problem_count, 2);
    assert_eq!(detail(&connection, RANGE_SUMS, None)["id"], RANGE_SUMS);
    let referenced_version: i64 = connection
        .query_row(
            "SELECT submissions.content_version
         FROM favorites
         JOIN submissions USING (problem_id)
         WHERE group_id = 'saved' AND id = 'entry' AND problem_id = ?1",
            [RANGE_SUMS],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(referenced_version, 1);
}

#[test]
fn opens_current_schema_and_reopens_installed_problems() {
    let directory = tempfile::tempdir().unwrap();
    let database = directory.path().join(db::DATABASE_FILE);

    let mut connection = db::open(&database).unwrap();
    let assert_initial_state = |connection: &Connection| {
        let groups: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM personal_favorite_groups WHERE id = 'default'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(groups, 1);
        let violations: i64 = connection
            .query_row("SELECT COUNT(*) FROM pragma_foreign_key_check", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(violations, 0);
    };
    assert_initial_state(&connection);
    assert_eq!(
        connection
            .pragma_query_value(None, "user_version", |row| row.get::<_, i64>(0))
            .unwrap(),
        1
    );
    install(&mut connection, fixture_files(BASICS)).unwrap();
    drop(connection);

    let reopened = db::open(&database).unwrap();
    assert_initial_state(&reopened);
    assert_eq!(detail(&reopened, RANGE_SUMS, None)["contentVersion"], 1);
    assert_sqlite_constraint(
        reopened.execute(
            "INSERT INTO favorites (group_id, problem_id, created_at) VALUES ('default', 'missing-problem', 1)", [],
        ),
        rusqlite::ffi::SQLITE_CONSTRAINT_FOREIGNKEY,
    );
}

fn assert_sqlite_constraint(result: rusqlite::Result<usize>, expected: i32) {
    let error = result.unwrap_err();
    assert_eq!(
        error.sqlite_error().map(|e| e.extended_code),
        Some(expected),
        "{error}"
    );
}

#[test]
fn version_rows_require_the_problem_and_archive_to_belong_to_the_same_library() {
    use rusqlite::ffi::SQLITE_CONSTRAINT_FOREIGNKEY;
    let (_directory, mut connection) = test_database();
    install(&mut connection, fixture_files(BASICS)).unwrap();
    install(&mut connection, fixture_files(GRAPHS)).unwrap();

    let insert = "INSERT INTO problem_versions
        (problem_id, library_id, content_version, title_en, statement_en, archive_id)
        VALUES (?1, ?2, 2, 'Title', 'Statement', ?3)";
    // This archive exists, but only in the graph package.
    assert_sqlite_constraint(
        connection.execute(insert, [RANGE_SUMS, BASICS, "graphs"]),
        SQLITE_CONSTRAINT_FOREIGNKEY,
    );
    // A NULL archive cannot bypass validation of the version's owner.
    assert_sqlite_constraint(
        connection.execute(
            insert,
            rusqlite::params![RANGE_SUMS, GRAPHS, Option::<&str>::None],
        ),
        SQLITE_CONSTRAINT_FOREIGNKEY,
    );
    assert_sqlite_constraint(
        connection.execute(
            "DELETE FROM archives WHERE library_id = ?1 AND id = 'sequences'",
            [BASICS],
        ),
        SQLITE_CONSTRAINT_FOREIGNKEY,
    );
    assert_eq!(
        detail(&connection, RANGE_SUMS, None)["archiveId"],
        format!("{BASICS}:sequences")
    );
}

#[test]
fn enforces_canonical_immutable_problem_ids_and_dependency_bounds() {
    use rusqlite::ffi::{SQLITE_CONSTRAINT_CHECK, SQLITE_CONSTRAINT_TRIGGER};
    let (_directory, mut connection) = test_database();
    install(&mut connection, fixture_files(BASICS)).unwrap();
    install(&mut connection, fixture_files(GRAPHS)).unwrap();

    assert_sqlite_constraint(
        connection.execute(
            "INSERT INTO problems (id, library_id, sequence, content_version, content_hash)
             VALUES ('demo/example-basics:42', ?1, 43, 1, 'sample')",
            [BASICS],
        ),
        SQLITE_CONSTRAINT_CHECK,
    );
    assert_sqlite_constraint(
        connection.execute(
            "UPDATE problems SET id = library_id || ':42', sequence = 42 WHERE id = ?1",
            [RANGE_SUMS],
        ),
        SQLITE_CONSTRAINT_TRIGGER,
    );
    let insert = "INSERT INTO package_dependencies (library_id, required_id, min_release_version)
                  VALUES (?1, ?2, ?3)";
    for (required_id, min_version) in [
        (BASICS, 1_i64),
        (GRAPHS, 0),
        (GRAPHS, 9_007_199_254_740_992),
    ] {
        assert_sqlite_constraint(
            connection.execute(insert, rusqlite::params![BASICS, required_id, min_version]),
            SQLITE_CONSTRAINT_CHECK,
        );
    }
}

#[test]
fn rejects_an_unsupported_database_without_modifying_it() {
    let directory = tempfile::tempdir().unwrap();
    let database = directory.path().join(db::DATABASE_FILE);
    let connection = Connection::open(&database).unwrap();
    connection
        .execute_batch(
            "PRAGMA user_version = 2;
             CREATE TABLE existing_data (value TEXT);
             INSERT INTO existing_data VALUES ('preserved');",
        )
        .unwrap();
    assert_eq!(
        db::open(&database).unwrap_err().code,
        "unsupported_database"
    );
    assert_eq!(
        connection
            .pragma_query_value(None, "user_version", |row| row.get::<_, i64>(0))
            .unwrap(),
        2
    );
    let value: String = connection
        .query_row("SELECT value FROM existing_data", [], |row| row.get(0))
        .unwrap();
    assert_eq!(value, "preserved");
}

fn collection_request(id: Option<&str>, name: &str) -> CollectionRequest {
    CollectionRequest {
        id: id.map(str::to_owned),
        name: name.to_owned(),
    }
}

fn personal_query(scope: PersonalScope) -> ProblemQuery {
    ProblemQuery {
        personal: Some(scope),
        ..ProblemQuery::default()
    }
}

#[test]
fn personal_favorites_preserve_independent_idempotent_memberships() {
    let (_directory, mut connection) = test_database();
    install(&mut connection, fixture_files(BASICS)).unwrap();
    let defaults = personal::list_collections(&connection).unwrap();
    assert_eq!(
        defaults
            .iter()
            .map(|group| group.id.as_str())
            .collect::<Vec<_>>(),
        ["default"]
    );
    assert!(defaults[0].builtin);
    assert_eq!(defaults[0].name, "Default favorites");
    assert_eq!(defaults[0].problem_count, 0);
    assert_eq!(
        personal::delete_collection(&connection, "default")
            .unwrap_err()
            .code,
        "personal_builtin"
    );
    assert_eq!(
        personal::save_collection(
            &mut connection,
            collection_request(Some("default"), "Renamed")
        )
        .unwrap_err()
        .code,
        "personal_builtin"
    );
    assert_eq!(
        personal::save_collection(&mut connection, collection_request(None, " "))
            .unwrap_err()
            .code,
        "personal_invalid_name"
    );

    let group =
        personal::save_collection(&mut connection, collection_request(None, "  复盘  ")).unwrap();
    assert_eq!(group.name, "复盘");
    assert!(!group.builtin);
    let late =
        personal::save_collection(&mut connection, collection_request(None, "Zulu")).unwrap();
    let early =
        personal::save_collection(&mut connection, collection_request(None, "alpha")).unwrap();
    connection
        .execute(
            "UPDATE personal_favorite_groups SET sort_order = -1 WHERE id = ?1",
            [&group.id],
        )
        .unwrap();
    assert_eq!(
        personal::list_collections(&connection)
            .unwrap()
            .into_iter()
            .map(|group| group.id)
            .collect::<Vec<_>>(),
        [
            "default",
            group.id.as_str(),
            early.id.as_str(),
            late.id.as_str()
        ]
    );
    for id in ["default", "default", group.id.as_str()] {
        personal::set_membership(&mut connection, id, RANGE_SUMS, true).unwrap();
    }
    assert_eq!(
        personal::set_membership(&mut connection, "unknown-group", RANGE_SUMS, true)
            .unwrap_err()
            .code,
        "personal_not_found"
    );
    assert_eq!(
        listed_ids(&connection, personal_query(PersonalScope::Favorites)),
        [RANGE_SUMS]
    );
    let renamed = personal::save_collection(
        &mut connection,
        collection_request(Some(&group.id), "Review later"),
    )
    .unwrap();
    assert_eq!(renamed.problem_count, 1);
    assert_eq!(renamed.id, group.id);
    let mut memberships = [group.id.as_str(), "default"];
    memberships.sort_unstable();
    assert_eq!(
        personal::memberships(&connection, RANGE_SUMS)
            .unwrap()
            .favorite_ids,
        memberships
    );

    for _ in 0..2 {
        personal::set_membership(&mut connection, "default", RANGE_SUMS, false).unwrap();
    }
    assert!(listed_ids(
        &connection,
        personal_query(PersonalScope::Favorite {
            id: "default".to_owned()
        }),
    )
    .is_empty());
    assert_eq!(
        listed_ids(&connection, personal_query(PersonalScope::Favorites)),
        [RANGE_SUMS]
    );
    personal::delete_collection(&connection, &group.id).unwrap();
    assert!(listed_ids(&connection, personal_query(PersonalScope::Favorites)).is_empty());
    assert_eq!(listed_ids(&connection, ProblemQuery::default()).len(), 2);
}

#[test]
fn personal_favorites_keep_unavailable_and_removed_problems_across_reopens() {
    let (directory, mut connection) = test_database();
    install(&mut connection, fixture_files(BASICS)).unwrap();
    personal::set_membership(&mut connection, "default", PARENTHESIS_DEPTH, true).unwrap();
    let default_favorites = || PersonalScope::Favorite {
        id: "default".to_owned(),
    };
    let favorite_item = |connection: &Connection, scope| {
        let page = query::list_problems(connection, personal_query(scope)).unwrap();
        assert_eq!(page.items.len(), 1);
        serde_json::to_value(&page.items[0]).unwrap()
    };

    db::set_library_status(&mut connection, BASICS, LibraryStatus::Disabled).unwrap();
    assert_eq!(
        favorite_item(&connection, PersonalScope::Favorites)["libraryStatus"],
        "disabled"
    );
    db::set_library_status(&mut connection, BASICS, LibraryStatus::Uninstalled).unwrap();
    let uninstalled = favorite_item(&connection, default_favorites());
    assert_eq!(uninstalled["libraryStatus"], "uninstalled");
    assert_eq!(uninstalled["removed"], false);
    assert!(listed_ids(&connection, ProblemQuery::default()).is_empty());
    install(
        &mut connection,
        single_problem_release(2, "Updated statement"),
    )
    .unwrap();
    drop(connection);

    let reopened = db::open(&directory.path().join(db::DATABASE_FILE)).unwrap();
    let removed = favorite_item(&reopened, default_favorites());
    assert_eq!(removed["id"], PARENTHESIS_DEPTH);
    assert_eq!(removed["libraryStatus"], "enabled");
    assert_eq!(removed["removed"], true);
    assert_eq!(removed["contentVersion"], 1);
    assert_eq!(favorite_item(&reopened, PersonalScope::Favorites), removed);
    assert_eq!(listed_ids(&reopened, ProblemQuery::default()), [RANGE_SUMS]);
}
