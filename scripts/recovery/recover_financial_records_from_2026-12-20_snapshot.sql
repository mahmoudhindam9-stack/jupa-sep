-- MANUAL, ONE-TIME PRODUCTION DATA RECOVERY SCRIPT.
-- Do NOT add this file to the automatic Supabase migration runner.
-- Run only after the sync-bridge migration 20261221122500 has been applied,
-- after checking the expected 36 voucher / 133 treasury-transaction candidates.
-- Restore only records that were active in the 2026-12-20 daily snapshot
-- and are now missing behind newer stale tombstones. This is an additive,
-- audited merge: current-only records and unrelated deleted records remain intact.
BEGIN;

DO $recovery$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_now_iso text := to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_restore_at bigint := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
  v_snapshot_state jsonb;
  v_global_state jsonb;
  v_delta_state jsonb;
  v_deleted_entities jsonb;
  v_sync_meta jsonb;
  v_restored_vouchers jsonb := '[]'::jsonb;
  v_restored_transactions jsonb := '[]'::jsonb;
  v_merged_vouchers jsonb := '[]'::jsonb;
  v_merged_transactions jsonb := '[]'::jsonb;
  v_recovery_entries jsonb := '[]'::jsonb;
  v_bounded_entries jsonb := '[]'::jsonb;
  v_recent_change_ids jsonb := '[]'::jsonb;
  v_recent_idempotency_keys jsonb := '[]'::jsonb;
  v_base_revision bigint;
  v_next_revision bigint;
  v_oldest_revision bigint;
  v_voucher_ids text[] := ARRAY[]::text[];
  v_transaction_ids text[] := ARRAY[]::text[];
  v_voucher_count integer := 0;
  v_transaction_count integer := 0;
  v_backup_id bigint;
  v_current_row jsonb;
  v_current_log_row jsonb;
  v_updated_rows integer;
