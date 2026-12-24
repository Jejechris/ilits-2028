-- PostgreSQL memerlukan commit sebelum nilai enum baru dipakai pada constraint atau query.
alter type docs_ops.resource_kind add value if not exists 'CANVA';
