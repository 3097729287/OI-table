use rusqlite::{named_params, params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};

use super::{package::LocalizedText, LibraryError, Result};

const PAGE_SIZE: usize = 50;

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct ProblemQuery {
    pub(super) library_id: Option<String>,
    pub(super) archive_id: Option<String>,
    #[serde(default)]
    pub(super) unarchived: bool,
    #[serde(default)]
    pub(super) include_descendants: bool,
    pub(super) tag_id: Option<String>,
    #[serde(default)]
    pub(super) untagged: bool,
    pub(super) keyword: Option<String>,
    pub(super) after: Option<String>,
    pub(super) personal: Option<PersonalScope>,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub(super) enum PersonalScope {
    Favorites,
    Favorite { id: String },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ProblemSummary {
    id: String,
    library_id: String,
    author_id: String,
    sequence: i64,
    content_version: i64,
    title: LocalizedText,
    rating: Option<u32>,
    archive_id: Option<String>,
    removed: bool,
    library_status: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProblemPage {
    pub(super) items: Vec<ProblemSummary>,
    pub(super) next_cursor: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SubmissionSummary {
    id: String,
    language: String,
    created_at: i64,
    status: String,
    content_version: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SubmissionPage {
    items: Vec<SubmissionSummary>,
    next_cursor: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProblemDetail {
    #[serde(flatten)]
    summary: ProblemSummary,
    statement: LocalizedText,
    author_name: Option<LocalizedText>,
    tags: Vec<TagInfo>,
    solutions: Vec<SolutionInfo>,
}

#[derive(Debug, Serialize)]
struct TagInfo {
    id: String,
    name: LocalizedText,
}

#[derive(Debug, Serialize)]
struct SolutionInfo {
    id: String,
    title: LocalizedText,
    body: LocalizedText,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Dimension {
    Archives,
    Tags,
}

impl Dimension {
    fn as_str(self) -> &'static str {
        match self {
            Self::Archives => "archives",
            Self::Tags => "tags",
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NavigationNode {
    id: Option<String>,
    name: Option<LocalizedText>,
    problem_count: i64,
    subtree_problem_count: i64,
}

fn localized(row: &Row<'_>, index: usize) -> rusqlite::Result<LocalizedText> {
    Ok(LocalizedText {
        zh_cn: row.get(index)?,
        en: row.get(index + 1)?,
    })
}

fn problem_row(row: &Row<'_>) -> rusqlite::Result<ProblemSummary> {
    Ok(ProblemSummary {
        id: row.get(0)?,
        library_id: row.get(1)?,
        author_id: row.get(2)?,
        sequence: row.get(3)?,
        content_version: row.get(4)?,
        title: localized(row, 5)?,
        rating: row.get(7)?,
        archive_id: row.get(8)?,
        removed: row.get(9)?,
        library_status: row.get(10)?,
    })
}

pub(super) fn list_problems(connection: &Connection, query: ProblemQuery) -> Result<ProblemPage> {
    if query.archive_id.is_some() && query.unarchived {
        return Err(LibraryError::new(
            "invalid_query",
            "Choose either an archive or unarchived problems",
        ));
    }
    if query.untagged && query.tag_id.is_some() {
        return Err(LibraryError::new(
            "invalid_query",
            "Choose either a tag or untagged problems",
        ));
    }
    let favorite_id = match &query.personal {
        Some(PersonalScope::Favorite { id }) => Some(id.as_str()),
        _ => None,
    };
    let (after_library, after_sequence): (String, i64) = match query.after.as_deref() {
        Some(id) => connection
            .query_row(
                "SELECT library_id, sequence FROM problems WHERE id = ?1",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?
            .ok_or_else(|| LibraryError::new("invalid_query", "Invalid problem list cursor"))?,
        None => (String::new(), 0),
    };
    let mut statement = connection.prepare(
        "WITH RECURSIVE nodes AS MATERIALIZED (
             SELECT dimension, id, parent_id FROM enabled_library_nodes
             WHERE (:archive IS NOT NULL AND dimension = 'archives')
                OR (:tag IS NOT NULL AND dimension = 'tags')
         ), scope(dimension, id) AS (
             VALUES ('archives', :archive), ('tags', :tag)
             UNION ALL
             SELECT n.dimension, n.id FROM scope s
             JOIN nodes n ON n.dimension = s.dimension AND n.parent_id = s.id
             WHERE :include_descendants
         ), selected_nodes AS MATERIALIZED (
             SELECT dimension, library_id, local_id FROM library_nodes
             WHERE (dimension, id) IN (SELECT dimension, id FROM scope)
         )
         SELECT p.id, p.library_id, l.author_id, p.sequence, v.content_version, v.title_zh_cn, v.title_en,
            v.rating, (SELECT a.id FROM library_nodes a WHERE a.dimension = 'archives'
                AND a.library_id = p.library_id AND a.local_id = v.archive_id), p.removed, l.status
         FROM problems p
         JOIN libraries l ON l.id = p.library_id
         JOIN problem_versions v ON v.problem_id = p.id AND v.content_version = p.content_version
         WHERE (p.library_id, p.sequence) > (:after_library, :after_sequence)
           AND (:personal OR (l.status = 'enabled' AND p.removed = 0))
           AND (:library IS NULL OR p.library_id = :library)
           AND (NOT :unarchived OR v.archive_id IS NULL)
           AND (:archive IS NULL OR (p.library_id, v.archive_id) IN (
                SELECT library_id, local_id FROM selected_nodes WHERE dimension = 'archives'
           ))
           AND (:tag IS NULL OR EXISTS (
                SELECT 1 FROM problem_tags pt WHERE pt.problem_id = p.id AND pt.content_version = p.content_version
                  AND (pt.library_id, pt.tag_id) IN (
                    SELECT library_id, local_id FROM selected_nodes WHERE dimension = 'tags'
                  )
           ))
           AND (:untagged = 0 OR NOT EXISTS (
                SELECT 1 FROM problem_tags pt
                WHERE pt.problem_id = p.id AND pt.content_version = p.content_version
           ))
           AND (NOT :personal OR EXISTS (
                SELECT 1 FROM favorites f
                WHERE f.problem_id = p.id AND (:favorite_id IS NULL OR f.group_id = :favorite_id)
           ))
           AND (:keyword = '' OR p.id = :keyword OR instr(lower(v.title_zh_cn), lower(:keyword)) > 0
                OR instr(lower(v.title_en), lower(:keyword)) > 0)
         ORDER BY p.library_id, p.sequence LIMIT :limit",
    )?;
    let mut items = statement
        .query_map(
            named_params! {
                ":after_library": after_library,
                ":after_sequence": after_sequence,
                ":library": query.library_id,
                ":archive": query.archive_id,
                ":unarchived": query.unarchived,
                ":include_descendants": query.include_descendants,
                ":tag": query.tag_id,
                ":untagged": query.untagged,
                ":personal": query.personal.is_some(),
                ":favorite_id": favorite_id,
                ":keyword": query.keyword.as_deref().unwrap_or_default().trim(),
                ":limit": (PAGE_SIZE + 1) as i64,
            },
            problem_row,
        )?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let has_more = items.len() > PAGE_SIZE;
    items.truncate(PAGE_SIZE);
    let next_cursor = has_more.then(|| items[PAGE_SIZE - 1].id.clone());
    Ok(ProblemPage { items, next_cursor })
}

pub(super) fn list_problem_submissions(
    connection: &Connection,
    problem_id: &str,
    after: Option<&str>,
) -> Result<SubmissionPage> {
    let read = connection.unchecked_transaction()?;
    let before = if let Some(after) = after {
        let created_at: i64 = read
            .query_row(
                "SELECT created_at FROM submissions WHERE id = ?1 AND problem_id = ?2",
                params![after, problem_id],
                |row| row.get(0),
            )
            .optional()?
            .ok_or_else(|| {
                LibraryError::new("invalid_query", "Invalid submission history cursor")
            })?;
        Some(created_at)
    } else {
        None
    };
    let mut statement = read.prepare(
        "SELECT id, language, created_at, status, content_version
         FROM submissions
         WHERE problem_id = ?1
           AND (?2 IS NULL OR created_at < ?3 OR (created_at = ?3 AND id > ?2))
         ORDER BY created_at DESC, id
         LIMIT ?4",
    )?;
    let mut items = statement
        .query_map(
            params![problem_id, after, before, (PAGE_SIZE + 1) as i64],
            |row| {
                Ok(SubmissionSummary {
                    id: row.get(0)?,
                    language: row.get(1)?,
                    created_at: row.get(2)?,
                    status: row.get(3)?,
                    content_version: row.get(4)?,
                })
            },
        )?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    drop(statement);
    read.commit()?;

    let has_more = items.len() > PAGE_SIZE;
    items.truncate(PAGE_SIZE);
    let next_cursor = has_more.then(|| items[PAGE_SIZE - 1].id.clone());
    Ok(SubmissionPage { items, next_cursor })
}

pub(super) fn get_problem(
    connection: &Connection,
    id: &str,
    version: Option<i64>,
) -> Result<ProblemDetail> {
    let read = connection.unchecked_transaction()?;
    let mut detail = read.query_row(
        "SELECT p.id, p.library_id, l.author_id, p.sequence, v.content_version, v.title_zh_cn, v.title_en,
            v.rating, (SELECT a.id FROM library_nodes a WHERE a.dimension = 'archives'
                AND a.library_id = p.library_id AND a.local_id = v.archive_id), p.removed, l.status, v.statement_zh_cn, v.statement_en,
            l.author_name_zh_cn, l.author_name_en
         FROM problems p
         JOIN libraries l ON l.id = p.library_id
         JOIN problem_versions v ON v.problem_id = p.id AND v.content_version = coalesce(?2, p.content_version)
         WHERE p.id = ?1",
        params![id, version],
        |row| {
            let author = localized(row, 13)?;
            Ok(ProblemDetail {
            summary: problem_row(row)?,
            statement: localized(row, 11)?,
            author_name: (author.zh_cn.is_some() || author.en.is_some()).then_some(author),
            tags: Vec::new(),
            solutions: Vec::new(),
            })
        },
    ).optional()?.ok_or_else(|| LibraryError::new("problem_not_found", "The problem or requested version was not found"))?;

    {
        let mut tags = read.prepare(
            "SELECT DISTINCT t.id, t.name_zh_cn, t.name_en FROM problem_tags pt
             JOIN tags a ON a.library_id = pt.library_id AND a.id = pt.tag_id
             JOIN library_nodes t ON t.dimension = 'tags' AND NOT t.mounted
                 AND t.library_id = coalesce(a.target_library_id, a.library_id)
                 AND t.local_id = coalesce(a.target_node_id, a.id)
             WHERE pt.problem_id = ?1 AND pt.content_version = ?2 ORDER BY t.id",
        )?;
        detail.tags = tags
            .query_map(params![id, detail.summary.content_version], |row| {
                Ok(TagInfo {
                    id: row.get(0)?,
                    name: localized(row, 1)?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;
        let mut solutions = read.prepare(
            "SELECT id, title_zh_cn, title_en, body_zh_cn, body_en FROM solutions
             WHERE problem_id = ?1 AND content_version = ?2 ORDER BY id",
        )?;
        detail.solutions = solutions
            .query_map(params![id, detail.summary.content_version], |row| {
                Ok(SolutionInfo {
                    id: row.get(0)?,
                    title: localized(row, 1)?,
                    body: localized(row, 3)?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;
    }
    read.commit()?;
    Ok(detail)
}

pub(super) fn navigation_children(
    connection: &Connection,
    dimension: Dimension,
    library_id: Option<&str>,
    parent_id: Option<&str>,
) -> Result<Vec<NavigationNode>> {
    let mut statement = connection.prepare(include_str!("navigation_children.sql"))?;
    let nodes = statement
        .query_map(
            named_params! {
                ":dimension": dimension.as_str(),
                ":library": library_id,
                ":parent": parent_id,
            },
            |row| {
                let id: Option<String> = row.get(0)?;
                Ok(NavigationNode {
                    name: id.as_ref().map(|_| localized(row, 1)).transpose()?,
                    id,
                    problem_count: row.get(3)?,
                    subtree_problem_count: row.get(4)?,
                })
            },
        )?
        .collect::<rusqlite::Result<_>>()?;
    Ok(nodes)
}