BEGIN
  -- Lock both current rows so no sync write can interleave with this recovery.
  SELECT state, to_jsonb(s)
    INTO v_global_state, v_current_row
  FROM public.erp_store_state s
  WHERE id = 'global_erp_state'
  FOR UPDATE;

  IF v_global_state IS NULL THEN
    RAISE EXCEPTION 'Recovery stopped: global_erp_state is missing.';
  END IF;

  SELECT state, to_jsonb(s)
    INTO v_delta_state, v_current_log_row
  FROM public.erp_store_state s
  WHERE id = 'erp_sync_delta_log'
  FOR UPDATE;

  IF v_delta_state IS NULL THEN
    RAISE EXCEPTION 'Recovery stopped: erp_sync_delta_log is missing.';
  END IF;

  -- Use the exact audited snapshot timestamp, not a generated row ID.
  SELECT row_record.value -> 'state'
    INTO v_snapshot_state
  FROM backup_private.daily_snapshots d
  CROSS JOIN LATERAL jsonb_array_elements(
    COALESCE(d.snapshot_data -> 'public.erp_store_state', '[]'::jsonb)
  ) AS row_record(value)
  WHERE d.snapshot_label = 'daily'
    AND d.snapshot_at = '2026-12-20T21:55:00.199495+00:00'::timestamptz
    AND row_record.value ->> 'id' = 'global_erp_state'
  LIMIT 1;

  IF v_snapshot_state IS NULL THEN
    RAISE EXCEPTION 'Recovery stopped: audited 2026-12-20 daily snapshot was not found.';
  END IF;

  v_base_revision := COALESCE((v_global_state -> '_syncMeta' ->> 'revision')::bigint, 0);
  IF v_base_revision IS DISTINCT FROM (v_delta_state ->> 'latestRevision')::bigint THEN
    RAISE EXCEPTION
      'Recovery stopped: global revision % differs from delta-log latest revision %.',
      v_base_revision, v_delta_state ->> 'latestRevision';
  END IF;

  -- Preserve the exact pre-recovery rows in the backup schema before any mutation.
  INSERT INTO backup_private.daily_snapshots (
    snapshot_label,
    table_counts,
    snapshot_data
  )
  VALUES (
    'pre_financial_sync_recovery_2026-12-21',
    jsonb_build_object(
      'global_state_revision', v_base_revision,
      'vouchers', jsonb_array_length(COALESCE(v_global_state -> 'vouchers', '[]'::jsonb)),
      'treasuryTransactions', jsonb_array_length(COALESCE(v_global_state -> 'treasuryTransactions', '[]'::jsonb)),
      'journalEntries', jsonb_array_length(COALESCE(v_global_state -> 'journalEntries', '[]'::jsonb))
    ),
    jsonb_build_object(
      'captured_at', v_now,
      'purpose', 'before additive restore of active financial records from 2026-12-20 snapshot',
      'source_snapshot_at', '2026-12-20T21:55:00.199495+00:00',
      'global_erp_state_row', v_current_row,
      'erp_sync_delta_log_row', v_current_log_row
    )
  )
  RETURNING id INTO v_backup_id;

  -- Restore only rows that were active in the source snapshot, have no tombstone
  -- in that snapshot, and are absent from the current cloud array.
  SELECT COALESCE(
    jsonb_agg(
      jsonb_set(v.value, '{_syncRestoreAt}', to_jsonb(v_restore_at), true)
      ORDER BY
        COALESCE(
          NULLIF(v.value ->> 'updated_at_ms', '')::numeric,
          NULLIF(v.value ->> '_updatedAt', '')::numeric,
          CASE
            WHEN COALESCE(v.value ->> 'updated_at', v.value ->> 'created_at', v.value ->> 'date')
                 ~ '^\d{4}-\d{2}-\d{2}'
            THEN floor(extract(epoch FROM
              COALESCE(v.value ->> 'updated_at', v.value ->> 'created_at', v.value ->> 'date')::timestamptz
            ) * 1000)
            ELSE 0
          END,
          0
        ) DESC,
        v.value ->> 'id'
    ),
    '[]'::jsonb
  )
  INTO v_restored_vouchers
  FROM jsonb_array_elements(COALESCE(v_snapshot_state -> 'vouchers', '[]'::jsonb)) AS v(value)
  WHERE COALESCE(v.value ->> 'id', '') <> ''
    AND COALESCE((v.value ->> 'deleted')::boolean, false) = false
    AND NOT (COALESCE(v_snapshot_state -> 'deletedEntities' -> 'vouchers', '{}'::jsonb) ? (v.value ->> 'id'))
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(COALESCE(v_global_state -> 'vouchers', '[]'::jsonb)) AS c(value)
      WHERE c.value ->> 'id' = v.value ->> 'id'
    );

  SELECT COALESCE(
    jsonb_agg(
      jsonb_set(t.value, '{_syncRestoreAt}', to_jsonb(v_restore_at), true)
      ORDER BY
        COALESCE(
          NULLIF(t.value ->> 'updated_at_ms', '')::numeric,
          NULLIF(t.value ->> '_updatedAt', '')::numeric,
          CASE
            WHEN COALESCE(t.value ->> 'updated_at', t.value ->> 'created_at', t.value ->> 'date')
                 ~ '^\d{4}-\d{2}-\d{2}'
            THEN floor(extract(epoch FROM
              COALESCE(t.value ->> 'updated_at', t.value ->> 'created_at', t.value ->> 'date')::timestamptz
            ) * 1000)
            ELSE 0
          END,
          0
        ) DESC,
        t.value ->> 'id'
    ),
    '[]'::jsonb
  )
  INTO v_restored_transactions
  FROM jsonb_array_elements(COALESCE(v_snapshot_state -> 'treasuryTransactions', '[]'::jsonb)) AS t(value)
  WHERE COALESCE(t.value ->> 'id', '') <> ''
    AND COALESCE((t.value ->> 'deleted')::boolean, false) = false
    AND NOT (COALESCE(v_snapshot_state -> 'deletedEntities' -> 'treasuryTransactions', '{}'::jsonb) ? (t.value ->> 'id'))
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(COALESCE(v_global_state -> 'treasuryTransactions', '[]'::jsonb)) AS c(value)
      WHERE c.value ->> 'id' = t.value ->> 'id'
    );

  v_voucher_count := jsonb_array_length(v_restored_vouchers);
  v_transaction_count := jsonb_array_length(v_restored_transactions);

  -- The reviewed preflight found exactly these missing active records. Stop
  -- rather than broaden the recovery if production has changed since that audit.
  IF v_voucher_count <> 36 OR v_transaction_count <> 133 THEN
    RAISE EXCEPTION
      'Recovery stopped: expected 36 active vouchers and 133 active treasury transactions, found % and %.',
      v_voucher_count, v_transaction_count;
  END IF;

  -- Merge by immutable record ID; never replace current-only or newer cloud rows.
  SELECT COALESCE(array_agg(value ->> 'id'), ARRAY[]::text[])
    INTO v_voucher_ids
  FROM jsonb_array_elements(v_restored_vouchers) AS rows(value);

  SELECT COALESCE(array_agg(value ->> 'id'), ARRAY[]::text[])
    INTO v_transaction_ids
  FROM jsonb_array_elements(v_restored_transactions) AS rows(value);

  SELECT COALESCE(
    jsonb_agg(
      merged.value
      ORDER BY
        COALESCE(
          NULLIF(merged.value ->> 'updated_at_ms', '')::numeric,
          NULLIF(merged.value ->> '_updatedAt', '')::numeric,
          CASE
            WHEN COALESCE(merged.value ->> 'updated_at', merged.value ->> 'created_at', merged.value ->> 'date')
                 ~ '^\d{4}-\d{2}-\d{2}'
            THEN floor(extract(epoch FROM
              COALESCE(merged.value ->> 'updated_at', merged.value ->> 'created_at', merged.value ->> 'date')::timestamptz
            ) * 1000)
            ELSE 0
          END,
          0
        ) DESC,
        merged.ordinality
    ),
    '[]'::jsonb
  )
  INTO v_merged_vouchers
  FROM jsonb_array_elements(
    COALESCE(v_global_state -> 'vouchers', '[]'::jsonb) || v_restored_vouchers
  ) WITH ORDINALITY AS merged(value, ordinality);

  SELECT COALESCE(
    jsonb_agg(
      merged.value
      ORDER BY
        COALESCE(
          NULLIF(merged.value ->> 'updated_at_ms', '')::numeric,
          NULLIF(merged.value ->> '_updatedAt', '')::numeric,
          CASE
            WHEN COALESCE(merged.value ->> 'updated_at', merged.value ->> 'created_at', merged.value ->> 'date')
                 ~ '^\d{4}-\d{2}-\d{2}'
            THEN floor(extract(epoch FROM
              COALESCE(merged.value ->> 'updated_at', merged.value ->> 'created_at', merged.value ->> 'date')::timestamptz
            ) * 1000)
            ELSE 0
          END,
          0
        ) DESC,
        merged.ordinality
    ),
    '[]'::jsonb
  )
  INTO v_merged_transactions
  FROM jsonb_array_elements(
    COALESCE(v_global_state -> 'treasuryTransactions', '[]'::jsonb) || v_restored_transactions
  ) WITH ORDINALITY AS merged(value, ordinality);

  -- Clear only tombstones for the exact restored IDs. Every other tombstone,
  -- including intentionally deleted vouchers, remains untouched.
  v_deleted_entities := CASE
    WHEN jsonb_typeof(v_global_state -> 'deletedEntities') = 'object'
      THEN v_global_state -> 'deletedEntities'
    ELSE '{}'::jsonb
  END;
  v_deleted_entities := jsonb_set(
    v_deleted_entities,
    ARRAY['vouchers'],
    COALESCE(v_deleted_entities -> 'vouchers', '{}'::jsonb) - v_voucher_ids,
    true
  );
  v_deleted_entities := jsonb_set(
    v_deleted_entities,
    ARRAY['treasuryTransactions'],
    COALESCE(v_deleted_entities -> 'treasuryTransactions', '{}'::jsonb) - v_transaction_ids,
    true
  );

  v_global_state := jsonb_set(v_global_state, '{vouchers}', v_merged_vouchers, true);
  v_global_state := jsonb_set(v_global_state, '{treasuryTransactions}', v_merged_transactions, true);
  v_global_state := jsonb_set(v_global_state, '{deletedEntities}', v_deleted_entities, true);

  -- Publish recovery as ordinary idempotent upsert deltas so every connected
  -- EXE/browser receives the same merge through the existing Vercel gateway.
  WITH rows_to_publish AS (
    SELECT
      'vouchers'::text AS entity_type,
      value ->> 'id' AS entity_id,
      value AS payload
    FROM jsonb_array_elements(v_restored_vouchers)
    UNION ALL
    SELECT
      'treasuryTransactions'::text AS entity_type,
      value ->> 'id' AS entity_id,
      value AS payload
    FROM jsonb_array_elements(v_restored_transactions)
  ),
  ordered_rows AS (
    SELECT
      entity_type,
      entity_id,
      payload,
      row_number() OVER (
        ORDER BY
          COALESCE(
            NULLIF(payload ->> 'updated_at_ms', '')::numeric,
            NULLIF(payload ->> '_syncRestoreAt', '')::numeric,
            CASE
              WHEN COALESCE(payload ->> 'updated_at', payload ->> 'created_at', payload ->> 'date')
                   ~ '^\d{4}-\d{2}-\d{2}'
              THEN floor(extract(epoch FROM
                COALESCE(payload ->> 'updated_at', payload ->> 'created_at', payload ->> 'date')::timestamptz
              ) * 1000)
              ELSE 0
            END,
            0
          ),
          entity_type,
          entity_id
      ) AS sequence_number
    FROM rows_to_publish
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'revision', v_base_revision + sequence_number,
        'changeId', 'recovery-20261221-' || substr(md5(entity_type || ':' || entity_id), 1, 24),
        'deviceId', 'recovery-restore-20261221',
        'entityType', entity_type,
        'entityId', entity_id,
        'operation', 'upsert',
        'payload', payload,
        'timestamp', v_now_iso
      )
      ORDER BY sequence_number
    ),
    '[]'::jsonb
  )
  INTO v_recovery_entries
  FROM ordered_rows;

  v_next_revision := v_base_revision + v_voucher_count + v_transaction_count;

  SELECT COALESCE(jsonb_agg(item ORDER BY revision), '[]'::jsonb)
    INTO v_bounded_entries
  FROM (
    SELECT elem AS item, (elem ->> 'revision')::bigint AS revision
    FROM jsonb_array_elements(
      COALESCE(v_delta_state -> 'entries', '[]'::jsonb) || v_recovery_entries
    ) AS elem
    ORDER BY revision DESC
    LIMIT 500
  ) AS bounded;

  v_oldest_revision := COALESCE(
    (v_bounded_entries -> 0 ->> 'revision')::bigint,
    v_next_revision
  );

  SELECT COALESCE(jsonb_agg(item ORDER BY ordinality), '[]'::jsonb)
    INTO v_recent_change_ids
  FROM (
    SELECT value AS item, ordinality
    FROM jsonb_array_elements(
      COALESCE(v_delta_state -> 'recentChangeIds', '[]'::jsonb) ||
      COALESCE((SELECT jsonb_agg(entry -> 'changeId' ORDER BY (entry ->> 'revision')::bigint)
                FROM jsonb_array_elements(v_recovery_entries) AS entry), '[]'::jsonb)
    ) WITH ORDINALITY AS recent(value, ordinality)
    ORDER BY ordinality DESC
    LIMIT 200
  ) AS recent_bounded;

  SELECT COALESCE(jsonb_agg(item ORDER BY ordinality), '[]'::jsonb)
    INTO v_recent_idempotency_keys
  FROM (
    SELECT value AS item, ordinality
    FROM jsonb_array_elements(
      COALESCE(v_global_state -> '_syncMeta' -> 'recentIdempotencyKeys', '[]'::jsonb) ||
      COALESCE((SELECT jsonb_agg(entry -> 'changeId' ORDER BY (entry ->> 'revision')::bigint)
                FROM jsonb_array_elements(v_recovery_entries) AS entry), '[]'::jsonb)
    ) WITH ORDINALITY AS recent(value, ordinality)
    ORDER BY ordinality DESC
    LIMIT 200
  ) AS recent_bounded;

  v_sync_meta := CASE
    WHEN jsonb_typeof(v_global_state -> '_syncMeta') = 'object'
      THEN v_global_state -> '_syncMeta'
    ELSE '{}'::jsonb
  END;
  v_sync_meta := jsonb_set(v_sync_meta, '{revision}', to_jsonb(v_next_revision), true);
  v_sync_meta := jsonb_set(v_sync_meta, '{serverTime}', to_jsonb(v_now_iso), true);
  v_sync_meta := jsonb_set(v_sync_meta, '{lastDeviceId}', to_jsonb('recovery-restore-20261221'::text), true);
  v_sync_meta := jsonb_set(v_sync_meta, '{oldestDeltaRevision}', to_jsonb(v_oldest_revision), true);
  v_sync_meta := jsonb_set(v_sync_meta, '{recentIdempotencyKeys}', v_recent_idempotency_keys, true);

  v_global_state := jsonb_set(v_global_state, '{_syncMeta}', v_sync_meta, true);
  v_global_state := jsonb_set(v_global_state, '{_updatedAt}', to_jsonb(v_restore_at), true);

  v_delta_state := jsonb_build_object(
    'oldestRevision', v_oldest_revision,
    'latestRevision', v_next_revision,
    'resetEpoch', COALESCE((v_global_state ->> 'productionResetEpoch')::numeric, 0),
    'recentChangeIds', v_recent_change_ids,
    'entries', v_bounded_entries
  );

  -- This is the same transaction-local marker used by the validated delta RPC:
  -- it bypasses stale-snapshot shrink heuristics only for this audited additive merge.
  PERFORM set_config('app.erp_sync_delta_apply', 'on', true);

  UPDATE public.erp_store_state
     SET state = v_global_state,
         updated_at = v_now
   WHERE id = 'global_erp_state';
  GET DIAGNOSTICS v_updated_rows = ROW_COUNT;
  IF v_updated_rows <> 1 THEN
    RAISE EXCEPTION 'Recovery stopped: global_erp_state update did not affect exactly one row.';
  END IF;

  UPDATE public.erp_store_state
     SET state = v_delta_state,
         updated_at = v_now
   WHERE id = 'erp_sync_delta_log';
  GET DIAGNOSTICS v_updated_rows = ROW_COUNT;
  IF v_updated_rows <> 1 THEN
    RAISE EXCEPTION 'Recovery stopped: erp_sync_delta_log update did not affect exactly one row.';
  END IF;

  RAISE NOTICE
    'Financial recovery committed: % vouchers, % treasury transactions, % new delta revisions, backup snapshot id %.',
    v_voucher_count, v_transaction_count, v_voucher_count + v_transaction_count, v_backup_id;
END;
$recovery$;

COMMIT;
