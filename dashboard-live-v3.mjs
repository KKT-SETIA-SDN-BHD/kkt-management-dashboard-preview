// Read-only dashboard using the existing KKT management account.
const authBase = "https://pejlmgmpgihbhoqxmdrp.supabase.co/auth/v1/";
const publishableKey = "sb_publishable_fbQKwuFYgxDNLwdBkemhAA_uE9WE-pS";
const base="https://pejlmgmpgihbhoqxmdrp.supabase.co/functions/v1/kkt-dashboard-readonly/";
const allowed=new Set(["overview","accounting","documents","workers","payroll","tasks","system","projects","claims","petty-cash","purchasing","property"]);
let session=null, controller=null, generation=0;
const current=()=>location.hash.slice(1);
const sessionKey = "kkt-management-access-v1";
const scopes = {
 accounting: "verified_archive_metadata_only", documents: "company_index_metadata_only",
 claims: "historical_claim_report_review_only", "petty-cash": "historical_petty_cash_review_only",
 purchasing: "historical_po_latest_revision_only", property: "company_property_index_counts_only",
};
function readSavedSession() {
 try { return sessionStorage.getItem(sessionKey); } catch { return null; }
}
function clear(){generation++;controller?.abort();controller=null;for(const section of document.querySelectorAll("[data-api-results]"))section.replaceChildren();for(const status of document.querySelectorAll("[data-api-status]"))status.textContent="Secure session required. No business data displayed.";}
function setSession(accessToken) {
 session = accessToken;
 try {
  if (session) sessionStorage.setItem(sessionKey, session);
  else sessionStorage.removeItem(sessionKey);
 } catch { /* The current page session still works when storage is unavailable. */ }
 accountButton.textContent = session ? "Sign out" : "Sign in";
 void load();
}
function line(parent,value){const p=document.createElement("p");p.textContent=value;parent.append(p);}
const safe=v=>typeof v==="string"||typeof v==="number"?String(v):"Not available";

// Preferences contain presentation values only. Access is always enforced by the gateway.
const panel=document.createElement("details");
panel.className="personalize";
panel.innerHTML=`<summary>Appearance & modules</summary>
<div class="prefs"><label>Layout<select id="layout"><option value="tiles">Tiles</option><option value="list">Compact list</option><option value="wide">Workspace</option></select></label>
<label>Palette<select id="palette"><option value="gold">KKT gold</option><option value="jade">Jade</option><option value="blue">Ocean</option><option value="plum">Orchid</option></select></label>
<label>Theme<select id="tone"><option value="dark">Dark</option><option value="light">Light</option><option value="auto">System</option></select></label>
<button type="button" class="quiet">Reset</button></div><section id="module-admin" hidden></section><small role="status"></small>`;
document.querySelector("main").prepend(panel);
for(const sel of panel.querySelectorAll("select")){
 const key="kkt.appearance."+sel.id;
 try{const v=localStorage.getItem(key);if([...sel.options].some(o=>o.value===v))sel.value=v;}catch{}
 const sync=()=>{document.documentElement.dataset[sel.id]=sel.value;try{localStorage.setItem(key,sel.value)}catch{}};
 sel.onchange=sync;sync();
}
panel.querySelector("button").onclick=()=>{for(const sel of panel.querySelectorAll(".prefs select")){sel.selectedIndex=0;sel.onchange()}};
let hiddenModules=new Set();
const admin=panel.querySelector("#module-admin");
const notice=panel.querySelector("small");
function applyPolicy(p){
 admin.replaceChildren();admin.hidden=true;
 hiddenModules=new Set(p.settings.filter(v=>v.member_id===p.self&&v.hidden).map(v=>v.module));
 if(hiddenModules.size){hiddenModules.add("overview");hiddenModules.add("system")}
 const links=[...document.querySelectorAll(".module-tile")];
 for(const link of links)link.hidden=hiddenModules.has(link.hash.slice(1));
 if(!p.director)return;
 admin.hidden=false;
 const who=document.createElement("select");
 who.setAttribute("aria-label","Active KKT member");
 for(const m of p.members)who.add(new Option(m.label||m.id,m.id));
 const box=document.createElement("div");
 admin.append("Director · module visibility within existing roles",who,box);
 function draw(){
  box.replaceChildren();
  for(const link of links){
   const module=link.hash.slice(1),member=who.value;
   const v=p.settings.find(x=>x.member_id===member&&x.module===module);
   const label=document.createElement("label"),input=document.createElement("input");
   input.type="checkbox";input.checked=!v?.hidden;
   input.onchange=async()=>{
    const token=session;
    input.disabled=true;
    try{
     const res=await fetch(base+"visibility",{method:"POST",redirect:"error",credentials:"omit",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({module,member,hidden:!input.checked,revision:v?.version??"0"})});
     if(!res.ok)throw Error();
     if(token===session)await load();
    }catch{input.checked=!input.checked;input.disabled=false;notice.textContent="Change not confirmed. Refresh before retrying."}
   };
   label.append(input,link.textContent.trim());box.append(label);
  }
 }
 who.onchange=draw;draw();
 admin.append("Overview and System are hidden when any module is restricted.");
}
async function load(){
 clear();const rev=generation;
 notice.textContent="";applyPolicy({settings:[]});
 if(session){
  try{
   const r=await fetch(base+"visibility",{headers:{Authorization:"Bearer "+session},cache:"no-store",redirect:"error",credentials:"omit"});
   if(rev!==generation)return;
   if(r.status===401){setSession(null);return}
   // Earlier read-only gateway does not implement visibility. It still enforces all existing grants.
   if(r.status===404)return loadAllowed();
   if(!r.ok)throw Error();
   const p=await r.json();if(rev!==generation)return;
   applyPolicy(p);
   if(hiddenModules.has(current())){location.hash="home";return}
  }catch{if(rev===generation)notice.textContent="Cannot verify module access. Refresh to retry.";return}
 }
 return loadAllowed();
}

