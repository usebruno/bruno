-- name: insert_single_request_entry :exec
INSERT OR IGNORE INTO single_request_entries (
  request_uid, workspace_uid, collection_uid, item_uid, in_timeline, in_network, created_at, updated_at
) VALUES (
  @request_uid, @workspace_uid, @collection_uid, @item_uid, 1, 1, @created_at, @created_at
);

-- name: list_timeline_single_request_entries :many
SELECT
  single_request_entries.request_uid AS requestUid,
  single_request_entries.item_uid AS itemUid,
  request_exchanges.request_method AS method,
  request_exchanges.request_url AS url,
  request_exchanges.response_status AS status,
  request_exchanges.response_status_text AS statusText,
  request_exchanges.round_trip_ms AS duration,
  request_exchanges.response_size AS size,
  single_request_entries.created_at AS createdAt
FROM single_request_entries
JOIN request_exchanges ON request_exchanges.request_uid = single_request_entries.request_uid
WHERE single_request_entries.collection_uid = @collection_uid
  AND single_request_entries.item_uid = @item_uid
  AND single_request_entries.in_timeline = 1
ORDER BY single_request_entries.created_at DESC, single_request_entries.rowid DESC
LIMIT @limit OFFSET @offset;

-- name: list_network_single_request_entries :many
SELECT
  single_request_entries.request_uid AS requestUid,
  single_request_entries.collection_uid AS collectionUid,
  single_request_entries.item_uid AS itemUid,
  request_exchanges.request_method AS method,
  request_exchanges.request_url AS url,
  request_exchanges.response_status AS status,
  request_exchanges.response_status_text AS statusText,
  request_exchanges.round_trip_ms AS duration,
  request_exchanges.response_size AS size,
  single_request_entries.created_at AS createdAt
FROM single_request_entries
JOIN request_exchanges ON request_exchanges.request_uid = single_request_entries.request_uid
WHERE single_request_entries.workspace_uid = @workspace_uid AND single_request_entries.in_network = 1
ORDER BY single_request_entries.created_at DESC, single_request_entries.rowid DESC
LIMIT @limit OFFSET @offset;

-- name: clear_timeline_single_request_entries :exec
UPDATE single_request_entries SET in_timeline = 0, updated_at = @updated_at
WHERE collection_uid = @collection_uid AND item_uid = @item_uid AND in_timeline = 1;

-- name: clear_network_single_request_entries :exec
UPDATE single_request_entries SET in_network = 0, updated_at = @updated_at WHERE workspace_uid = @workspace_uid AND in_network = 1;

-- name: delete_workspace_single_request_entries :exec
DELETE FROM single_request_entries WHERE workspace_uid = @workspace_uid;

-- name: reset_session_single_request_entries :exec
UPDATE single_request_entries SET in_timeline = 0, in_network = 0, updated_at = @updated_at;

-- name: delete_unlisted_single_request_entries :exec
DELETE FROM single_request_entries WHERE in_timeline = 0 AND in_network = 0;
