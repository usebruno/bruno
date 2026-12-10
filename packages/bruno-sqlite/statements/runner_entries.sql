-- name: insert_runner_entry :exec
INSERT INTO runner_entries (request_uid, workspace_uid, collection_uid, item_uid, iteration_index, created_at, updated_at)
VALUES (@request_uid, @workspace_uid, @collection_uid, @item_uid, @iteration_index, @created_at, @created_at)
ON CONFLICT (request_uid) DO NOTHING;

-- name: delete_collection_runner_entries :many
DELETE FROM runner_entries WHERE collection_uid = @collection_uid
RETURNING request_uid AS requestUid;

-- name: delete_workspace_runner_entries :many
DELETE FROM runner_entries WHERE workspace_uid = @workspace_uid
RETURNING request_uid AS requestUid;

-- name: delete_all_runner_entries :many
DELETE FROM runner_entries
RETURNING request_uid AS requestUid;
