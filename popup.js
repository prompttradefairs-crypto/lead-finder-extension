const $ = id => document.getElementById(id);
let leads = [];

async function loadLeads() {
  const saved = await chrome.storage.local.get({ leads: [] });
  leads = saved.leads;
  render();
}
function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, ch =>
    ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
}
function render() {
  $("count").textContent = `${leads.length} saved`;
  $("leads").innerHTML = leads.length ? leads.slice(-10).reverse().map(lead =>
    `<div class="lead"><strong>${escapeHtml(lead.company || lead.pageTitle || "Business lead")}</strong><small>${escapeHtml(lead.city || "City not found")} · ${escapeHtml(lead.source || "Web")} · ${escapeHtml(lead.phone || lead.email || "No contact found")}</small></div>`
  ).join("") : '<p class="empty">No leads captured yet.</p>';
}
$("search").addEventListener("click", async () => {
  const keyword = $("keyword").value.trim();
  const location = $("location").value.trim();
  if (!keyword) { $("status").textContent = "Enter a keyword first."; return; }
  const domains = {Instagram:"site:instagram.com", Facebook:"site:facebook.com", LinkedIn:"site:linkedin.com/company"};
  const sources = [...document.querySelectorAll(".checks input:checked")].map(x => x.value);
  if (!sources.length) { $("status").textContent = "Select at least one source."; return; }
  const baseQuery = [keyword, location].filter(Boolean).join(" ");
  for (const source of sources) {
    const query = source === "Google" ? baseQuery : `${baseQuery} ${domains[source]}`;
    await chrome.tabs.create({url:"https://www.google.com/search?q="+encodeURIComponent(query), active:false});
  }
  $("status").textContent = `Opened ${sources.length} search tab(s). Review a result and capture the page.`;
});
$("capture").addEventListener("click", async () => {
  $("capture").disabled = true;
  $("status").textContent = "Reading visible page…";
  try {
    const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
    if (!tab?.id || !tab.url?.startsWith("http")) throw new Error("Open a normal public website first.");
    const [{result}] = await chrome.scripting.executeScript({target:{tabId:tab.id},func:extractVisibleDetails});
    if (!result || !(result.company || result.email || result.phone || result.website))
      throw new Error("No business details detected. Try a public company listing page.");
    const lead = {...result,id:crypto.randomUUID(),capturedAt:new Date().toISOString(),source:new URL(tab.url).hostname};
    const duplicate = leads.some(x => (lead.website && x.website === lead.website) ||
      (lead.email && x.email === lead.email) || (lead.phone && x.phone === lead.phone));
    if (duplicate) { $("status").textContent = "Possible duplicate skipped."; return; }
    leads.push(lead);
    await chrome.storage.local.set({leads});
    $("status").textContent = "Lead saved locally.";
    render();
  } catch (error) { $("status").textContent = error.message || "Capture failed."; }
  finally { $("capture").disabled = false; }
});
function extractVisibleDetails() {
  const text = (document.body?.innerText || "").slice(0,200000);
  const emails = [...new Set(text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [])];
  const phones = [...new Set(text.match(/(?:\+?\d[\d\s().-]{7,}\d)/g) || [])]
    .map(v => v.replace(/\s+/g," ").trim())
    .filter(v => {const n=v.replace(/\D/g,"").length; return n>=8 && n<=15;});
  const headings = [...document.querySelectorAll("h1,h2")].map(e=>e.innerText.trim()).filter(Boolean);
  const title = (document.title || "").replace(/\s*[-|].*$/,"").trim();
  const links = [...document.querySelectorAll('a[href^="http"]')].map(a=>a.href);
  const excluded = /google|facebook|instagram|linkedin|youtube|twitter|x\.com|whatsapp/i;
  const website = links.find(h => {try{return !excluded.test(new URL(h).hostname)}catch{return false}});
  return {
    company:(headings[0] || title).slice(0,160),
    contactPerson:"",
    phone:phones[0] || "",
    email:emails[0] || "",
    city:"",
    website:website || "",
    pageTitle:document.title || "",
    pageUrl:location.href
  };
}
$("export").addEventListener("click", () => {
  if (!leads.length) { $("status").textContent = "No leads to export."; return; }
  const keys=["company","contactPerson","phone","email","city","website","source","pageUrl","capturedAt"];
  const headers=["Company Name","Contact Person","Phone Number","Email","City","Website","Source","Source URL","Captured At"];
  const rows=[headers,...leads.map(l=>keys.map(k=>l[k] || ""))];
  const csv=rows.map(row=>row.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8"}));
  chrome.downloads.download({url,filename:"lead-finder-leads.csv",saveAs:true});
  $("status").textContent = "CSV download started. Open it with Excel.";
});
$("clear").addEventListener("click", async () => {
  if (!confirm("Delete all saved leads?")) return;
  leads=[]; await chrome.storage.local.set({leads}); render(); $("status").textContent="Saved leads cleared.";
});
loadLeads();