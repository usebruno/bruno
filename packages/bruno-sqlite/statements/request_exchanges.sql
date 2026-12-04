-- name: insert_request_exchange :exec
INSERT OR IGNORE INTO request_exchanges (request_uid, method, url) VALUES (@request_uid, @method, @url);

-- name: update_request_exchange :exec
UPDATE request_exchanges SET
  status = COALESCE(@status, status),
  status_text = COALESCE(@status_text, status_text),
  duration = COALESCE(@duration, duration),
  size = COALESCE(@size, size),
  request_file_id = COALESCE(@request_file_id, request_file_id),
  response_file_id = COALESCE(@response_file_id, response_file_id),
  body_file_id = COALESCE(@body_file_id, body_file_id),
  tests = COALESCE(@tests, tests),
  assertions = COALESCE(@assertions, assertions)
WHERE request_uid = @request_uid;

-- name: get_request_exchange :one
SELECT
  request_file_id AS requestFileId,
  response_file_id AS responseFileId,
  body_file_id AS bodyFileId,
  tests,
  assertions
FROM request_exchanges
WHERE request_uid = @request_uid;

-- name: delete_unreferenced_request_exchanges :many
DELETE FROM request_exchanges
WHERE NOT EXISTS (SELECT 1 FROM single_request_entries WHERE single_request_entries.request_uid = request_exchanges.request_uid)
RETURNING request_file_id AS requestFileId, response_file_id AS responseFileId, body_file_id AS bodyFileId;
