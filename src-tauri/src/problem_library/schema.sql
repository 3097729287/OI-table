CREATE TABLE libraries (
    id TEXT PRIMARY KEY NOT NULL,
    name_zh_cn TEXT,
    name_en TEXT,
    author_id TEXT NOT NULL,
    author_name_zh_cn TEXT,
    author_name_en TEXT,
    release_version INTEGER NOT NULL
        CHECK (typeof(release_version) = 'integer' AND release_version BETWEEN 1 AND 9007199254740991),
    package_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'enabled' CHECK (status IN ('enabled', 'disabled', 'uninstalled')),
    kind TEXT NOT NULL CHECK (kind IN ('problem-library', 'archive-library', 'tag-library')),
    CHECK (name_zh_cn IS NOT NULL OR name_en IS NOT NULL)
);

CREATE TABLE package_dependencies (
    library_id TEXT NOT NULL REFERENCES libraries (id),
    required_id TEXT NOT NULL REFERENCES libraries (id) DEFERRABLE INITIALLY DEFERRED,
    min_release_version INTEGER NOT NULL
        CHECK (typeof(min_release_version) = 'integer' AND min_release_version BETWEEN 1 AND 9007199254740991),
    CHECK (library_id <> required_id),
    PRIMARY KEY (library_id, required_id)
);

CREATE INDEX package_dependencies_by_required ON package_dependencies (required_id);

CREATE TABLE archives (
    library_id TEXT NOT NULL REFERENCES libraries (id),
    id TEXT NOT NULL,
    parent_id TEXT CHECK (parent_id <> id),
    name_zh_cn TEXT,
    name_en TEXT,
    sort_order INTEGER,
    target_library_id TEXT,
    target_node_id TEXT,
    removed INTEGER NOT NULL DEFAULT 0 CHECK (removed IN (0, 1)),
    PRIMARY KEY (library_id, id),
    FOREIGN KEY (library_id, parent_id) REFERENCES archives (library_id, id)
        DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY (target_library_id, target_node_id) REFERENCES archives (library_id, id)
        DEFERRABLE INITIALLY DEFERRED,
    CHECK ((target_library_id IS NULL AND target_node_id IS NULL AND sort_order IS NOT NULL
                AND (name_zh_cn IS NOT NULL OR name_en IS NOT NULL))
        OR (target_library_id IS NOT NULL AND target_node_id IS NOT NULL AND sort_order IS NULL
                AND parent_id IS NULL AND name_zh_cn IS NULL AND name_en IS NULL))
);

CREATE INDEX archives_by_parent ON archives (library_id, parent_id, removed, sort_order, id);
CREATE INDEX archive_mounts_by_target ON archives (target_library_id, target_node_id)
    WHERE target_library_id IS NOT NULL;

