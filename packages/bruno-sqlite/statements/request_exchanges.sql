-- name: insert_request_exchange :exec
INSERT OR IGNORE INTO request_exchanges (request_uid, request_method, request_url, created_at, updated_at)
VALUES (@request_uid, @request_method, @request_url, @created_at, @created_at);

-- name: update_request_exchange :exec
UPDATE request_exchanges SET
  response_status = COALESCE(@response_status, response_status),
  response_status_text = COALESCE(@response_status_text, response_status_text),
  round_trip_ms = COALESCE(@round_trip_ms, round_trip_ms),
  response_size = COALESCE(@response_size, response_size),
  request_file_id = COALESCE(@request_file_id, request_file_id),
  response_file_id = COALESCE(@response_file_id, response_file_id),
  response_body_file_id = COALESCE(@response_body_file_id, response_body_file_id),
  tests = COALESCE(@tests, tests),
  assertions = COALESCE(@assertions, assertions),
  updated_at = @updated_at
WHERE request_uid = @request_uid;

-- name: get_request_exchange :one
SELECT
  request_file_id AS requestFileId,
  response_file_id AS responseFileId,
  response_body_file_id AS bodyFileId,
  tests,
  assertions
FROM request_exchanges
WHERE request_uid = @request_uid;

-- name: delete_unreferenced_request_exchanges :many
DELETE FROM request_exchanges
WHERE NOT EXISTS (SELECT 1 FROM single_request_entries WHERE single_request_entries.request_uid = request_exchanges.request_uid)
RETURNING request_file_id AS requestFileId, response_file_id AS responseFileId, response_body_file_id AS bodyFileId;
