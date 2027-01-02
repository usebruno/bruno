-- name: delete_workspace_runs :many
DELETE FROM runs WHERE workspace_uid = @workspace_uid
RETURNING data_file_id AS dataFileId;