async function loadAllowed(){
 const id=current();clear();
 if (!id || id === "home") return loadSummary();
 if(!allowed.has(id))return;
 const section=document.getElementById(id),status=section.querySelector("[data-api-status]"),results=section.querySelector("[data-api-results]");
 if(!session)return;
 const seq=generation;controller=new AbortController();
 status.textContent="Loading verified records…";
 try{
 const { response: res, data } = await readModule(id, controller.signal);
 if(seq!==generation)return;
 if(res.status===401){setSession(null);status.textContent="Session expired. Sign in again.";return;}
 if(res.status===403){status.textContent="Your account cannot access this module.";return;}
 if(!data)throw Error("unavailable");
 const expected = data.scope;
 status.textContent="Verified source · "+new Date(data.asOf).toLocaleString();
 if (id === "documents") { renderDocumentRegister(results, data.items); return; }
 if (id === "accounting") {
  renderPayables(results, data);
  renderHlbStatements(results, data.hlbStatements);
  return;
 }
 if (id === "purchasing") {
  renderActivePurchasing(results, data);
  return;
 }
 if(!data.items.length)line(results,"No records returned.");
 const items = id === "claims" ? newestFirst(data.items, item => item.report_date)
  : id === "petty-cash" ? newestFirst(data.items, item => item.last_date)
  : data.items;
 for(const item of items){
 if(!item||typeof item!=="object")throw Error("invalid");

 if(id==="claims")results.append(financeRecord("Report · " + safe(item.report_date), [
 ["Reported total", amount(item.reported_total)], ["Group total", amount(item.group_total)],
 ["Difference", amount(item.difference)], ["Groups", item.group_count],
 ["Review", safe(item.review_status).replaceAll("_", " ")],
 ]));
 else if(id==="petty-cash")results.append(financeRecord(safe(item.person_name) + " · " + safe(item.last_date), [
 ["Last transaction", item.last_date], ["First transaction", item.first_date],
 ["Records", item.records], ["Awaiting bank match", item.pending],
 ["Historical debit", amount(item.dr_total)], ["Historical credit", amount(item.cr_total)],
 ]));
 else line(results,safe(item.label)+": "+safe(item.records));
 }
 if(id==="documents")line(results,"Latest up to 100 eligible index records; full browsing not yet enabled.");
 if(id==="petty-cash")line(results,"Historical source totals only; not current cash balances.");
 if(id==="claims")line(results,"Not a current balance. Payment and retention reconciliation pending.");
 if(id==="property")line(results,"Company-classified asset/property file index only. Not a property register, rental income, rent balance or private portfolio.");
 if(id==="projects")line(results,"File classification counts only; not project master records or project status.");
 if(expected==="database_record_counts_only")line(results,"Record counts only; not completed business validation or live health.");
 if(id==="system"){
  const heading=document.createElement("h3");heading.textContent="Cloudflare worker health";results.append(heading);
  const allowedLabels=new Set(["Cloudflare Staging","Cloudflare Production"]);
  const allowedStates=new Set(["healthy","unavailable","unexpected_response"]);
  const health=Array.isArray(data.health)?data.health:[];
  if(health.length===2&&new Set(health.map(h=>h?.label)).size===2&&health.every(h=>h&&allowedLabels.has(h.label)&&allowedStates.has(h.status)&&h.scope==="worker_only"&&typeof h.checkedAt==="string"&&Number.isFinite(Date.parse(h.checkedAt)))){
   for(const h of health)line(results,h.label+": "+h.status.replaceAll("_"," ")+" · "+malaysiaTime.format(new Date(h.checkedAt)));
   line(results,"Worker liveness only. Not a business gateway or end-to-end authentication test.");
  }else line(results,"Live worker health unavailable. No simulated status displayed.");
 }

 }catch(e){if(seq===generation){results.replaceChildren();status.textContent="Data unavailable. No fallback data displayed.";}}
}
window.addEventListener("hashchange",load);

