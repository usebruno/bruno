-- name: insert_request_history :exec
INSERT INTO request_history (id, window_id, payload_file_id, body_file_id)
VALUES (@id, @window_id, @payload_file_id, @body_file_id);

-- name: get_request_history :one
SELECT payload_file_id, body_file_id FROM request_history
WHERE id = @id AND window_id = @window_id;

-- name: delete_request_history :many
DELETE FROM request_history
WHERE window_id = @window_id AND id IN (SELECT value FROM json_each(@ids))
RETURNING payload_file_id, body_file_id;

-- name: delete_request_history_batch :many
DELETE FROM request_history
WHERE rowid IN (SELECT rowid FROM request_history LIMIT 100)
RETURNING payload_file_id, body_file_id;
