// Read-only dashboard integration. Session provider is deliberately not implemented until approved sign-in UI is available.
// Future authentication module must call setSession with a verified user's short-lived access token in memory.
const base="https://pejlmgmpgihbhoqxmdrp.supabase.co/functions/v1/kkt-dashboard-readonly/";
const allowed=new Set(["overview","accounting","documents","workers","payroll","tasks","system","projects","claims","petty-cash","purchasing","property"]);
let session=null, controller=null, generation=0;
const current=()=>location.hash.slice(1);
function clear(){generation++;controller?.abort();controller=null;for(const section of document.querySelectorAll("[data-api-results]"))section.replaceChildren();for(const status of document.querySelectorAll("[data-api-status]"))status.textContent="Secure session required. No business data displayed.";}
export function setSession(accessToken){clear();session=typeof accessToken==="string"&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(accessToken)?accessToken:null;void load();}
function line(parent,value){const p=document.createElement("p");p.textContent=value;parent.append(p);}
const safe=v=>typeof v==="string"||typeof v==="number"?String(v):"Not available";
async function load(){
 const id=current();clear();if(!allowed.has(id))return;
 const section=document.getElementById(id),status=section.querySelector("[data-api-status]"),results=section.querySelector("[data-api-results]");
 if(!session)return;
 const seq=generation;controller=new AbortController();
 status.textContent="Loading verified records…";
 try{
 const res=await fetch(base+id,{method:"GET",headers:{Authorization:"Bearer "+session,Accept:"application/json"},credentials:"omit",cache:"no-store",redirect:"error",signal:controller.signal});
 if(seq!==generation)return;
 if(res.status===401||res.status===403){session=null;clear();status.textContent="Access denied or session expired.";return;}
 if(!res.ok)throw Error("unavailable");
 const data=await res.json();if(seq!==generation)return;
 const expected=id==="accounting"?"verified_archive_metadata_only":id==="documents"?"company_index_metadata_only":id==="claims"?"historical_claim_report_review_only":id==="petty-cash"?"historical_petty_cash_review_only":id==="purchasing"?"historical_po_latest_revision_only":id==="property"?"company_property_index_counts_only":"database_record_counts_only";
 if(data.source!=="verified"||data.scope!==expected||!Array.isArray(data.items)||data.items.length>100||typeof data.asOf!=="string"||!Number.isFinite(Date.parse(data.asOf)))throw Error("invalid");
 status.textContent="Verified source · "+new Date(data.asOf).toLocaleString();
 if(!data.items.length)line(results,"No records returned.");
 for(const item of data.items){
 if(!item||typeof item!=="object")throw Error("invalid");
 if(id==="accounting")line(results,safe(item.original_name)+" · "+safe(item.category)+" · "+(item.business_processing_complete===true?"Processing marked complete":item.business_processing_complete===false?"Processing pending":"Processing unknown"));
 else if(id==="documents")line(results,safe(item.original_name)+" · "+safe(item.modified_at));
 else if(id==="claims"){line(results,"Historical report: "+safe(item.report_date));line(results,"Reported total (RM): "+safe(item.reported_total));line(results,"Group total (RM): "+safe(item.group_total));line(results,"Difference (RM): "+safe(item.difference));line(results,"Groups: "+safe(item.group_count)+" · "+safe(item.review_status));}
 else if(id==="petty-cash"){line(results,safe(item.person_name)+" · "+safe(item.records)+" records");line(results,"Historical DR (RM): "+safe(item.dr_total)+" · CR (RM): "+safe(item.cr_total));line(results,safe(item.first_date)+" — "+safe(item.last_date)+" · Bank reconciliation pending: "+safe(item.pending));}
 else if(id==="purchasing"){line(results,safe(item.po_number)+" · Version "+safe(item.revision)+" · Project "+safe(item.project_code));line(results,safe(item.supplier)+" · "+safe(item.source_date));line(results,"Reported PO amount (RM): "+safe(item.reported_total)+" · "+safe(item.line_count)+" lines");line(results,"Linked files: "+safe(item.artifact_count)+" · "+safe(item.review_status));}
 else line(results,safe(item.label)+": "+safe(item.records));
 }
 if(id==="documents")line(results,"Latest up to 100 eligible index records; full browsing not yet enabled.");
 if(id==="accounting")line(results,"Archive metadata only; not ledger entries or balances.");
 if(id==="petty-cash")line(results,"Historical source totals only; not current cash balances.");
 if(id==="claims")line(results,"Not a current balance. Payment and retention reconciliation pending.");
 if(id==="purchasing")line(results,"Latest imported historical revision per PO, up to 100 records. Approval not verified; DO and live purchase processing not yet connected. Not an outstanding payable balance.");
 if(id==="property")line(results,"Company-classified asset/property file index only. Not a property register, rental income, rent balance or private portfolio.");
 if(id==="projects")line(results,"File classification counts only; not project master records or project status.");
 if(expected==="database_record_counts_only")line(results,"Record counts only; not completed business validation or live health.");
 }catch(e){if(seq===generation){results.replaceChildren();status.textContent="Data unavailable. No fallback data displayed.";}}
}
window.addEventListener("hashchange",load);
window.addEventListener("pagehide",()=>{session=null;clear();});
document.querySelectorAll("[data-api-refresh]").forEach(b=>b.addEventListener("click",load));
void load();
