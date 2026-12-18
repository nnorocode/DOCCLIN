alter table public.clinic_whatsapp_connections
  add column greeting_template text check (greeting_template ~ '^docclin_[a-z0-9_]{1,80}$');
