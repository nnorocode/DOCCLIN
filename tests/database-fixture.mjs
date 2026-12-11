import { PGlite } from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
export async function databaseFixture() {
 const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}');
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
 create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
 alter table storage.objects enable row level security;
 create function public.rls_auto_enable() returns void language sql as $$select$$;`);
 const files=['202609290001_access_foundation.sql','202609300001_clinical_records.sql','20261014011317_business_state_persistence.sql','20261014012311_private_app_files.sql','20261014012651_complete_business_signup.sql','20261014013648_app_file_cleanup.sql','20261014015905_internal_workflows.sql','20261014021223_individual_time_clock.sql','20261014021537_account_profile.sql','20261014022321_integration_price_history.sql','20261014023049_record_history_and_returns.sql','20261014023908_signed_document_validation.sql','20261014024349_authoritative_material_costs.sql','20261014030711_internal_sales_finance.sql','20261014071203_serialized_state_writes.sql','20261014072300_validate_workflow_inputs.sql','20261014073005_protect_payment_state.sql','20261021053411_commission_receipts.sql','20261021053416_assistant_management.sql','20261022000210_assistant_insights_request_index.sql','20261022000855_assistant_financial_aggregates.sql','20261022001142_assistant_queue_eligibility.sql','20261211025942_respect_sale_payment_terms.sql'];
 for(const file of files)await db.exec(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
 const owner='40000000-0000-0000-0000-000000000001',other='40000000-0000-0000-0000-000000000002';
 await db.exec(`insert into auth.users(id,email)values('${owner}','owner@example.invalid'),('${other}','other@example.invalid');`);
 const asUser=async(id)=>db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','${id}',false);`);
 await asUser(owner);const business=(await db.query("select public.create_owned_business('Fixture','Owner') as id")).rows[0].id;
 await asUser(other);const otherBusiness=(await db.query("select public.create_owned_business('Other','Other') as id")).rows[0].id;
 await db.exec(`reset role;update public.businesses set status='approved';`);await asUser(owner);
 const writeState=async(key,value)=>{const rows=await db.query('select version from public.business_state where business_id=$1 and state_key=$2',[business,key]);return db.query('select public.write_business_state($1,$2,$3,$4) as result',[business,key,typeof value==='string'?value:JSON.stringify(value),rows.rows[0]?.version??0]);};
 return {db,owner,other,business,otherBusiness,asUser,writeState};
}
