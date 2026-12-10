-- name: insert_request_log_message :one
INSERT INTO request_log_messages (request_uid, sequence, direction, size, body_file_id, created_at)
SELECT @request_uid, COALESCE(MAX(sequence), 0) + 1, @direction, @size, @body_file_id, @created_at
FROM request_log_messages
WHERE request_uid = @request_uid
HAVING EXISTS (SELECT 1 FROM request_logs WHERE request_uid = @request_uid)
RETURNING sequence;

-- name: list_request_log_messages :many
SELECT
  sequence,
  direction,
  size,
  body_file_id AS bodyFileId,
  created_at AS createdAt
FROM request_log_messages
WHERE request_uid = @request_uid
ORDER BY sequence
LIMIT @limit OFFSET @offset;

-- name: delete_unreferenced_request_log_messages :many
DELETE FROM request_log_messages
WHERE request_uid IN (SELECT value FROM json_each(@request_uids))
  AND NOT EXISTS (SELECT 1 FROM timeline_entries WHERE timeline_entries.request_uid = request_log_messages.request_uid)
  AND NOT EXISTS (SELECT 1 FROM network_entries WHERE network_entries.request_uid = request_log_messages.request_uid)
  AND NOT EXISTS (SELECT 1 FROM history_entries WHERE history_entries.request_uid = request_log_messages.request_uid)
  AND NOT EXISTS (SELECT 1 FROM runner_entries WHERE runner_entries.request_uid = request_log_messages.request_uid)
RETURNING body_file_id AS bodyFileId;
