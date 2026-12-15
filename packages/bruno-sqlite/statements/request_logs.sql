-- name: insert_request_log :one
INSERT INTO request_logs (
  request_uid, protocol, request_method, request_url, collection_environment, global_environment, created_at, updated_at
)
VALUES (
  @request_uid, @protocol, @request_method, @request_url, @collection_environment, @global_environment, @created_at, @created_at
)
ON CONFLICT (request_uid) DO NOTHING
RETURNING id;

-- name: update_request_log :exec
UPDATE request_logs SET
  response_status = COALESCE(@response_status, response_status),
  response_status_text = COALESCE(@response_status_text, response_status_text),
  response_size = COALESCE(@response_size, response_size),
  round_trip_ms = COALESCE(@round_trip_ms, round_trip_ms),
  tests = COALESCE(@tests, tests),
  assertions = COALESCE(@assertions, assertions),
  request_headers_file_id = COALESCE(@request_headers_file_id, request_headers_file_id),
  request_body_file_id = COALESCE(@request_body_file_id, request_body_file_id),
  response_metadata_file_id = COALESCE(@response_metadata_file_id, response_metadata_file_id),
  response_headers_file_id = COALESCE(@response_headers_file_id, response_headers_file_id),
  response_body_file_id = COALESCE(@response_body_file_id, response_body_file_id),
  updated_at = @updated_at
WHERE request_uid = @request_uid;

-- name: get_request_log :one
SELECT
  request_method AS requestMethod,
  request_url AS requestUrl,
  created_at AS createdAt,
  tests,
  assertions,
  collection_environment AS collectionEnvironment,
  global_environment AS globalEnvironment,
  request_headers_file_id AS requestHeadersFileId,
  request_body_file_id AS requestBodyFileId,
  response_metadata_file_id AS responseMetadataFileId,
  response_headers_file_id AS responseHeadersFileId,
  response_body_file_id AS responseBodyFileId
FROM request_logs
WHERE request_uid = @request_uid;

-- name: delete_unreferenced_request_logs :many
DELETE FROM request_logs
WHERE id IN (SELECT value FROM json_each(@request_log_ids))
  AND NOT EXISTS (SELECT 1 FROM timeline_entries WHERE timeline_entries.request_log_id = request_logs.id)
  AND NOT EXISTS (SELECT 1 FROM network_entries WHERE network_entries.request_log_id = request_logs.id)
  AND NOT EXISTS (SELECT 1 FROM history_entries WHERE history_entries.request_log_id = request_logs.id)
  AND NOT EXISTS (SELECT 1 FROM runner_entries WHERE runner_entries.request_log_id = request_logs.id)
RETURNING
  request_headers_file_id AS requestHeadersFileId,
  request_body_file_id AS requestBodyFileId,
  response_metadata_file_id AS responseMetadataFileId,
  response_headers_file_id AS responseHeadersFileId,
  response_body_file_id AS responseBodyFileId;

-- name: get_request_log_summary :one
SELECT
  request_uid AS requestUid,
  request_method AS method,
  request_url AS url,
  response_status AS status,
  response_status_text AS statusText,
  response_size AS size,
  round_trip_ms AS duration,
  tests,
  assertions,
  created_at AS createdAt
FROM request_logs
WHERE request_uid = @request_uid;