document.querySelectorAll("[data-api-refresh]").forEach(b=>b.addEventListener("click",load));

const accountButton = document.createElement("button");
accountButton.type = "button";
accountButton.className = "quiet";
accountButton.textContent = "Sign in";
const dialog = document.createElement("dialog");
dialog.setAttribute("aria-labelledby", "management-signin-title");
dialog.innerHTML = `<form method="post">
<h2 id="management-signin-title">Management sign in</h2>
<p><label>Email<br><input type="email" name="email" autocomplete="username" required></label></p>
<p><label>Password<br><input type="password" name="password" autocomplete="current-password" required></label></p>
<p role="status"></p>
<button type="submit">Sign in</button>
<button type="button">Cancel</button>
</form>`;
const form = dialog.querySelector("form");
const feedback = dialog.querySelector('[role="status"]');
const submit = dialog.querySelector('[type="submit"]');
let signInRequest;
document.querySelector(".top-in").append(accountButton);
document.body.append(dialog);

accountButton.addEventListener("click", () => {
 if (!session) {
  feedback.textContent = "";
  dialog.showModal();
  return;
 }
 const token = session;
 setSession(null);
 void fetch(authBase + "logout?scope=local", {
  method: "POST",
  headers: { apikey: publishableKey, Authorization: "Bearer " + token },
  credentials: "omit",
  redirect: "error",
 }).catch(() => {});
});
dialog.querySelector('[type="button"]').addEventListener("click", () => dialog.close());
dialog.addEventListener("close", () => {
 signInRequest?.abort();
 form.reset();
});
form.addEventListener("submit", async (event) => {
 event.preventDefault();
 if (signInRequest) return;
 const request = new AbortController();
 signInRequest = request;
 submit.disabled = true;
 feedback.textContent = "Signing in…";
 const { email, password } = form.elements;
 try {
  const response = await fetch(authBase + "token?grant_type=password", {
   method: "POST",
   headers: { apikey: publishableKey, "Content-Type": "application/json" },
   body: JSON.stringify({ email: email.value.trim(), password: password.value }),
   credentials: "omit",
   cache: "no-store",
   redirect: "error",
   signal: request.signal,
  });
  if (!response.ok) {
   feedback.textContent = response.status === 400 || response.status === 401
    ? "Check your email and password."
    : "Sign-in is temporarily unavailable. Try again later.";
   return;
  }
  const { access_token: token } = await response.json();
  if (typeof token !== "string" || token.split(".").length !== 3) throw Error("invalid session");
  if (request.signal.aborted || !dialog.open) return;
  setSession(token);
  dialog.close();
 } catch {
  if (!request.signal.aborted) feedback.textContent = "Sign-in is temporarily unavailable.";
 } finally {
  password.value = "";
  signInRequest = undefined;
  submit.disabled = false;
 }
});
window.addEventListener("pagehide", () => {
 signInRequest?.abort();
 if (dialog.open) dialog.close();
 clear();
});
window.addEventListener("pageshow", (event) => {
 if (event.persisted) setSession(readSavedSession());
});

