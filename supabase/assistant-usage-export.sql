-- Read-only, administrative SQL Editor export. Run separately per test company.
-- Replace the placeholder with the chosen company. No names, questions, responses or IDs exported.
-- Rates/FX are supplied to the offline report, never guessed here.
with selected_business as (
  select '<UUID_DA_EMPRESA_DE_TESTE>'::uuid as id
), bounds as (
  select b.id,
    date_trunc('month', now() at time zone coalesce(c.timezone, 'America/Sao_Paulo'))
      at time zone coalesce(c.timezone, 'America/Sao_Paulo') as month_start
  from selected_business b
  left join public.assistant_config c on c.business_id = b.id
)
select jsonb_build_object(
  'source', 'openai-recorded',
  'attempts', coalesce(jsonb_agg(jsonb_build_object(
    'kind', kind, 'status', status,
    'input_tokens', input_tokens, 'cached_tokens', cached_tokens,
    'output_tokens', output_tokens
  ) order by recorded_at), '[]'::jsonb)
) as report_input
from public.assistant_attempts a
join bounds b on a.business_id = b.id
where recorded_at >= b.month_start;
