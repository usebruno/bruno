-- name: search_index_upsert_entry :exec
INSERT INTO search_index
  (collection_path, relative_path, entity_type, request_display_name, collection_display_name, folder_path, folder_display_name, request_method, request_url, protocol, sequence, parse_error,
   file_modified_at_ns, file_content_hash, created_at, updated_at)
VALUES
  (@collection_path, @request_path, 'request', @request_name,
   COALESCE((SELECT c.request_display_name FROM search_index c WHERE c.collection_path = @collection_path AND c.relative_path = ''), @collection_name),
   @folder_path,
   CASE WHEN @folder_path IS NULL THEN NULL
        ELSE COALESCE((SELECT f.request_display_name FROM search_index f WHERE f.collection_path = @collection_path AND f.relative_path = @folder_path), @folder_name) END,
   @request_type, @request_url, @request_protocol, @request_seq, @request_error, @mtime, @hash, @created_at, @updated_at)
ON CONFLICT(collection_path, relative_path) DO UPDATE SET
  request_display_name = excluded.request_display_name,
  collection_display_name = excluded.collection_display_name,
  folder_path = excluded.folder_path,
  folder_display_name = excluded.folder_display_name,
  request_method = excluded.request_method,
  request_url = excluded.request_url,
  protocol = excluded.protocol,
  sequence = excluded.sequence,
  parse_error = excluded.parse_error,
  file_modified_at_ns = excluded.file_modified_at_ns,
  file_content_hash = excluded.file_content_hash,
  updated_at = excluded.updated_at
WHERE excluded.file_modified_at_ns >= COALESCE(search_index.file_modified_at_ns, 0);

-- name: search_index_delete_entry :exec
DELETE FROM search_index
WHERE collection_path = @collection_path AND relative_path = @request_path AND entity_type = 'request';

-- name: search_index_entries_metadata :many :bigints
SELECT relative_path AS requestPath, file_modified_at_ns AS mtime, file_content_hash AS hash
FROM search_index
WHERE collection_path = @collection_path AND entity_type = 'request';

-- name: search_index_rows_for_collection :many
SELECT relative_path AS requestPath, request_display_name AS requestName,
       request_method AS requestType, request_url AS requestUrl,
       protocol AS requestProtocol, sequence AS requestSeq
FROM search_index
WHERE collection_path = @collection_path AND entity_type = 'request';

-- name: search_index_count_requests_in_collection :one
SELECT COUNT(*) AS total
FROM search_index
WHERE collection_path = @collection_path
  -- Same fields the sidebar filters on (request name/url + folder name), so the count equals the rows shown
  AND (
    (entity_type = 'request' AND (request_display_name LIKE @like ESCAPE '\' OR request_url LIKE @like ESCAPE '\'))
    OR (entity_type = 'folder' AND request_display_name LIKE @like ESCAPE '\')
  );

-- name: search_index_collection_naming :one
SELECT request_display_name AS collectionName, name_source_path AS sourcePath
FROM search_index
WHERE collection_path = @collection_path AND relative_path = '';

-- name: search_index_naming_owner :one
SELECT relative_path AS path, entity_type AS entity
FROM search_index
WHERE collection_path = @collection_path AND entity_type <> 'request' AND name_source_path = @source_path
LIMIT 1;

-- name: search_index_name_collection :exec
INSERT INTO search_index (collection_path, relative_path, entity_type, request_display_name, collection_display_name, name_source_path, file_modified_at_ns, file_content_hash, created_at, updated_at)
VALUES (@collection_path, '', 'collection', COALESCE(@name, @fallback_name), COALESCE(@name, @fallback_name),
        @source_path, @mtime, @hash, @created_at, @updated_at)
ON CONFLICT(collection_path, relative_path) DO UPDATE SET
  request_display_name = COALESCE(@name, search_index.request_display_name),
  collection_display_name = COALESCE(@name, search_index.request_display_name),
  name_source_path = excluded.name_source_path,
  file_modified_at_ns = excluded.file_modified_at_ns,
  file_content_hash = excluded.file_content_hash,
  updated_at = excluded.updated_at
WHERE @mtime IS NULL OR @mtime >= COALESCE(search_index.file_modified_at_ns, 0);

-- name: search_index_apply_collection_name :exec
UPDATE search_index
SET collection_display_name = @collection_name, updated_at = @updated_at
WHERE collection_path = @collection_path AND entity_type <> 'collection' AND collection_display_name IS NOT @collection_name;

-- name: search_index_name_folder :exec
INSERT INTO search_index (collection_path, relative_path, entity_type, request_display_name, collection_display_name, sequence, name_source_path, file_modified_at_ns, file_content_hash, created_at, updated_at)
VALUES (@collection_path, @folder_path, 'folder', @folder_name, @collection_name, @seq, @source_path, @mtime, @hash, @created_at, @updated_at)
ON CONFLICT(collection_path, relative_path) DO UPDATE SET
  request_display_name = excluded.request_display_name,
  sequence = excluded.sequence,
  name_source_path = excluded.name_source_path,
  file_modified_at_ns = excluded.file_modified_at_ns,
  file_content_hash = excluded.file_content_hash,
  updated_at = excluded.updated_at
WHERE @mtime IS NULL OR @mtime >= COALESCE(search_index.file_modified_at_ns, 0);

-- name: search_index_apply_folder_name :exec
UPDATE search_index
SET folder_display_name = @folder_name, updated_at = @updated_at
WHERE collection_path = @collection_path AND entity_type = 'request' AND folder_path = @folder_path
  AND folder_display_name IS NOT @folder_name;

-- name: search_index_clear_naming :exec
UPDATE search_index
SET name_source_path = NULL, file_modified_at_ns = NULL, file_content_hash = NULL, updated_at = @updated_at
WHERE collection_path = @collection_path AND entity_type <> 'request' AND name_source_path = @source_path;

-- name: search_index_folders_for_collection :many
SELECT relative_path AS folderPath, request_display_name AS name, sequence AS seq
FROM search_index
WHERE collection_path = @collection_path AND entity_type = 'folder';

-- name: search_index_clear :exec
DELETE FROM search_index;

-- name: search_index_size :one
SELECT COALESCE(SUM(LENGTH(CAST(collection_path AS BLOB)) + LENGTH(CAST(relative_path AS BLOB))
                    + LENGTH(CAST(request_display_name AS BLOB)) + LENGTH(CAST(COALESCE(request_url, '') AS BLOB))
                    + LENGTH(CAST(COALESCE(parse_error, '') AS BLOB))), 0) AS bytes
FROM search_index;