async function readModule(id, signal) {
 const response = await fetch(base + id, {
  headers: { Authorization: "Bearer " + session, Accept: "application/json" },
  credentials: "omit", cache: "no-store", redirect: "error", signal,
 });
 if (!response.ok) return { response };
 const data = await response.json();
 if (data.source !== "verified" || data.scope !== (scopes[id] ?? "database_record_counts_only") ||
     !Array.isArray(data.items) || data.items.length > 100 ||
     !data.items.every(item => item && typeof item === "object") ||
     typeof data.asOf !== "string" || !Number.isFinite(Date.parse(data.asOf))) {
  throw Error("invalid dashboard response");
 }
 return { response, data };
}

const formatCount = new Intl.NumberFormat("en-MY");
const formatMoney = new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR" });
const malaysiaTime = new Intl.DateTimeFormat("en-MY", {
 dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kuala_Lumpur",
});
const countLabel = (count, singular, plural = singular + "s") =>
 formatCount.format(count) + " " + (count === 1 ? singular : plural);
const sum = (items, key) => items.reduce((total, item) => total + Number(item[key]), 0);
const cards = [
 ["accounting", "Supplier payables", ({ snapshot, payables }) => [
  snapshot && Array.isArray(payables) ? countLabel(new Set(payables.map(row => row.supplier_code)).size, "supplier") : "Awaiting UBS report",
  snapshot ? "UBS balance date: " + snapshot.as_of : "Verified balances pending",
 ]],
 ["claims", "Claims review", ({ items }) => [
  countLabel(items.length, "report"), items.length
   ? "Latest imported " + safe(items[0].report_date) + " · " + formatMoney.format(Number(items[0].reported_total)) + " reported"
   : "Historical reports requiring review",
 ]],
 ["petty-cash", "Petty cash reconciliation", ({ items }) => [
  countLabel(sum(items, "pending"), "entry", "entries"), "Bank matching pending · up to 100 personnel groups",
 ]],
 ["purchasing", "Purchase orders", (data) => [
  Array.isArray(data.projects) ? countLabel(recentActiveOrders(data).length, "PO") : "Unavailable",
  "Active projects · PO dates in the last 60 days",
 ]],
 ["workers", "Foreign worker roster", ({ items }) => [
  items.length ? countLabel(items[0].records, "record") : "Unavailable", "Imported roster",
 ]],
 ["tasks", "HR review queue", ({ items }) => [
  items.length ? countLabel(items[0].records, "record") : "Unavailable", "Worker records in the review queue",
 ]],
 ["projects", "Project documentation", ({ items }) => [
  countLabel(sum(items, "records"), "file"), "Active and historical project file index",
 ]],
];

