-- ============================================================================
-- Migrasi 20: Tambah 4 nilai enum jabatan organisasi baru pada
-- public.organization_position: PO, BPH, KASUBDIV, WAKASUBDIV.
-- (Dipisah dari migrasi 21 karena PostgreSQL melarang pemakaian nilai enum baru
-- pada transaksi yang sama dengan ALTER TYPE ... ADD VALUE.)
-- ============================================================================

alter type public.organization_position add value if not exists 'PO';
alter type public.organization_position add value if not exists 'BPH';
alter type public.organization_position add value if not exists 'KASUBDIV';
alter type public.organization_position add value if not exists 'WAKASUBDIV';