CREATE TABLE problems (
    id TEXT PRIMARY KEY NOT NULL,
    library_id TEXT NOT NULL REFERENCES libraries (id),
    sequence INTEGER NOT NULL
        CHECK (typeof(sequence) = 'integer' AND sequence BETWEEN 1 AND 9007199254740991),
    content_version INTEGER NOT NULL
        CHECK (typeof(content_version) = 'integer' AND content_version BETWEEN 1 AND 9007199254740991),
    content_hash TEXT NOT NULL,
    removed INTEGER NOT NULL DEFAULT 0 CHECK (removed IN (0, 1)),
    CHECK (id = library_id || ':' || sequence),
    UNIQUE (library_id, sequence),
    UNIQUE (id, library_id),
    FOREIGN KEY (id, content_version) REFERENCES problem_versions (problem_id, content_version)
        DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX problems_by_library ON problems (library_id, removed, id);

CREATE TRIGGER problem_identity_is_immutable
BEFORE UPDATE OF id, library_id, sequence ON problems
WHEN NEW.id <> OLD.id OR NEW.library_id <> OLD.library_id
    OR NEW.sequence <> OLD.sequence
BEGIN
    SELECT RAISE(ABORT, 'problem identity cannot change');
END;

CREATE TABLE problem_versions (
    problem_id TEXT NOT NULL,
    library_id TEXT NOT NULL,
    content_version INTEGER NOT NULL
        CHECK (typeof(content_version) = 'integer' AND content_version BETWEEN 1 AND 9007199254740991),
    title_zh_cn TEXT,
    title_en TEXT,
    statement_zh_cn TEXT,
    statement_en TEXT,
    rating INTEGER CHECK (rating BETWEEN 0 AND 4294967295),
    archive_id TEXT,
    PRIMARY KEY (problem_id, content_version),
    FOREIGN KEY (problem_id, library_id) REFERENCES problems (id, library_id),
    FOREIGN KEY (library_id, archive_id) REFERENCES archives (library_id, id),
    CHECK (title_zh_cn IS NOT NULL OR title_en IS NOT NULL),
    CHECK ((title_zh_cn IS NULL) = (statement_zh_cn IS NULL)),
    CHECK ((title_en IS NULL) = (statement_en IS NULL))
);

CREATE INDEX problem_versions_by_archive ON problem_versions (library_id, archive_id, problem_id, content_version);

CREATE TABLE solutions (
    problem_id TEXT NOT NULL,
    content_version INTEGER NOT NULL,
    id TEXT NOT NULL,
    title_zh_cn TEXT,
    title_en TEXT,
    body_zh_cn TEXT,
    body_en TEXT,
    PRIMARY KEY (problem_id, content_version, id),
    FOREIGN KEY (problem_id, content_version) REFERENCES problem_versions (problem_id, content_version),
    CHECK (title_zh_cn IS NOT NULL OR title_en IS NOT NULL),
    CHECK ((title_zh_cn IS NULL) = (body_zh_cn IS NULL)),
    CHECK ((title_en IS NULL) = (body_en IS NULL))
);

CREATE TABLE tags (
    library_id TEXT NOT NULL REFERENCES libraries (id),
    id TEXT NOT NULL,
    parent_id TEXT CHECK (parent_id <> id),
    name_zh_cn TEXT,
    name_en TEXT,
    target_library_id TEXT,
    target_node_id TEXT,
    removed INTEGER NOT NULL DEFAULT 0 CHECK (removed IN (0, 1)),
    PRIMARY KEY (library_id, id),
    FOREIGN KEY (library_id, parent_id) REFERENCES tags (library_id, id)
        DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY (target_library_id, target_node_id) REFERENCES tags (library_id, id)
        DEFERRABLE INITIALLY DEFERRED,
    CHECK ((target_library_id IS NULL AND target_node_id IS NULL AND (name_zh_cn IS NOT NULL OR name_en IS NOT NULL))
        OR (target_library_id IS NOT NULL AND target_node_id IS NOT NULL AND parent_id IS NULL AND name_zh_cn IS NULL AND name_en IS NULL))
);

CREATE INDEX tags_by_parent ON tags (library_id, parent_id, removed, id);
CREATE INDEX tag_mounts_by_target ON tags (target_library_id, target_node_id)
    WHERE target_library_id IS NOT NULL;

CREATE TABLE problem_tags (
    problem_id TEXT NOT NULL,
    content_version INTEGER NOT NULL,
    library_id TEXT NOT NULL,
    tag_id TEXT NOT NULL,
    PRIMARY KEY (problem_id, content_version, library_id, tag_id),
    FOREIGN KEY (problem_id, content_version) REFERENCES problem_versions (problem_id, content_version),
    FOREIGN KEY (problem_id, library_id) REFERENCES problems (id, library_id),
    FOREIGN KEY (library_id, tag_id) REFERENCES tags (library_id, id)
);

CREATE INDEX problem_tags_by_tag ON problem_tags (library_id, tag_id, problem_id, content_version);

CREATE TABLE personal_favorite_groups (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
);

INSERT INTO personal_favorite_groups (id, name) VALUES ('default', 'Default favorites');

CREATE TABLE favorites (
    group_id TEXT NOT NULL REFERENCES personal_favorite_groups (id) ON DELETE CASCADE,
    problem_id TEXT NOT NULL REFERENCES problems (id),
    created_at INTEGER NOT NULL,
    PRIMARY KEY (group_id, problem_id)
);

CREATE INDEX favorites_by_problem ON favorites (problem_id, group_id);

CREATE TABLE submissions (
    id TEXT PRIMARY KEY NOT NULL,
    problem_id TEXT NOT NULL,
    content_version INTEGER NOT NULL,
    source TEXT NOT NULL,
    language TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    status TEXT NOT NULL,
    FOREIGN KEY (problem_id, content_version) REFERENCES problem_versions (problem_id, content_version)
);

CREATE INDEX submissions_by_problem ON submissions (problem_id, created_at DESC, id);

-- A package may use an alias for a node owned by a foundation package.
-- Qualifying the owner and node ID keeps unrelated local trees independent.
CREATE VIEW library_nodes AS
SELECT dimension, library_id, local_id,
    coalesce(target_library_id, library_id) || ':' || coalesce(target_node_id, local_id) AS id,
    library_id || ':' || parent_id AS parent_id, name_zh_cn, name_en, sort_order,
    target_library_id IS NOT NULL AS mounted, removed
FROM (
    SELECT 'archives' AS dimension, library_id, id AS local_id, parent_id,
        name_zh_cn, name_en, sort_order, target_library_id, target_node_id, removed
    FROM archives
    UNION ALL
    SELECT 'tags', library_id, id, parent_id,
        name_zh_cn, name_en, 0, target_library_id, target_node_id, removed
    FROM tags
);

CREATE VIEW enabled_library_nodes AS
SELECT n.*
FROM library_nodes n JOIN libraries l ON l.id = n.library_id
WHERE NOT n.mounted AND NOT n.removed AND l.status = 'enabled';

-- Keeps historical versions out of counts; callers select library visibility.
CREATE VIEW current_problem_nodes AS
SELECT n.dimension, p.library_id, p.id AS problem_id, n.id AS node_id
FROM problems p
JOIN problem_versions v ON v.problem_id = p.id AND v.content_version = p.content_version
JOIN library_nodes n ON n.dimension = 'archives' AND n.library_id = p.library_id AND n.local_id = v.archive_id
UNION ALL
SELECT n.dimension, pt.library_id, p.id, n.id
FROM problem_tags pt
JOIN problems p ON p.id = pt.problem_id AND p.content_version = pt.content_version
JOIN library_nodes n ON n.dimension = 'tags' AND n.library_id = pt.library_id AND n.local_id = pt.tag_id;
