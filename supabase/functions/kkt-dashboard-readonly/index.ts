// Production read-only gateway. No browser-side privileged credentials.
import postgres from "npm:postgres@3.4.7";
const origin="https://kkt-setia-sdn-bhd.github.io";
const base="/functions/v1/kkt-dashboard-readonly/";
const resources=new Set(["accounting","documents","projects","claims","property"]);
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
 if(resource!=="accounting")return reply(503,{error:"RESOURCE_NOT_READY"});
 const items=await tx`select id::text as id, original_name, category, archive_verified_at, business_processing_complete from kkt_inbox.finance_archive_read_v1 order by id limit 100`;
 return reply(200,{items,asOf:new Date().toISOString(),source:"verified",scope:"verified_archive_metadata_only",nextCursor:null});
 });
 }catch{return reply(503,{error:"SERVICE_UNAVAILABLE"});}
 finally{if(sql)await sql.end({timeout:1}).catch(()=>{});}
});