async function loadSummary() {
 const status = document.querySelector("#ken-summary [data-api-status]");
 const results = document.querySelector("#ken-summary .ken-grid");
 if (!session) {
  status.textContent = "Sign in to see company activity.";
  return;
 }
 const seq = generation;
 controller = new AbortController();
 status.textContent = "Loading company activity…";
 const signal = controller.signal;
 const responses = await Promise.allSettled(cards.map(([id]) => hiddenModules.has(id)?null:readModule(id, signal)));
 if (seq !== generation) return;
 if (responses.some(result => result.value?.response.status === 401)) {
  setSession(null);
  status.textContent = "Session expired. Sign in again.";
  return;
 }
 const timestamps = [];
 const actions = document.createElement("ul");
 const addAction = (id, message) => {
  const item = document.createElement("li");
  const link = document.createElement("a");
  link.href = "#" + id;
  link.textContent = message;
  item.append(link);
  actions.append(item);
 };
 cards.forEach(([id, title, describe], index) => {
  if(hiddenModules.has(id)) return;
  const data = responses[index].value?.data;
  const link = document.createElement("a");
  link.href = "#" + id;
  link.className = "ken-card";
  if (!data) addAction(id, title + " · source unavailable");
  else if (id === "accounting" && !data.snapshot) addAction(id, "Supplier balances · awaiting verified UBS report");
  else if (id === "accounting") {
   const overdue = new Set((data.payables ?? []).filter(row => Number(row.overdue) > 0).map(row => row.supplier_code));
   if (overdue.size) addAction(id, countLabel(overdue.size, "supplier") + " with overdue bills · UBS " + data.snapshot.as_of);
  } else if (id === "purchasing" && (!data.projects?.length || data.projects.some(project => project.coverage_complete !== true))) {
   addAction(id, "PO / DO · source reconciliation incomplete");
  } else if (id === "petty-cash" && sum(data.items, "pending") > 0) {
   addAction(id, countLabel(sum(data.items, "pending"), "Petty Cash entry", "Petty Cash entries") + " awaiting bank matching");
  } else if (id === "claims" && data.items.length) {
   addAction(id, countLabel(data.items.length, "historical claim report") + " awaiting review");
  }
  const label = document.createElement("h3");
  label.textContent = title;
  const value = document.createElement("strong");
  const detail = document.createElement("small");
  [value.textContent, detail.textContent] = data ? describe(data) : ["Unavailable", "Open module for status"];
  link.append(label, value, detail);
  results.append(link);
  if (data) timestamps.push(Date.parse(data.asOf));
 });
 if (actions.childElementCount) {
  const title = document.createElement("h2");
  title.textContent = "Needs attention";
  document.querySelector("#ken-actions").append(title, actions);
 }
 status.textContent = timestamps.length
  ? "Checked " + malaysiaTime.format(Math.min(...timestamps)) + " MYT" +
    (timestamps.length < cards.filter(([id])=>!hiddenModules.has(id)).length ? " · some modules unavailable" : "")
  : "Company activity is temporarily unavailable.";
}

const supplierNames = {
 "ardency construction and trading sdn bhd": "Ardency",
 "nanyang expertise sdn bhd": "Nanyang",
};

function supplierLabel(value) {
 if (typeof value !== "string" || !value.trim()) return "Unknown";
 const name = value.trim().replace(/\s+/g, " ");
 return supplierNames[name.toLowerCase()] ??
  (name.replace(/\s+(?:sdn\.?\s*bhd\.?|berhad|bhd\.?)$/i, "") || name);
}

function renderPurchaseOrders(results, items) {
 const ordered = [...items].sort((left, right) =>
  (right.source_date ?? "").localeCompare(left.source_date ?? "") ||
  String(right.po_number ?? "").localeCompare(String(left.po_number ?? ""), "en", { numeric: true }));
 const table = document.createElement("table");
 table.className = "po-do-table";
 table.setAttribute("aria-label", "Purchase orders and delivery order receipts");
 const heading = table.createTHead().insertRow();
 for (const label of ["Company", "PO No.", "DO"]) {
  const cell = document.createElement("th");
  cell.scope = "col";
  cell.textContent = label;
  heading.append(cell);
 }
 const body = table.createTBody();
 for (const item of ordered) {
  const row = body.insertRow();
  const company = row.insertCell();
  company.textContent = supplierLabel(item.supplier);
  if (typeof item.supplier === "string") company.title = item.supplier;
  const purchaseOrder = row.insertCell();
  addDocumentLink(purchaseOrder, safe(item.po_number), item.original_documents, ["OFFICE", "SITE"]);
  if (Number(item.revision) > 1) {
   purchaseOrder.classList.add("po-revised");
   const revision = document.createElement("small");
   revision.className = "po-revision-label";
   revision.textContent = "Rev. " + item.revision;
   purchaseOrder.append(revision);
  }
  const receipt = row.insertCell();
  const receivedDate = item.do_received_date;
  if (typeof receivedDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(receivedDate)) {
   const [year, month, day] = receivedDate.split("-");
   addDocumentLink(receipt, day + "/" + month + "/" + year, item.original_documents, ["DO"]);
  } else {
   addDocumentLink(receipt, item.do_received === false ? "Not received" : "Unverified", item.original_documents, ["DO"]);
  }
 }
 results.append(table);
}

