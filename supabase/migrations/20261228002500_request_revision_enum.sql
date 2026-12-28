-- ============================================================================
-- Migrasi 25: Tambah status REVISION_REQUESTED pada enum request_status
--             (dipisah dalam file tersendiri agar nilai enum ter-commit
--             sebelum dipakai di fungsi & constraint Migrasi 26).
-- ============================================================================

alter type requests_ops.request_status add value if not exists 'REVISION_REQUESTED' after 'IN_PROGRESS';
