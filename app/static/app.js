// API hosted separately on Render. Update this value if your backend URL changes.
const API_BASE_URL = "https://querypilot-uuoi.onrender.com";
const apiUrl = (path) => `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;

const $ = (id) => document.getElementById(id);
const money = (n) => new Intl.NumberFormat("en-IN", {style:"currency",currency:"INR",maximumFractionDigits:0}).format(Number(n||0));
const fmt = (n) => new Intl.NumberFormat("en-IN").format(Number(n||0));
let lastSql = "";
let lastResult = null;
let history = JSON.parse(localStorage.getItem("qp-history") || "[]");

const samples = {
  "top-orders": `SELECT o.id AS order_id, c.name AS customer, p.name AS product,\n       o.quantity, o.amount, o.order_date\nFROM orders o\nJOIN customers c ON c.id = o.customer_id\nJOIN products p ON p.id = o.product_id\nWHERE o.status != 'Cancelled'\nORDER BY o.amount DESC\nLIMIT 10;`,
  "monthly": `SELECT strftime('%Y-%m', order_date) AS month,\n       ROUND(SUM(amount), 2) AS revenue\nFROM orders\nWHERE status != 'Cancelled'\nGROUP BY month\nORDER BY month;`,
  "top-customers": `SELECT c.name AS customer, c.city,\n       ROUND(SUM(o.amount), 2) AS total_spending\nFROM orders o\nJOIN customers c ON c.id = o.customer_id\nWHERE o.status != 'Cancelled'\nGROUP BY c.id, c.name, c.city\nORDER BY total_spending DESC\nLIMIT 5;`,
  "categories": `SELECT p.category,\n       ROUND(SUM(o.amount), 2) AS revenue\nFROM orders o\nJOIN products p ON p.id = o.product_id\nWHERE o.status != 'Cancelled'\nGROUP BY p.category\nORDER BY revenue DESC;`,
  "recent": `SELECT o.id, c.name AS customer, o.order_date,\n       o.amount, o.status\nFROM orders o\nJOIN customers c ON c.id = o.customer_id\nORDER BY o.order_date DESC\nLIMIT 15;`
};

function toast(message) {
  $("toast").textContent = message;
  $("toast").classList.add("show");
  setTimeout(() => $("toast").classList.remove("show"), 2600);
}
function showView(name) {
  document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
  document.querySelectorAll(".nav-item").forEach(v => v.classList.toggle("active", v.dataset.view === name));
  $("view-" + name).classList.add("active");
  $("page-title").textContent = name === "overview" ? "Overview" : name === "query" ? "SQL Workspace" : "Data Explorer";
  $("crumb").textContent = name.toUpperCase();
  if (name === "query") renderHistory();
  if (name === "schema") loadSchema();
}
document.querySelectorAll(".nav-item").forEach(b => b.addEventListener("click", () => showView(b.dataset.view)));
document.querySelectorAll("[data-go]").forEach(b => b.addEventListener("click", () => showView(b.dataset.go)));
$("open-query").addEventListener("click", () => showView("query"));

function setEditor(sql) {
  $("sql-editor").value = sql;
  updateEditorInfo();
}
function updateEditorInfo() {
  const lines = $("sql-editor").value.split("\n").length;
  $("line-numbers").textContent = Array.from({length:lines},(_,i)=>i+1).join("\n");
  $("char-count").textContent = $("sql-editor").value.length + " characters";
}
$("sql-editor").addEventListener("input", updateEditorInfo);
$("sql-editor").addEventListener("scroll", () => $("line-numbers").scrollTop = $("sql-editor").scrollTop);
$("sample-select").addEventListener("change", e => { if(samples[e.target.value]) setEditor(samples[e.target.value]); });
document.querySelectorAll("[data-sample]").forEach(b => b.addEventListener("click", () => {
  setEditor(samples[b.dataset.sample]); $("sample-select").value = b.dataset.sample;
}));
$("clear-query").addEventListener("click", () => { setEditor(""); $("sql-editor").focus(); });

async function api(url, options={}) {
  const response = await fetch(apiUrl(url), {headers:{"Content-Type":"application/json",...(options.headers||{})},...options});
  const data = await response.json().catch(()=>({detail:"Unexpected server response"}));
  if (!response.ok) throw new Error(data.detail || "Request failed");
  return data;
}
function drawLineChart(data) {
  if (!data.length) return "<div class='empty-state'>No chart data available.</div>";
  const width=650, height=210, left=44, right=12, top=15, bottom=33;
  const max=Math.max(...data.map(x=>Number(x.revenue)),1);
  const points=data.map((d,i)=>({x:left+i*(width-left-right)/Math.max(data.length-1,1),y:top+(height-top-bottom)*(1-Number(d.revenue)/max),label:d.month.slice(5)}));
  const poly=points.map(p=>`${p.x},${p.y}`).join(" ");
  const area=`${left},${height-bottom} ${poly} ${points[points.length-1].x},${height-bottom}`;
  let grid="";
  for(let i=0;i<4;i++){const y=top+i*(height-top-bottom)/3;grid+=`<line x1="${left}" y1="${y}" x2="${width-right}" y2="${y}" stroke="#edf0f5" stroke-dasharray="3 4"/>`;}
  const labels=points.filter((p,i)=>i%Math.ceil(data.length/6)===0 || i===points.length-1).map(p=>`<text x="${p.x}" y="${height-9}" text-anchor="middle" fill="#9aa2b1" font-size="10">${p.label}</text>`).join("");
  const dots=points.map(p=>`<circle cx="${p.x}" cy="${p.y}" r="3.5" fill="#7165e9" stroke="white" stroke-width="2"><title>${p.label}: ${money(max*(1-(p.y-top)/(height-top-bottom)))}</title></circle>`).join("");
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Monthly revenue chart">${grid}<polygon points="${area}" fill="#7165e9" opacity=".09"/><polyline points="${poly}" fill="none" stroke="#7165e9" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>${dots}${labels}</svg>`;
}
async function loadDashboard() {
  try {
    const d=await api("/api/summary");
    $("metric-revenue").textContent=money(d.revenue);
    $("metric-orders").textContent=fmt(d.orders);
    $("metric-customers").textContent=fmt(d.customers);
    $("metric-average").textContent=money(d.average_order);
    $("revenue-chart").innerHTML=drawLineChart(d.monthly);
    const max=Math.max(...d.categories.map(x=>x.revenue),1);
    $("category-chart").innerHTML=d.categories.map((c,i)=>`<div><div class="cat-top"><span>${escapeHtml(c.category)}</span><span>${money(c.revenue)}</span></div><div class="bar-track"><div class="bar-fill" style="width:${Math.max(3,c.revenue/max*100)}%;opacity:${1-i*.12}"></div></div></div>`).join("");
  } catch(e) { toast(e.message); }
}
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function renderTable(columns, rows) {
  if (!rows.length) return "<div class='empty-state'><b>No rows returned</b><span>Try another query.</span></div>";
  return `<div class="result-meta">${fmt(rows.length)} row(s) returned</div><table class="data-table"><thead><tr>${columns.map(c=>`<th>${escapeHtml(c)}</th>`).join("")}</tr></thead><tbody>${rows.map(r=>`<tr>${columns.map(c=>`<td>${escapeHtml(r[c]===null?"NULL":r[c])}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}
$("run-query").addEventListener("click", runQuery);
async function runQuery() {
  const sql=$("sql-editor").value.trim();
  if(!sql){toast("Enter a SQL query first.");return;}
  const btn=$("run-query"); btn.disabled=true; btn.textContent="Running…";
  $("results-area").innerHTML="<div class='loading'>Executing query…</div>";
  try {
    const result=await api("/api/query",{method:"POST",body:JSON.stringify({sql})});
    lastSql=sql;lastResult=result;
    $("results-area").innerHTML=renderTable(result.columns,result.rows);
    $("result-subtitle").textContent=`${fmt(result.row_count)} rows · ${result.truncated?"Result limited to 500 rows":"Query completed successfully"}`;
    $("export-csv").disabled=result.rows.length===0;
    history.unshift({sql,rows:result.row_count,at:new Date().toLocaleString()});
    history=history.slice(0,8);localStorage.setItem("qp-history",JSON.stringify(history));renderHistory();
    toast("Query executed successfully.");
  } catch(e) {
    $("results-area").innerHTML=`<div class="empty-state"><b>Query could not be executed</b><span>${escapeHtml(e.message)}</span></div>`;
    $("result-subtitle").textContent="Execution failed";$("export-csv").disabled=true;toast(e.message);
  } finally {btn.disabled=false;btn.textContent="▶ Run query";}
}
$("export-csv").addEventListener("click", async () => {
  if(!lastSql)return;
  const btn=$("export-csv");btn.disabled=true;
  try{
    const response=await fetch(apiUrl("/api/export"),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({sql:lastSql})});
    if(!response.ok){const e=await response.json();throw new Error(e.detail||"Export failed");}
    const blob=await response.blob(),url=URL.createObjectURL(blob),a=document.createElement("a");
    a.href=url;a.download="querypilot-results.csv";a.click();URL.revokeObjectURL(url);toast("CSV exported.");
  }catch(e){toast(e.message)}finally{btn.disabled=false;}
});
function renderHistory() {
  $("history-list").innerHTML=history.length?history.map((h,i)=>`<div class="history-item"><code title="${escapeHtml(h.sql)}">${escapeHtml(h.sql.replace(/\s+/g," "))}</code><span>${h.rows} rows · ${escapeHtml(h.at)}</span><button class="text-btn" data-history="${i}">Load</button></div>`).join(""):"<div class='muted'>No queries executed yet.</div>";
  document.querySelectorAll("[data-history]").forEach(b=>b.addEventListener("click",()=>{setEditor(history[Number(b.dataset.history)].sql);showView("query");}));
}
$("clear-history").addEventListener("click",()=>{history=[];localStorage.removeItem("qp-history");renderHistory();toast("History cleared.");});

async function loadSchema() {
  try{
    const d=await api("/api/schema");
    $("schema-grid").innerHTML=d.tables.map(t=>`<button class="schema-card" data-table="${t.name}"><div class="schema-title"><b>▤ ${t.name}</b><span>${t.rows} rows</span></div><p>${t.columns.length} columns</p><div class="column-chips">${t.columns.slice(0,5).map(c=>`<span>${escapeHtml(c.name)}</span>`).join("")}${t.columns.length>5?`<span>+${t.columns.length-5}</span>`:""}</div></button>`).join("");
    document.querySelectorAll("[data-table]").forEach(b=>b.addEventListener("click",()=>loadPreview(b.dataset.table,b)));
  }catch(e){$("schema-grid").innerHTML=`<div class="loading">${escapeHtml(e.message)}</div>`;}
}
async function loadPreview(table,button) {
  document.querySelectorAll(".schema-card").forEach(b=>b.classList.remove("selected"));button.classList.add("selected");
  $("preview-title").textContent=`${table} preview`;$("preview-subtitle").textContent="First 20 records";
  $("preview-area").innerHTML="<div class='loading'>Loading records…</div>";
  try{const d=await api(`/api/tables/${table}`);$("preview-area").innerHTML=renderTable(d.columns,d.rows);}
  catch(e){$("preview-area").innerHTML=`<div class="loading">${escapeHtml(e.message)}</div>`;}
}
updateEditorInfo();
loadDashboard();