function addDocumentLink(cell, label, documents, variants) {
 cell.textContent = label;
 if (!Array.isArray(documents)) return;
 for (const variant of variants) {
  for (const documentInfo of documents) {
   if (documentInfo?.variant !== variant || typeof documentInfo.url !== "string") continue;
   let url;
   try { url = new URL(documentInfo.url); } catch { continue; }
   if (url.origin !== "https://onedrive.live.com" || url.username || url.password) continue;
   const link = document.createElement("a");
   link.href = url.href;
   link.target = "_blank";
   link.rel = "noopener noreferrer";
   link.textContent = label;
   cell.replaceChildren(link);
   return;
  }
 }
}

function recentActiveOrders(data) {
 const dateParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kuala_Lumpur", year: "numeric", month: "2-digit", day: "2-digit",
 }).formatToParts(new Date(data.asOf));
 const part = type => Number(dateParts.find(value => value.type === type).value);
 const today = Date.UTC(part("year"), part("month") - 1, part("day"));
 const firstDate = new Date(today - 59 * 86400000).toISOString().slice(0, 10);
 const lastDate = new Date(today).toISOString().slice(0, 10);
 const activeCodes = new Set(data.projects.map(project => project.project.split(" - ", 1)[0]));
 return data.items.filter(item => activeCodes.has(item.project_code) &&
  typeof item.source_date === "string" && item.source_date >= firstDate && item.source_date <= lastDate);
}

function renderActivePurchasing(results, data) {
 if (!Array.isArray(data.projects)) {
  line(results, "Active project purchase orders are temporarily unavailable.");
  return;
 }
 if (!data.projects.length) {
  line(results, "No active projects found in the company file index.");
  return;
 }
 const recent = recentActiveOrders(data);
 if (recent.some(item => Number(item.revision) > 1)) {
  const legend = document.createElement("p");
  legend.className = "po-revised-legend";
  legend.textContent = "Amber PO cell · revised order";
  results.append(legend);
 }
 for (const project of data.projects) {
  const heading = document.createElement("h3");
  heading.textContent = project.project;
  results.append(heading);
  const code = project.project.split(" - ", 1)[0];
  const orders = recent.filter(item => item.project_code === code);
  if (orders.length) {
   const priced = orders.filter(order => order.reported_total != null && order.reported_total !== "" && Number.isFinite(Number(order.reported_total)));
   const withoutPdf = orders.filter(order => !order.original_documents?.some(file => file.variant === "OFFICE" || file.variant === "SITE")).length;
   results.append(financeRecord("PO summary · last 60 days", [
    ["Indexed purchase orders", orders.length],
    ["Reported total · known amounts", priced.length ? amount(sum(priced, "reported_total")) : null],
    ["Amount unavailable", orders.length - priced.length],
    ["Original PO link unavailable", withoutPdf],
   ]));
   renderPurchaseOrders(results, orders);
   if (project.coverage_complete !== true) line(results, "Known records · source reconciliation incomplete.");
  }
  else line(results, project.coverage_complete === true
   ? "No PO dated within the last 60 days."
   : "Source reconciliation incomplete. No verified PO yet.");
 }
}

function newestFirst(records, dateOf) {
 return records.map(record => {
  const date = dateOf(record);
  return { record, date: typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "" };
 }).sort((left, right) => right.date.localeCompare(left.date)).map(entry => entry.record);
}

function amount(value, format = formatMoney) {
 if (value == null || value === "" || !Number.isFinite(Number(value))) return "—";
 return format.format(Number(value));
}

function financeFields(fields) {
 const list = document.createElement("dl");
 list.className = "finance-fields";
 for (const [label, value] of fields) {
  const cell = document.createElement("div");
  const term = document.createElement("dt");
  const definition = document.createElement("dd");
  term.textContent = label;
  definition.textContent = value == null || value === "" ? "—" : safe(value);
  cell.append(term, definition);
  list.append(cell);
 }
 return list;
}

function financeRecord(title, fields) {
 const record = document.createElement("article");
 record.className = "finance-record";
 const heading = document.createElement("h3");
 heading.textContent = title;
 record.append(heading, financeFields(fields));
 return record;
}


