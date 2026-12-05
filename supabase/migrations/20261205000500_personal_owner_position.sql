-- PostgreSQL memerlukan commit sebelum nilai enum baru dipakai oleh migration berikutnya.
alter type public.organization_position add value 'OWNER';
