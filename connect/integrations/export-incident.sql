-- Build the incident report from a request log table (PostgreSQL). Adjust the table and column names to yours.
-- Columns become: id, status, error, then ONE COLUMN PER TRAIT, named exactly as your app names them in Flagsmith.
--
--   psql "$DATABASE_URL" --csv -f export-incident.sql > my-incident.csv
--   node connect/triage.js run my-incident.csv
--
-- Use a read-only database user. Do not select personal data: these columns go into the report.
WITH recent AS (
  SELECT user_id, status_code, error_message, app_version, region, plan, created_at
  FROM request_log
  WHERE created_at > now() - interval '30 minutes'
),
failing AS (  -- one row per user that hit a server error, with their latest error
  SELECT DISTINCT ON (user_id) user_id, error_message, app_version, region, plan
  FROM recent WHERE status_code >= 500
  ORDER BY user_id, created_at DESC
),
healthy AS (  -- users with traffic and no error at all in the same window
  SELECT DISTINCT ON (user_id) user_id, app_version, region, plan
  FROM recent r
  WHERE NOT EXISTS (SELECT 1 FROM recent e WHERE e.user_id = r.user_id AND e.status_code >= 500)
  ORDER BY user_id, created_at DESC
)
(SELECT user_id AS id, 'failing' AS status, left(error_message, 300) AS error, app_version, region, plan
 FROM failing LIMIT 100)
UNION ALL
(SELECT user_id, 'healthy', '', app_version, region, plan
 FROM healthy ORDER BY random() LIMIT 200);

-- MySQL 8: replace DISTINCT ON with ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY created_at DESC) = 1,
-- random() with RAND(), and run: mysql --batch ... (then convert the tab-separated output to CSV).