function renderDocumentRegister(results, items) {
 const search = document.createElement("input");
 search.type = "search";
 search.placeholder = "Search filename, folder or file type";
 search.setAttribute("aria-label", search.placeholder);
 search.className = "document-search";
 const note = document.createElement("p");
 note.textContent = "Search up to 100 indexed files. Verified document dates appear newest first. Files awaiting date verification appear last.";
 const entries = document.createElement("div");
 results.append(search, note, entries);
 const files = newestFirst(items, item => item.document_date);
 const render = () => {
  entries.replaceChildren();
  const query = search.value.trim().toLowerCase();
  const matched = files.filter(item => [item.original_name, item.archive_section].some(value => safe(value).toLowerCase().includes(query)));
  if (!matched.length) line(entries, query ? "No matching files in the loaded index." : "No files in the loaded index.");
  for (const item of matched) {
   const filename = safe(item.original_name);
   const title = filename.replace(/--[A-F0-9]{12}(?=\.[^.]+$)/i, "");
   const type = filename.match(/\.([a-z0-9]+)$/i)?.[1].toUpperCase() ?? "File";
   const record = financeRecord(title, [
    ["Type", type], ["Archive section", item.archive_section],
    ["Document date", item.document_date ?? "Awaiting verification"],
   ]);
   record.title = filename;
   addDocumentLink(record.querySelector("h3"), title, [{variant:"ORIGINAL",url:item.original_url}], ["ORIGINAL"]);
   entries.append(record);
  }
 };
 search.addEventListener("input", render);
 render();
}

function renderPayables(results, data) {
 if (!data.snapshot || !Array.isArray(data.payables)) {
  line(results, "Awaiting a reconciled UBS creditor ageing report.");
  return;
 }
 line(results, "UBS balance date: " + safe(data.snapshot.as_of));
 if (data.snapshot.imported_at) line(results, "Last import: " + malaysiaTime.format(new Date(data.snapshot.imported_at)) + " MYT");
 if (!data.payables.length) line(results, "No outstanding balances in this UBS report.");
 const suppliers = data.payables.map(supplier => ({...supplier, bills: newestFirst(supplier.bills, bill => bill.date)}));
 for (const supplier of newestFirst(suppliers, entry => entry.bills[0]?.date)) {
  const money = new Intl.NumberFormat("en-MY", {style:"currency",currency:supplier.currency});
  const details = document.createElement("details");
  const title = document.createElement("summary");
  details.className = "finance-record";
  title.textContent = (supplier.bills[0]?.date ?? "Date unavailable") + " · " + supplier.supplier_name + " · " + amount(supplier.balance, money);
  details.append(title, financeFields([
   ["Overdue", amount(supplier.overdue, money)],
   ["Oldest due", supplier.oldest_overdue],
   ["Due date unavailable", amount(supplier.unknown_due, money)],
  ]));
  for (const bill of supplier.bills) {
   details.append(financeRecord(safe(bill.date) + " · Bill " + safe(bill.number), [
    ["Bill date", bill.date], ["Due date", bill.due], ["Outstanding", amount(bill.balance, money)],
   ]));
  }
  results.append(details);
 }
}

setSession(readSavedSession());

function renderHlbStatements(results, statements) {
 if (!Array.isArray(statements) || statements.length === 0) return;
 const heading = document.createElement("h3");
 heading.textContent = "HLB statement summaries";
 results.append(heading);
 line(results, "Historical statement periods · UBS reconciliation pending");
 for (const statement of statements) {
  results.append(financeRecord(safe(statement.period_start) + " to " + safe(statement.period_end), [
   ["Transactions", statement.transaction_count],
   ["Opening balance", amount(statement.opening_balance)],
   ["Deposits", amount(statement.deposits)],
   ["Withdrawals", amount(statement.withdrawals)],
   ["Closing balance at statement date", amount(statement.closing_balance)],
   ["Source SHA-256", statement.source_sha256],
  ]));
 }
}

// Keep the dashboard online-only for business requests. A failed installation
// must never block normal operation or change session handling.
if (window.isSecureContext && "serviceWorker" in navigator) {
 navigator.serviceWorker.register("./service-worker.js", { scope: "./", updateViaCache: "none" })
  .catch(() => console.warn("Dashboard offline notice unavailable."));
}
