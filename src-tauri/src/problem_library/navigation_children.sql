WITH RECURSIVE
nodes AS MATERIALIZED (
    -- Index the resolved keys once for the upward and downward tree walks.
    SELECT id, parent_id, name_zh_cn, name_en, sort_order
    FROM enabled_library_nodes WHERE dimension = :dimension
),
-- A library contributes its local nodes, its mounts, and the ancestors of both.
library_scope(id) AS (
    SELECT n.id FROM library_nodes n JOIN libraries l ON l.id = n.library_id
    WHERE n.dimension = :dimension AND n.library_id = :library AND NOT n.removed AND l.status = 'enabled'
    UNION
    SELECT n.parent_id FROM library_scope s JOIN nodes n ON n.id = s.id WHERE n.parent_id IS NOT NULL
),
children AS (
    SELECT * FROM nodes
    WHERE parent_id IS :parent AND (:library IS NULL OR id IN (SELECT id FROM library_scope))
),
subtree(root, id) AS (
    SELECT id, id FROM children
    UNION ALL
    SELECT s.root, n.id FROM subtree s JOIN nodes n ON n.parent_id = s.id
),
visible_problems AS MATERIALIZED (
    SELECT p.id FROM problems p JOIN libraries l ON l.id = p.library_id
    WHERE l.status = 'enabled' AND NOT p.removed AND (:library IS NULL OR p.library_id = :library)
),
assignments AS MATERIALIZED (
    SELECT a.node_id, a.problem_id FROM current_problem_nodes a JOIN visible_problems p ON p.id = a.problem_id
    WHERE a.dimension = :dimension
),
counts AS (
    SELECT s.root,
        count(DISTINCT a.problem_id) FILTER (WHERE s.id = s.root) AS direct,
        count(DISTINCT a.problem_id) AS total
    FROM subtree s JOIN assignments a ON a.node_id = s.id
    GROUP BY s.root
),
rows AS (
    SELECT c.id, c.name_zh_cn, c.name_en, coalesce(n.direct, 0) AS direct,
        coalesce(n.total, 0) AS total, c.sort_order
    FROM children c LEFT JOIN counts n ON n.root = c.id
    WHERE :dimension = 'archives' OR n.total > 0
    UNION ALL
    SELECT NULL, NULL, NULL, count(*), count(*), 0 FROM visible_problems
    WHERE :parent IS NULL AND id NOT IN (SELECT problem_id FROM assignments)
    HAVING count(*) > 0
)
SELECT id, name_zh_cn, name_en, direct, total FROM rows ORDER BY id IS NULL, sort_order, id
