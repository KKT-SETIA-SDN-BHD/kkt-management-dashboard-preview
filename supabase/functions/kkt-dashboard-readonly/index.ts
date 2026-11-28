// Production read-only gateway. No browser-side privileged credentials.
import postgres from "npm:postgres@3.4.7";
const origin="https://kkt-setia-sdn-bhd.github.io";
const base="/functions/v1/kkt-dashboard-readonly/";
const resources=new Set(["accounting","documents","projects","claims","property","workers","payroll","tasks","system","overview","petty-cash","purchasing"]);
Deno.serve(async(req)=>{
 const o=req.headers.get("origin");
 const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Type":"application/json",...(o===origin?{"Access-Control-Allow-Origin":origin,"Vary":"Origin"}:{})};
 const reply=(status:number,b:unknown)=>new Response(JSON.stringify(b),{status,headers});
 if(o&&o!==origin)return reply(403,{error:"ORIGIN_DENIED"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:{...headers,"Access-Control-Allow-Methods":"GET, OPTIONS","Access-Control-Allow-Headers":"authorization, apikey, content-type"}});
 if(req.method!=="GET")return reply(405,{error:"METHOD_NOT_ALLOWED"});
 const u=new URL(req.url), resource=u.pathname.slice(base.length);
 if(!u.pathname.startsWith(base)||!resources.has(resource)||u.search)return reply(404,{error:"NOT_FOUND"});
 const a=req.headers.get("authorization")||"";
 if(!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(a))return reply(401,{error:"AUTH_REQUIRED"});
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_ANON_KEY"),db=Deno.env.get("SUPABASE_DB_URL");
 if(!url||!key||!db)return reply(503,{error:"NOT_CONFIGURED"});
 let sql;
 try{
 const ar=await fetch(url+"/auth/v1/user",{headers:{apikey:key,Authorization:a}});
 if(!ar.ok)return reply(401,{error:"AUTH_INVALID"});
 const user=await ar.json();
 if(!user.id||user.is_anonymous)return reply(401,{error:"AUTH_INVALID"});
 const payload=a.slice(7).split(".")[1].replace(/-/g,"+").replace(/_/g,"/");
 const claims=JSON.parse(atob(payload.padEnd(Math.ceil(payload.length/4)*4,"=")));
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 if(claims.sub!==user.id||!uuid.test(user.id)||!uuid.test(claims.session_id||"")||claims.role!=="authenticated")return reply(401,{error:"AUTH_INVALID"});
 sql=postgres(db,{max:1,prepare:false,connect_timeout:5,idle_timeout:5,ssl:"require"});
 return await sql.begin("read only",async tx=>{
 await tx`set local statement_timeout = '5s'`;
 const [session]=await tx`select exists(select 1 from auth.sessions where id=${claims.session_id}::uuid and user_id=${user.id}::uuid and (not_after is null or not_after>now())) as ok`;
 if(!session.ok)return reply(401,{error:"SESSION_INVALID"});
 const [grant]=await tx`select exists(select 1 from kkt_core.memberships m join kkt_core.organizations o on o.id=m.org_id join kkt_core.member_roles r on r.org_id=m.org_id and r.user_id=m.user_id where m.user_id=${user.id}::uuid and m.active and o.code='kkt-company' and r.role_code='finance_reader') as ok`;
 if(!grant.ok)return reply(403,{error:"ACCESS_DENIED"});
 if(resource==="documents"){
 const [ops]=await tx`select exists(select 1 from kkt_core.memberships m join kkt_core.organizations o on o.id=m.org_id join kkt_core.member_roles r on r.org_id=m.org_id and r.user_id=m.user_id where m.user_id=${user.id}::uuid and m.active and o.code='kkt-company' and r.role_code='ops_reader') as ok`;
 if(!ops.ok)return reply(403,{error:"ACCESS_DENIED"});
 const items=await tx`select id::text as id, regexp_replace(relative_path, '^.*/', '') as original_name, size_bytes, modified_at, indexed_at from kkt_index.onedrive_file_metadata where organization_scope='kkt-company' and classification='COMPANY' and relative_path like 'KKT AI PROJECTS/%' order by id desc limit 100`;
 return reply(200,{items,asOf:new Date().toISOString(),source:"verified",scope:"company_index_metadata_only",nextCursor:null,limit:100});
 }
 if(["workers","payroll","tasks","system","overview"].includes(resource)){
 const roles=await tx`select r.role_code from kkt_core.memberships m join kkt_core.organizations o on o.id=m.org_id join kkt_core.member_roles r on r.org_id=m.org_id and r.user_id=m.user_id where m.user_id=${user.id}::uuid and m.active and o.code='kkt-company'`;
 const has=(r:string)=>roles.some(x=>x.role_code===r);
 // Only the single authorized management role combination may read cross-module aggregate counts.
 if(!has("hr_reader")||!has("hr_manager")||!has("ops_reader"))return reply(403,{error:"ACCESS_DENIED"});
 let items;
 if(resource==="workers")items=await tx`select 'Roster records' as label,count(*)::int as records from kkt_hr.foreign_worker_roster`;
 else if(resource==="payroll")items=await tx`select 'Monthly payroll records' as label,count(*)::int as records from kkt_hr.worker_monthly_payroll`;
 else if(resource==="tasks")items=await tx`select 'HR review queue records' as label,count(*)::int as records from kkt_hr.worker_review_queue`;
 else if(resource==="system")items=await tx`select 'Task registry records' as label,count(*)::int as records from kkt_core.task_registry union all select 'Execution receipt records',count(*)::int from kkt_core.execution_receipts union all select 'WACLI message registrations',count(*)::int from kkt_inbox.wacli_messages`;
 else items=await tx`select 'Verified finance archive records' as label,count(*)::int as records from kkt_inbox.finance_archive_read_v1 union all select 'Eligible company document index records',count(*)::int from kkt_index.onedrive_file_metadata where organization_scope='kkt-company' and classification='COMPANY' and relative_path like 'KKT AI PROJECTS/%'`;
 return reply(200,{items,asOf:new Date().toISOString(),source:"verified",scope:"database_record_counts_only",nextCursor:null});
 }
 if(resource==="projects"){
 const [ops]=await tx`select exists(select 1 from kkt_core.memberships m join kkt_core.organizations o on o.id=m.org_id join kkt_core.member_roles r on r.org_id=m.org_id and r.user_id=m.user_id where m.user_id=${user.id}::uuid and m.active and o.code='kkt-company' and r.role_code='ops_reader') as ok`;
 if(!ops.ok)return reply(403,{error:"ACCESS_DENIED"});
 const items=await tx`select 'Active project classified file index records' as label,count(*)::int as records from kkt_index.onedrive_file_metadata where organization_scope='kkt-company' and classification='COMPANY' and archive_destination_v2='KKT AI PROJECTS/01 ACTIVE PROJECTS' union all select 'Historical project classified file index records',count(*)::int from kkt_index.onedrive_file_metadata where organization_scope='kkt-company' and classification='COMPANY' and archive_destination_v2='KKT AI PROJECTS/PROJECT LIBRARY - HISTORICAL'`;
 return reply(200,{items,asOf:new Date().toISOString(),source:"verified",scope:"database_record_counts_only",nextCursor:null});
 }
 if(resource==="claims"){
 const [ops]=await tx`select exists(select 1 from kkt_core.memberships m join kkt_core.organizations o on o.id=m.org_id join kkt_core.member_roles r on r.org_id=m.org_id and r.user_id=m.user_id where m.user_id=${user.id}::uuid and m.active and o.code='kkt-company' and r.role_code='ops_reader') as ok`;
 if(!ops.ok)return reply(403,{error:"ACCESS_DENIED"});
 const items=await tx`select report_date::text,reported_total::text,group_total::text,difference::text,review_status,jsonb_array_length(extracted_groups) as group_count from kkt_qs.claim_report_review where organization_scope='kkt-company' and review_status='REVIEW_REQUIRED' order by report_date desc,source_item_id limit 100`;
 return reply(200,{items,asOf:new Date().toISOString(),source:"verified",scope:"historical_claim_report_review_only",nextCursor:null});
 }
 if(resource==="petty-cash"){
 const [ops]=await tx`select exists(select 1 from kkt_core.memberships m join kkt_core.organizations o on o.id=m.org_id join kkt_core.member_roles r on r.org_id=m.org_id and r.user_id=m.user_id where m.user_id=${user.id}::uuid and m.active and o.code='kkt-company' and r.role_code='ops_reader') as ok`;
 if(!ops.ok)return reply(403,{error:"ACCESS_DENIED"});
 const items=await tx`select person_name, count(*)::int as records, coalesce(sum(dr),0)::text as dr_total, coalesce(sum(cr),0)::text as cr_total, min(transaction_date)::text as first_date,max(transaction_date)::text as last_date,count(*) filter(where reconciliation_status='BANK_RECONCILIATION_PENDING')::int as pending from kkt_petty.historical_entry_review where organization_scope='kkt-company' group by person_name order by person_name limit 100`;
 return reply(200,{items,asOf:new Date().toISOString(),source:"verified",scope:"historical_petty_cash_review_only",nextCursor:null});
 }
 if(resource==="purchasing"){
 const [ops]=await tx`select exists(select 1 from kkt_core.memberships m join kkt_core.organizations o on o.id=m.org_id join kkt_core.member_roles r on r.org_id=m.org_id and r.user_id=m.user_id where m.user_id=${user.id}::uuid and m.active and o.code='kkt-company' and r.role_code='ops_reader') as ok`;
 if(!ops.ok)return reply(403,{error:"ACCESS_DENIED"});
 const items=await tx`select distinct on (h.org_id,h.po_number) h.po_number,h.revision,h.supplier,p.project_code,h.source_date::text,h.reported_total::text as reported_total,(select count(*)::int from kkt_purchasing.po_lines l where l.po_id=h.id and l.revision=h.revision) as line_count,(select count(*)::int from kkt_purchasing.po_artifacts a where a.po_id=h.id and a.revision=h.revision) as artifact_count,'HISTORICAL_UNVERIFIED_APPROVAL' as review_status from kkt_purchasing.po_headers h join kkt_projects.projects p on p.org_id=h.org_id and p.id=h.project_id join kkt_core.organizations o on o.id=h.org_id where o.code='kkt-company' and h.historical_import order by h.org_id,h.po_number,h.revision desc limit 100`;
 return reply(200,{items,asOf:new Date().toISOString(),source:"verified",scope:"historical_po_latest_revision_only",nextCursor:null,limit:100});
 }
 if(resource==="property"){
 const [ops]=await tx`select exists(select 1 from kkt_core.memberships m join kkt_core.organizations o on o.id=m.org_id join kkt_core.member_roles r on r.org_id=m.org_id and r.user_id=m.user_id where m.user_id=${user.id}::uuid and m.active and o.code='kkt-company' and r.role_code='ops_reader') as ok`;
 if(!ops.ok)return reply(403,{error:"ACCESS_DENIED"});
 const items=await tx`select 'Company asset/property classified file index records' as label,count(*)::int as records from kkt_index.onedrive_file_metadata where organization_scope='kkt-company' and classification='COMPANY' and archive_destination_v2='KKT AI PROJECTS/08 ASSETS PROPERTIES'`;
 return reply(200,{items,asOf:new Date().toISOString(),source:"verified",scope:"company_property_index_counts_only",nextCursor:null});
 }
 if(resource!=="accounting")return reply(503,{error:"RESOURCE_NOT_READY"});
 const items=await tx`select id::text as id, original_name, category, archive_verified_at, business_processing_complete from kkt_inbox.finance_archive_read_v1 order by id limit 100`;
 return reply(200,{items,asOf:new Date().toISOString(),source:"verified",scope:"verified_archive_metadata_only",nextCursor:null});
 });
 }catch{return reply(503,{error:"SERVICE_UNAVAILABLE"});}
 finally{if(sql)await sql.end({timeout:1}).catch(()=>{});}
});
