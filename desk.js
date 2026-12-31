const $ = (id) => document.getElementById(id),
  esc = (x) =>
    String(x ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;"),
  money = (n) => (n ? "$" + n.toLocaleString("en-US") : "Missing"),
  now = () => new Date().toISOString(),
  key = "tf-desk-v2",
  roles = ["Assistant", "Underwriter", "Senior", "CUO"];
let role = "Underwriter",
  tab = "Review",
  selected = 0,
  filter = "All",
  query = "";
const record = (c, action, data = {}, actor = role) =>
  c.log.unshift({ at: now(), actor, action, ...structuredClone(data) });
function make(docs, i) {
  let c = {
    docs,
    id: "TF-" + (1024 + i),
    log: [],
    received: Date.now() - i * 1890000,
  };
  record(
    c,
    "Intake processed",
    { docs, result: Engine.run(docs), guide: Engine.guide },
    "Intake agents",
  );
  return c;
}
let cases =
  JSON.parse(localStorage.getItem(key) || "null") || Engine.samples.map(make);
const current = () => cases[selected],
  run = () =>
    Engine.run(current().docs, role === "Assistant" ? "Underwriter" : role),
  save = () => Cloud.save();
save();
const status = (c, r) =>
    c.final ? "Done" : c.route ? "Refer" : r.recommendation,
  pill = (s) => '<span class="tag ' + s + '">' + s + "</span>",
  list = (a) =>
    "<ul>" + a.map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul>",
  pre = (x) =>
    "<pre>" +
    esc(typeof x === "string" ? x : JSON.stringify(x, null, 2)) +
    "</pre>",
  button = (text, fn, cls = "") =>
    '<button class="' + cls + '" onclick="' + fn + '">' + text + "</button>";
function queue() {
  let html = "";
  cases.forEach((c, i) => {
    let r = Engine.run(c.docs),
      s = status(c, r);
    if (
      !(r.name + c.id).toLowerCase().includes(query.toLowerCase()) ||
      (filter !== "All" && filter !== s)
    )
      return;
    html += button(
      "<b>" +
        esc(r.name || "Unnamed applicant") +
        "</b><span class=spread><small>" +
        esc(c.id) +
        " · " +
        money(r.tiv) +
        "</small>" +
        pill(s) +
        "</span>",
      "pick(" + i + ")",
      i === selected ? "active" : "",
    );
  });
  $("queue").innerHTML = html || "<p>No matches</p>";
}
let executive = false;
function pick(i) {
  executive = false;
  selected = i;
  tab = "Review";
  render();
}
function render() {
  let c = current(),
    r = run(),
    s = status(c, r),
    hold = r.recommendation === "Hold",
    locked = c.route && roles.indexOf(role) < roles.indexOf(c.route),
    open = cases.filter((x) => !x.final),
    needs = open.filter((x) => Engine.run(x.docs).issues.length).length;
  $("app").innerHTML =
    '<header><div class=row><strong class=logo>Tarnfield</strong><button class="top" onclick="pick(selected)">Submissions</button><button class="top" onclick="executive=true;render()">Executive dashboard</button><button class="top" onclick="quality()">Safety checks</button></div><div class=row><button class="top" id="account" onclick="Cloud.open()">Sign in</button><small>Demo role</small><select aria-label="Demo role" onchange="role=this.value;render()">' +
    roles
      .map(
        (x) =>
          "<option " + (x === role ? "selected" : "") + ">" + x + "</option>",
      )
      .join("") +
    "</select></div></header><main><div class=spread><div><h1>Submission desk</h1><span class=muted>" +
    open.length +
    " open · " +
    needs +
    " need clarification · Same-day response target</span></div><div class=row>" +
    button("Appetite guide", "guide()") +
    button("Paste text", "editDocs(true)") +
    button("Import PDF / Excel", "importFiles()", "primary") +
    '</div></div><div class=grid><aside><div><input placeholder="Find insured or file ID" aria-label="Search" value="' +
    esc(query) +
    '" oninput="query=this.value;queue()"><select style="margin-top:10px;width:100%" aria-label="Filter queue" onchange="filter=this.value;queue()">' +
    ["All", "Quote", "Hold", "Refer", "Decline", "Done"]
      .map(
        (x) =>
          "<option " + (filter === x ? "selected" : "") + ">" + x + "</option>",
      )
      .join("") +
    '</select></div><div id=queue style="padding:0"></div></aside><article><div class=eyebrow>' +
    esc(c.id) +
    " / Received " +
    new Date(c.received).toLocaleString() +
    "</div><div class=spread><h2>" +
    esc(r.name || "Unnamed applicant") +
    "</h2>" +
    pill(s) +
    "</div><div class=muted>" +
    [r.industry, r.state, r.construction].map(esc).join(" · ") +
    " · Property &amp; GL</div><nav>" +
    ["Review", "Documents", "Agent log", "Audit trail"]
      .map((x, i) =>
        button(x, "switchTab(" + i + ")", x === tab ? "active" : ""),
      )
      .join("") +
    "</nav><div id=panel></div></article></div><footer class=spread><small>Synthetic data only · No external policy or email writes</small>" +
    (Cloud.active
      ? button("Cloud history", "Cloud.open()")
      : button("Reset demo", "resetDemo()")) +
    "</footer></main>";
  Cloud.tag();
  if (!Cloud.active && Cloud.state === "Local demo")
    $("account").textContent = "Sign in / Create workspace";
  if (executive) {
    Dashboard.mount(document.querySelector("main"), cases, (i) => {
      filter = "All";
      query = "";
      pick(i);
    });
    return;
  }
  queue();
  let p = $("panel");
  if (tab === "Documents") {
    p.innerHTML =
      (!c.final ? button("Add corrected documents", "editDocs(false)") : "") +
      sourceList(c) +
      Object.entries(c.docs)
        .map(
          ([k, v]) =>
            '<h3 style="margin-top:18px">' + esc(k) + "</h3>" + pre(v),
        )
        .join("");
    return;
  }
  if (tab === "Audit trail") {
    p.innerHTML =
      button("Export audit JSON", "download()") +
      c.log
        .map(
          (e) =>
            "<details><summary><b>" +
            esc(e.action) +
            "</b> · " +
            esc(e.actor) +
            "<br><small>" +
            new Date(e.at).toLocaleString() +
            " " +
            esc(e.why) +
            "</small></summary>" +
            pre(e) +
            "</details>",
        )
        .join("");
    return;
  }
  if (tab === "Agent log") {
    p.innerHTML =
      "<h3>Processing trace · TF-1.0</h3>" +
      list(r.trace) +
      "<hr><h3>Three-agent review</h3><p id=note></p>" +
      button("Run AI team", "askAI()", "primary") +
      (localStorage.getItem("tf-ai")
        ? " " + button("Pause automatic review", "pauseAI()")
        : "") +
      "<div id=answer></div>";
    Agents.status().then((x) => {
      if ($("note")) $("note").textContent = x;
    });
    $("answer").innerHTML = Agents.html(c.ai);
    if (inFlight.has(c)) $("answer").textContent = inFlight.get(c);
    return;
  }
  let next = c.final
    ? "Decision recorded: " + c.final
    : locked
      ? "Referred to " + c.route
      : "Recommendation: " + r.recommendation;
  p.innerHTML =
    '<div class="banner ' +
    s +
    '"><h3>' +
    esc(next) +
    "</h3>" +
    (c.final || locked
      ? esc(c.why)
      : list([...new Set([...r.issues, ...r.reasons])])) +
    "</div><div class=stats>" +
    [
      ["Application TIV", money(r.tiv)],
      ["Schedule total", money(r.scheduleTiv)],
      ["Claims history", r.years + " years"],
    ]
      .map(
        ([k, v]) =>
          "<section><small>" + k + "</small><b>" + v + "</b></section>",
      )
      .join("") +
    "</div>" +
    agentBar(c) +
    "<div class=spread><h3>Source evidence</h3><small>Expand to verify each figure</small></div>" +
    r.evidence
      .map(
        (e) =>
          "<details><summary>" +
          esc(e.field) +
          " · <b>" +
          esc(e.value) +
          "</b> <small>" +
          esc(e.source) +
          citeFile(c, e) +
          "</small></summary>" +
          pre(e.line) +
          "</details>",
      )
      .join("") +
    '<footer class="spread actionstrip"><small>' +
    (c.policy
      ? "Policy intake " + esc(c.policy.id)
      : hold
        ? "Policy creation blocked"
        : c.final
          ? "Closed"
          : locked
            ? "Switch to " + esc(c.route)
            : "Human review required") +
    "</small><div class=row>" +
    (!c.final && !locked
      ? hold
        ? button("Broker follow-up", "follow()") +
          button("Correct file", "editDocs(false)", "primary")
        : (!c.policy ? button("Verify & stage", "stage()") : "") +
          (role !== "Assistant"
            ? button("Record decision", "decide()", "primary")
            : "")
      : button("View audit", "switchTab(3)")) +
    "</div></footer>" +
    (c.final || c.route
      ? "<br>" + button("Preview broker response", "follow()")
      : "") +
    (c.respondedAt
      ? " <small>First reply logged · " +
        new Date(c.respondedAt).toLocaleString() +
        "</small>"
      : "");
}
function switchTab(i) {
  tab = ["Review", "Documents", "Agent log", "Audit trail"][i];
  render();
}
function show(title, body) {
  $("modal").innerHTML =
    "<div class=spread><h2>" +
    title +
    "</h2>" +
    button("Close", "closeBox()") +
    "</div>" +
    body +
    '<p id=error role=alert style="color:#a32f18"></p>';
  $("modal").showModal();
  if ($("person") && Cloud.active) {
    $("person").value = Cloud.name;
    $("person").readOnly = true;
  }
}
function closeBox() {
  $("modal").close();
}
function done() {
  save();
  closeBox();
  tab = "Review";
  render();
}
function guide() {
  show("Appetite guide · TF-1.0", pre(Engine.guide));
}
function editDocs(fresh) {
  const docs = fresh ? Engine.samples[0] : current().docs;
  show(
    fresh ? "New submission" : "Replace source packet",
    "<p>Paste labelled text from the broker packet. " +
      (fresh
        ? "Replace this example."
        : "Prior versions stay in the audit trail.") +
      "</p>" +
      Object.entries(docs)
        .map(
          ([k, v]) =>
            "<label>" +
            esc(k) +
            '<textarea id="d' +
            k +
            '">' +
            esc(v) +
            "</textarea></label>",
        )
        .join("") +
      button("Run intake agents", "ingest(" + fresh + ")", "primary"),
  );
}
function ingest(fresh) {
  let docs = Object.fromEntries(
    Object.keys(Engine.samples[0]).map((k) => [k, $("d" + k).value.trim()]),
  );
  if (fresh) {
    cases.unshift(make(docs, cases.length));
    cases[0].received = Date.now();
    selected = 0;
    query = "";
    filter = "All";
  } else {
    let c = current();
    if (c.final) return;
    Object.assign(c, { docs, policy: null, ai: null, sources: [] });
    record(c, "Reprocessed new evidence", {
      docs,
      result: run(),
      guide: Engine.guide,
    });
  }
  done();
  autoReview();
}
function follow() {
  let c = current(),
    r = run();
  show(
    "Broker response · preview",
    pre(
      "Hello,\n\nRegarding " +
        r.name +
        " (" +
        c.id +
        "), " +
        (c.final === "Quote"
          ? "we can proceed to quote preparation. This is not a binder."
          : c.final === "Decline"
            ? "we cannot offer terms for this submission."
            : c.route
              ? "we have escalated this file for an authority review."
              : "please clarify the following before review:\n" +
                r.issues
                  .map(
                    (x) =>
                      "- " +
                      x
                        .replace(
                          "Confirm the correct TIV with the broker",
                          "Please confirm the correct TIV",
                        )
                        .replace(
                          "Request corrected documents.",
                          "Please send corrected documents.",
                        )
                        .replace(
                          "Request loss runs",
                          "Please provide loss runs",
                        ),
                  )
                  .join("\n")) +
        "\n\nTarnfield Underwriting",
    ) +
      (c.ai?.broker && !c.final && !c.route
        ? "<p><b>AI suggestion</b> " + esc(c.ai.broker) + "</p>"
        : "") +
      "<p>Simulation only. No email is sent. Log a reply only after human review.</p>" +
      (!c.respondedAt
        ? button("Log simulated first reply", "reply()", "primary")
        : "<small>Response already logged</small>") +
      " " +
      (!c.final && !c.route
        ? button("Log request preparation", "logRequest()")
        : ""),
  );
}
function logRequest() {
  record(current(), "Broker request prepared", {
    text: $("modal").querySelector("pre").textContent,
  });
  done();
}
const identity =
    '<label>Reviewer name<input id=person placeholder="Enter your name"></label>',
  fail = (t) => ($("error").textContent = t);
function stage() {
  let c = current(),
    r = run();
  if (c.final || c.policy || r.issues.length) return;
  show(
    "Verify insured value",
    pre(c.docs.application) +
      pre(c.docs.schedule) +
      "<p>Schedule sum: <b>" +
      money(r.scheduleTiv) +
      "</b></p>" +
      identity +
      "<label>Re-enter application TIV in dollars<input id=amount inputmode=numeric></label>" +
      button("Create sandbox record", "createRecord()", "primary"),
  );
}
function createRecord() {
  let c = current(),
    r = run(),
    actor = $("person").value.trim(),
    v = $("amount").value.replace(/[$, ]/g, "");
  if (
    !actor ||
    !/^\d+$/.test(v) ||
    Number(v) !== r.tiv ||
    r.tiv !== r.scheduleTiv ||
    r.issues.length ||
    c.final ||
    c.policy
  )
    return fail("Check your name and the insured value against both sources.");
  c.policy = {
    id: "PAS-" + c.id,
    name: r.name,
    tiv: r.tiv,
    state: r.state,
    industry: r.industry,
    construction: r.construction,
    claims: c.docs.claims,
    sites: c.docs.schedule,
  };
  record(
    c,
    "Policy intake created & read back",
    { policy: structuredClone(c.policy), result: r },
    actor + " / " + role,
  );
  done();
}
function decide() {
  let c = current(),
    r = run();
  if (role === "Assistant" || c.final || r.issues.length) return;
  show(
    "Human decision",
    "<p>Agent recommendation: <b>" +
      r.recommendation +
      "</b>. " +
      (c.policy
        ? "Value verified."
        : "Quote requires Verify &amp; stage first.") +
      "</p>" +
      identity +
      '<label>Action <select id=action><option value="">Choose an action</option><option ' +
      (r.recommendation !== "Quote" || !c.policy ? "disabled" : "") +
      '>Quote</option><option>Decline</option><option>Refer</option></select></label><label>Decision rationale<textarea id=why placeholder="What evidence supports your decision?"></textarea></label><label>If overriding, explain why<input id=override></label>' +
      button("Confirm decision", "commit()", "primary"),
  );
}
function commit() {
  let c = current(),
    r = run(),
    actor = $("person").value.trim(),
    action = $("action").value,
    why = $("why").value.trim(),
    override = $("override").value.trim();
  if (!actor || !action || why.length < 10)
    return fail("Enter a name, action and a specific reason (10+ characters).");
  if (action !== r.recommendation && override.length < 10)
    return fail("Explain the override separately (10+ characters).");
  if (
    c.final ||
    role === "Assistant" ||
    r.issues.length ||
    (c.route && roles.indexOf(role) < roles.indexOf(c.route)) ||
    (action === "Quote" &&
      (!c.policy || c.policy.tiv !== r.tiv || r.recommendation !== "Quote"))
  )
    return fail("Not authorized. Recheck the file.");
  c.why = why;
  if (action === "Refer") {
    c.route =
      role === "CUO"
        ? "Committee"
        : r.target === "CUO" || role === "Senior"
          ? "CUO"
          : "Senior";
    if (c.route === "Committee") c.final = "Refer";
  } else {
    c.route = null;
    c.final = action;
  }
  record(
    c,
    action,
    {
      why,
      override,
      route: c.route,
      docs: c.docs,
      guide: Engine.guide,
      result: r,
      policy: c.policy,
      secondRead: c.ai,
    },
    actor + " / " + role,
  );
  done();
}
function download() {
  let a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(current(), null, 2)], {
      type: "application/json",
    }),
  );
  a.download = current().id + "-audit.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function resetDemo() {
  if (Cloud.active) return;
  if (confirm("Remove local edits and restore the six examples?")) {
    localStorage.removeItem(key);
    location.reload();
  }
}
function quality() {
  let rows = Evaluation.checks(),
    passed = rows.filter((x) => x.ok).length;
  show(
    "Safety checks · " + passed + " / " + rows.length,
    "<p>Live rule checks on synthetic packets. These test the controls around AI, not model accuracy. Expand any result to inspect the reason.</p>" +
      rows
        .map(
          (x) =>
            "<details><summary><b>" +
            (x.ok ? "Pass" : "Fail") +
            "</b> · " +
            esc(x.label) +
            " · " +
            esc(x.actual) +
            "</summary>Expected " +
            x.want +
            pre(x.reason) +
            "</details>",
        )
        .join("") +
      "<p>Release gate: zero unsafe clearances. Underwriting and compliance review policy changes together.</p>",
  );
}
const inFlight = new Map();
function reply() {
  const c = current();
  if (c.respondedAt) return;
  c.respondedAt = now();
  record(
    c,
    "First broker response simulated",
    { text: $("modal").querySelector("pre").textContent },
    (Cloud.name || "Demo") + " / " + role,
  );
  done();
}
function sourceList(c) {
  return (c.sources || [])
    .map(
      (x) =>
        "<details><summary>" +
        esc(x.file) +
        " · " +
        esc(
          x.page
            ? "page " + x.page
            : x.row
              ? x.sheet + " row " + x.row
              : x.field,
        ) +
        "</summary>" +
        pre(x.raw) +
        "</details>",
    )
    .join("");
}
function citeFile(c, e) {
  let x = c.sources?.find((a) => a.line === e.line);
  return x
    ? " · " +
        esc(x.file) +
        (x.page ? " p." + esc(x.page) : x.row ? " row " + esc(x.row) : "")
    : "";
}
function importFiles() {
  Intake.open(({ docs, sources }) => {
    let c = make(docs, cases.length);
    c.received = Date.now();
    c.sources = sources;
    c.log[0].sources = sources;
    cases.unshift(c);
    query = "";
    filter = "All";
    pick(0);
    save();
    autoReview();
  });
}
function agentBar(c) {
  return (
    "<div class=agentbar><div><b>" +
    (inFlight.has(c)
      ? "AI review in progress"
      : c.ai?.ok
        ? "Three agents reviewed this file"
        : c.ai
          ? "Check manual fallback"
          : "AI review available") +
    "</b><small id=progress>" +
    esc(
      inFlight.get(c) ||
        c.ai?.summary ||
        "Read evidence, verify a concern and draft a broker question locally.",
    ) +
    "</small></div>" +
    button(
      c.ai || inFlight.has(c) ? "Inspect run" : "Run AI team",
      c.ai || inFlight.has(c) ? "switchTab(2)" : "askAI()",
    ) +
    "</div>"
  );
}
function askAI() {
  if (localStorage.getItem("tf-ai")) {
    switchTab(2);
    second();
    return;
  }
  show(
    "Run the AI team",
    "<p id=aiInfo>Checking local model…</p><p>After enabling, new imports and corrections run automatically on this device. No policy decision or email is automated.</p>" +
      button("Enable and run", "enableAI()", "primary"),
  );
  Agents.status().then((t) => {
    if ($("aiInfo")) $("aiInfo").textContent = t;
  });
}
function pauseAI() {
  localStorage.removeItem("tf-ai");
  render();
}
function enableAI() {
  localStorage.setItem("tf-ai", "yes");
  closeBox();
  switchTab(2);
  second();
}
function autoReview() {
  if (localStorage.getItem("tf-ai")) second();
}
async function second(b) {
  const c = current(),
    docs = c.docs,
    r = run();
  if (inFlight.has(c)) return;
  localStorage.setItem("tf-ai", "yes");
  if (b) b.disabled = true;
  const report = (t) => {
    inFlight.set(c, t);
    if (c === current() && !executive) {
      const x = $("answer") || $("progress");
      if (x) x.textContent = t;
    }
  };
  report("Starting local agents…");
  try {
    const ai = await Agents.run(docs, r, report);
    if (c.docs !== docs || !cases.includes(c)) return;
    c.ai = ai;
    record(c, "Coordinated AI review", { ai, docs }, ai.model);
    save();
  } catch (e) {
    report("Review unavailable: " + e.message);
    return;
  } finally {
    inFlight.delete(c);
    if (b) b.disabled = false;
  }
  if (c === current() && !executive) render();
}
render();
Cloud.start();
