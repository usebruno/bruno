-- name: search_index_upsert_entry :exec
INSERT INTO search_index
  (collection_path, path, entity, name, collection_name, folder_path, folder_name, method, url, protocol, seq, error,
   mtime, hash)
VALUES
  (@collection_path, @request_path, 'request', @request_name,
   COALESCE((SELECT c.name FROM search_index c WHERE c.collection_path = @collection_path AND c.path = ''), @collection_name),
   @folder_path,
   CASE WHEN @folder_path IS NULL THEN NULL
        ELSE COALESCE((SELECT f.name FROM search_index f WHERE f.collection_path = @collection_path AND f.path = @folder_path), @folder_name) END,
   @request_type, @request_url, @request_protocol, @request_seq, @request_error, @mtime, @hash)
ON CONFLICT(collection_path, path) DO UPDATE SET
  name = excluded.name,
  collection_name = excluded.collection_name,
  folder_path = excluded.folder_path,
  folder_name = excluded.folder_name,
  method = excluded.method,
  url = excluded.url,
  protocol = excluded.protocol,
  seq = excluded.seq,
  error = excluded.error,
  mtime = excluded.mtime,
  hash = excluded.hash
-- a changed hash wins even with an older mtime (backup restore, rsync -t, clock skew)
WHERE excluded.hash IS NOT search_index.hash OR excluded.mtime >= COALESCE(search_index.mtime, 0);

-- name: search_index_delete_entry :exec
DELETE FROM search_index
WHERE collection_path = @collection_path AND path = @request_path AND entity = 'request';

-- name: search_index_entries_metadata :many :bigints
SELECT path AS requestPath, mtime, hash
FROM search_index
WHERE collection_path = @collection_path AND entity = 'request';

-- name: search_index_entries_metadata_for_paths :many :bigints
SELECT path AS requestPath, mtime, hash
FROM search_index
WHERE collection_path = @collection_path AND entity = 'request'
  AND path IN (SELECT value FROM json_each(@paths));

-- name: search_index_rows_for_collection :many
SELECT path AS requestPath, name AS requestName,
       method AS requestType, url AS requestUrl,
       protocol AS requestProtocol, seq AS requestSeq
FROM search_index
WHERE collection_path = @collection_path AND entity = 'request';

-- name: search_index_rows_for_paths :many
SELECT path AS requestPath, name AS requestName,
       method AS requestType, url AS requestUrl,
       protocol AS requestProtocol, seq AS requestSeq
FROM search_index
WHERE collection_path = @collection_path AND entity = 'request'
  AND path IN (SELECT value FROM json_each(@paths));

-- name: search_index_folders_for_paths :many
SELECT path AS folderPath, name, seq
FROM search_index
WHERE collection_path = @collection_path AND entity = 'folder'
  AND path IN (SELECT value FROM json_each(@paths));

-- same content, new mtime (git checkout, touch): remember it so later searches skip re-hashing
-- name: search_index_touch :exec
UPDATE search_index
SET mtime = @mtime
WHERE collection_path = @collection_path AND path = @request_path AND entity = 'request' AND hash = @hash;

-- name: search_index_count_requests_in_collection :one
SELECT COUNT(*) AS total
FROM search_index
WHERE collection_path = @collection_path
  -- Same fields the sidebar filters on (request name/url + folder name), so the count equals the rows shown
  AND (
    (entity = 'request' AND (name LIKE @like ESCAPE '\' OR url LIKE @like ESCAPE '\'))
    OR (entity = 'folder' AND name LIKE @like ESCAPE '\')
  );

-- name: search_index_collection_naming :one
SELECT name AS collectionName, source_path AS sourcePath
FROM search_index
WHERE collection_path = @collection_path AND path = '';

-- name: search_index_naming_owner :one
SELECT path, entity
FROM search_index
WHERE collection_path = @collection_path AND entity <> 'request' AND source_path = @source_path
LIMIT 1;

-- name: search_index_name_collection :exec
INSERT INTO search_index (collection_path, path, entity, name, collection_name, source_path, mtime, hash)
VALUES (@collection_path, '', 'collection', COALESCE(@name, @fallback_name), COALESCE(@name, @fallback_name),
        @source_path, @mtime, @hash)
ON CONFLICT(collection_path, path) DO UPDATE SET
  name = COALESCE(@name, search_index.name),
  collection_name = COALESCE(@name, search_index.name),
  source_path = excluded.source_path,
  mtime = excluded.mtime,
  hash = excluded.hash
WHERE @mtime IS NULL OR @hash IS NOT search_index.hash OR @mtime >= COALESCE(search_index.mtime, 0);

-- name: search_index_apply_collection_name :exec
UPDATE search_index
SET collection_name = @collection_name
WHERE collection_path = @collection_path AND entity <> 'collection' AND collection_name IS NOT @collection_name;

-- name: search_index_name_folder :exec
INSERT INTO search_index (collection_path, path, entity, name, collection_name, seq, source_path, mtime, hash)
VALUES (@collection_path, @folder_path, 'folder', @folder_name, @collection_name, @seq, @source_path, @mtime, @hash)
ON CONFLICT(collection_path, path) DO UPDATE SET
  name = excluded.name,
  seq = excluded.seq,
  source_path = excluded.source_path,
  mtime = excluded.mtime,
  hash = excluded.hash
WHERE @mtime IS NULL OR @hash IS NOT search_index.hash OR @mtime >= COALESCE(search_index.mtime, 0);

-- name: search_index_apply_folder_name :exec
UPDATE search_index
SET folder_name = @folder_name
WHERE collection_path = @collection_path AND entity = 'request' AND folder_path = @folder_path
  AND folder_name IS NOT @folder_name;

-- name: search_index_clear_naming :exec
UPDATE search_index
SET source_path = NULL, mtime = NULL, hash = NULL
WHERE collection_path = @collection_path AND entity <> 'request' AND source_path = @source_path;

-- name: search_index_folders_for_collection :many
SELECT path AS folderPath, name, seq
FROM search_index
WHERE collection_path = @collection_path AND entity = 'folder';

-- name: search_index_clear :exec
DELETE FROM search_index;

-- name: search_index_size :one
SELECT COALESCE(SUM(LENGTH(CAST(collection_path AS BLOB)) + LENGTH(CAST(path AS BLOB))
                    + LENGTH(CAST(name AS BLOB)) + LENGTH(CAST(COALESCE(url, '') AS BLOB))
                    + LENGTH(CAST(COALESCE(error, '') AS BLOB))), 0) AS bytes
FROM search_index;
