/* Browser-only, bounded intake. No OCR, formula evaluation, file storage or model calls. */
(() => {
  "use strict";
  const fields = ["application", "schedule", "claims", "note"];
  const aliases = {
    Insured: [
      "insured",
      "named insured",
      "insured name",
      "applicant",
      "applicant name",
      "legal name",
      "name of insured",
    ],
    Industry: [
      "industry",
      "business activity",
      "industry class",
      "business type",
      "occupancy",
    ],
    State: ["state", "risk state", "property state", "state code"],
    Construction: [
      "construction",
      "construction type",
      "building construction",
      "building type",
    ],
    TIV: [
      "tiv",
      "total insured value",
      "total insurable value",
      "total building value",
      "insured value",
    ],
    Years: [
      "years",
      "years covered",
      "years of claims",
      "years of history",
      "claims history years",
    ],
    Issued: [
      "issued",
      "issued on",
      "issue date",
      "date issued",
      "valuation date",
      "report date",
    ],
    Losses: ["losses", "loss summary", "claims summary", "loss history"],
    Note: ["broker note", "cover note", "broker comments", "note"],
  };
  const norm = (s) =>
    String(s ?? "")
      .trim()
      .toLowerCase()
      .replace(/[._-]+/g, " ")
      .replace(/\s+/g, " ");
  const fail = (m) => {
    throw Error(m);
  };
  const size = (x) => new TextEncoder().encode(JSON.stringify(x)).length;
  function parseLine(raw) {
    const m = raw.match(/^\s*([^:=]{1,45}?)\s*[:=]\s*(.*)$/);
    if (!m) return;
    const key = norm(m[1]);
    let v = m[2].trim();
    if (/^location \d+$/.test(key)) return ["schedule", raw.trim()];
    const k = Object.keys(aliases).find((k) => aliases[k].includes(key));
    if (!k) return;
    if (k === "Issued")
      v = v.replace(
        /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
        (_, a, b, y) => y + "-" + a.padStart(2, "0") + "-" + b.padStart(2, "0"),
      );
    if (k === "Years") v = v.replace(/\s*years?$/i, "");
    if (k === "Note") return ["note", v];
    return [
      ["Years", "Issued", "Losses"].includes(k) ? "claims" : "application",
      k + ": " + v,
    ];
  }
  function rowsToSchedule(rows, sheet, file) {
    const addr = [
      "address",
      "street address",
      "location address",
      "property address",
      "street",
      "site address",
      "risk address",
      "location",
    ];
    const amounts = [
      "tiv",
      "value",
      "insured value",
      "total insured value",
      "total insurable value",
      "building value",
      "total value",
      "amount",
      "limit",
    ];
    const col = (r, n) =>
      r.findIndex((v) => n.includes(norm(v).replace(/\s*\(usd\)$/, "")));
    const start = rows.findIndex(
      (r) => col(r.cells, addr) >= 0 && col(r.cells, amounts) >= 0,
    );
    if (start < 0)
      fail(sheet + ": expected Address and Insured value columns.");
    const h = rows[start].cells,
      a = col(h, addr),
      v = col(h, amounts),
      s = col(h, ["state", "st", "state code"]),
      c = col(h, ["city", "town"]),
      id = col(h, [
        "site id",
        "location id",
        "location number",
        "loc #",
        "site",
        "location #",
      ]);
    if (h.filter((x) => col([x], amounts) >= 0).length !== 1)
      fail("Ambiguous value columns. Keep one insured value per location.");
    const src = [];
    let total = 0,
      declared = null;
    for (const { cells, row } of rows.slice(start + 1)) {
      const value = cells[v] || "",
        street = cells[a] || "",
        raw = cells.join(" | ");
      if (!cells.some(Boolean)) continue;
      if (!/^\$?\s*(?:[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.00)?$/.test(value))
        fail(
          `${sheet}, row ${row}: use positive whole-dollar values, not formulas.`,
        );
      const usd = Number(value.replace(/[,$\s]/g, ""));
      if (!Number.isSafeInteger(usd)) fail("Invalid schedule amount.");
      if (/^(grand )?total$/i.test(cells.find(Boolean))) {
        if (declared !== null) fail("Multiple totals in schedule.");
        declared = usd;
        continue;
      }
      if (
        !street ||
        street.includes("|") ||
        (s >= 0 && !cells[s]) ||
        (id >= 0 && !/^\d+$/.test(cells[id] || ""))
      )
        fail(`${sheet}, row ${row}: incomplete location details.`);
      const address = [street, cells[c], cells[s]].filter(Boolean).join(", ");
      total += usd;
      src.push({
        file,
        sheet,
        row,
        field: "schedule",
        raw,
        line: `Location ${id >= 0 ? cells[id] : src.length + 1}: ${address} | $${usd.toLocaleString("en-US")}`,
      });
    }
    if (!src.length || (declared !== null && declared !== total))
      fail("Empty schedule or total does not match its location rows.");
    return src;
  }
  // Inspect the central directory first; only decompress workbook XML, with a hard output cap.
  async function excel(bytes, file) {
    const data = new DataView(bytes.buffer),
      u = (i) => data.getUint16(i, true),
      l = (i) => data.getUint32(i, true),
      text = new TextDecoder("utf-8", { fatal: true });
    let tail = bytes.length - 22;
    while (tail >= 0 && l(tail) !== 0x06054b50) tail--;
    if (tail < 0 || u(tail + 10) > 300)
      fail("Invalid or oversized XLSX archive.");
    const files = new Map();
    let off = l(tail + 16),
      budget = 8 * 1024 * 1024;
    for (let j = 0; j < u(tail + 10); j++) {
      if (l(off) !== 0x02014b50 || u(off + 8) & 1)
        fail("Encrypted or invalid spreadsheet.");
      const name = text.decode(bytes.slice(off + 46, off + 46 + u(off + 28)));
      if (files.has(name) || /vbaProject|externalLinks|embeddings/i.test(name))
        fail("Use a plain workbook without macros, links or embedded objects.");
      files.set(name, off);
      off += 46 + u(off + 28) + u(off + 30) + u(off + 32);
    }
    const all = (node, tag) =>
      Array.from(node.getElementsByTagNameNS("*", tag));
    async function xml(name) {
      let i = files.get(name);
      if (i == null) fail("Missing workbook data.");
      let p = l(i + 42);
      if (l(p) !== 0x04034b50 || l(i + 24) > budget)
        fail("Invalid or oversized XML.");
      p += 30 + u(p + 26) + u(p + 28);
      let raw = bytes.slice(p, p + l(i + 20));
      if (u(i + 10) === 8) {
        const reader = new Blob([raw])
            .stream()
            .pipeThrough(new DecompressionStream("deflate-raw"))
            .getReader(),
          out = new Uint8Array(l(i + 24));
        let n = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (n + value.length > out.length) {
            await reader.cancel();
            fail("Invalid inflated size.");
          }
          out.set(value, n);
          n += value.length;
        }
        if (n !== out.length) fail("Truncated workbook.");
        raw = out;
      } else if (u(i + 10) !== 0 || raw.length !== l(i + 24))
        fail("Unsupported ZIP format.");
      budget -= raw.length;
      let crc = -1;
      for (let b of raw) {
        crc ^= b;
        for (let j = 0; j < 8; j++)
          crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
      if (~crc >>> 0 !== l(i + 16)) fail("Damaged workbook.");
      const str = text.decode(raw);
      if (/<!DOCTYPE|<!ENTITY/i.test(str)) fail("Unexpected XML directives.");
      const doc = new DOMParser().parseFromString(str, "application/xml");
      if (all(doc, "parsererror").length) fail("Malformed workbook XML.");
      return doc;
    }
    const sheets = all(await xml("xl/workbook.xml"), "sheet");
    if (
      sheets.length !== 1 ||
      !["visible", null].includes(sheets[0].getAttribute("state"))
    )
      fail("Export one visible schedule sheet per workbook.");
    const paths = [...files.keys()].filter((k) =>
      /^xl\/worksheets\/sheet\d+\.xml$/.test(k),
    );
    if (paths.length !== 1) fail("Expected a single worksheet.");
    const joined = (c) =>
      all(c, "t")
        .map((t) => t.textContent)
        .join("");
    const strings = files.has("xl/sharedStrings.xml")
      ? all(await xml("xl/sharedStrings.xml"), "si").map(joined)
      : [];
    const doc = await xml(paths[0]);
    if (all(doc, "f").length)
      fail(
        "Formulas are not evaluated. Paste values into a clean schedule first.",
      );
    let rows = all(doc, "row");
    if (rows.length > 150) fail("Maximum 150 schedule rows.");
    return rowsToSchedule(
      rows.map((r, i) => {
        const cells = [];
        if (r.getAttribute("hidden") === "1")
          fail("Unhide all rows for review.");
        for (const c of all(r, "c")) {
          let col = 0;
          for (const char of c.getAttribute("r")?.match(/^[A-Z]+/)?.[0] || "")
            col = col * 26 + char.charCodeAt(0) - 64;
          if (col < 1 || col > 64 || cells[col - 1] !== undefined)
            fail("Invalid or overly wide sheet.");
          let t = c.getAttribute("t"),
            v = all(c, "v")[0]?.textContent || "";
          if (t === "e") fail("Spreadsheet contains an error cell.");
          const val =
            t === "inlineStr" ? joined(c) : t === "s" ? strings[Number(v)] : v;
          if (val == null || /[\r\n]/.test(val) || val.length > 500)
            fail("Check long or malformed cell contents.");
          cells[col - 1] = val.trim();
        }
        return { row: Number(r.getAttribute("r")) || i + 1, cells };
      }),
      sheets[0].getAttribute("name"),
      file,
    );
  }
  async function pdf(bytes, file) {
    const cdn = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/";
    const lib = await import(cdn + "pdf.min.mjs");
    lib.GlobalWorkerOptions.workerSrc = cdn + "pdf.worker.min.mjs";
    const task = lib.getDocument({
      data: bytes,
      isEvalSupported: false,
      stopAtErrors: true,
      useSystemFonts: true,
    });
    const result = [];
    try {
      const doc = await task.promise;
      if (doc.numPages > 15) fail("Maximum 15 PDF pages.");
      for (let page = 1; page <= doc.numPages; page++) {
        const content = await (await doc.getPage(page)).getTextContent();
        if (content.items.length > 6000) fail("PDF page is too dense.");
        let lines = [],
          y = null,
          row = "";
        for (const item of content.items) {
          if (!item.str) continue;
          if (y !== null && Math.abs(item.transform[5] - y) > 2) {
            lines.push(row);
            row = "";
          }
          row += " " + item.str;
          y = item.transform[5];
        }
        lines.push(row);
        if (!lines.some((x) => x.trim()))
          fail(`Page ${page}: a searchable PDF is required; scans need OCR.`);
        for (let raw of lines) {
          raw = raw.trim().replace(/\s+/g, " ");
          let found = parseLine(raw);
          if (!found) continue;
          const [field, line] = found;
          result.push({ file, page, field, raw, line });
        }
      }
      if (!result.length)
        fail("No recognized labels. Use the sample PDF format (Label: value).");
      return result;
    } finally {
      await task.destroy();
    }
  }
  async function extract(files) {
    if (!files.length || files.length > 6) fail("Choose 1–6 files.");
    const sources = [];
    let bytesTotal = 0;
    const seen = new Set();
    for (const f of files) {
      if (seen.has(f.name)) fail("Duplicate filename. Select each file once.");
      seen.add(f.name);
      if ((bytesTotal += f.size) > 10 * 1024 * 1024 || !f.size)
        fail("Use non-empty files up to 10 MB combined.");
      if (!/\.(pdf|xlsx)$/i.test(f.name))
        fail("Only PDF and .xlsx files are supported.");
      let bytes = new Uint8Array(await f.arrayBuffer()),
        isPdf = /\.pdf$/i.test(f.name);
      const sig = new TextDecoder().decode(bytes.slice(0, 5));
      if (isPdf ? !sig.startsWith("%PDF-") : !sig.startsWith("PK\u0003\u0004"))
        fail("File contents do not match the extension.");
      try {
        sources.push(...(await (isPdf ? pdf : excel)(bytes, f.name)));
      } catch (e) {
        fail(
          f.name +
            ": " +
            (e instanceof RangeError ? "Damaged document." : e.message),
        );
      }
    }
    if (size(sources) > 36000)
      fail("Packet is too large to audit. Split it into smaller packets.");
    return {
      sources,
      docs: Object.fromEntries(
        fields.map((k) => [
          k,
          sources
            .filter((x) => x.field === k)
            .map((x) => x.line)
            .join("\n"),
        ]),
      ),
    };
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { parseLine, rowsToSchedule, extract };
    return;
  }
  function open(callback) {
    const d = document.createElement("dialog");
    d.className = "tf-intake";
    d.setAttribute("aria-label", "Import broker packet");
    d.innerHTML = `<div class="ti-head"><div><small>SUBMISSION INTAKE &nbsp; / &nbsp; SYNTHETIC FILES ONLY</small><h2>Import a broker packet</h2></div><button type=button data-close>Close</button></div><div class="ti-body"><div class="ti-drop"><b>Drop the application, loss runs and schedule here</b><p>Searchable PDF with labelled fields + single-sheet XLSX. Select the full packet together. 10 MB total.</p><input type=file multiple hidden accept=".xlsx,.pdf" aria-label="Broker files"><button data-choose>Choose files</button> <button class="ti-primary" data-demo>Try demo packet</button></div><div class=ti-links>Download samples: <a href="demo-application.pdf" download>Application & loss runs</a> · <a href="demo-schedule.xlsx" download>Schedule of values</a></div><div data-live role=status aria-live=polite></div><div hidden data-review><details><summary>Inspect original evidence</summary><div data-lines></div></details><p>Review the imported text before continuing. Missing sections can be held for follow-up. Edits are recorded alongside the original values.</p><div class=ti-grid></div><div class=ti-hint></div><div class=ti-foot><span>Local extraction · Only reviewed data and citations enter the desk.</span><button class=ti-primary data-run>Run intake</button></div></div></div>`;
    const q = (s) => d.querySelector(s),
      drop = q(".ti-drop"),
      live = q("[data-live]"),
      rev = q("[data-review]"),
      input = q("input"),
      run = q("[data-run]");
    let packet,
      busy = false;
    document.body.append(d);
    d.addEventListener("close", () => d.remove());
    q("[data-close]").onclick = () => d.close();
    q("[data-choose]").onclick = () => input.click();
    input.onchange = () => {
      if (input.files.length) load(Array.from(input.files));
      input.value = "";
    };
    for (const e of ["dragenter", "dragover", "dragleave", "drop"])
      d.addEventListener(e, (v) => {
        v.preventDefault();
        drop.classList.toggle("ti-over", e === "dragover" || e === "dragenter");
        if (e === "drop") load(Array.from(v.dataTransfer.files));
      });
    q("[data-demo]").onclick = () => load(null);
    const form = {};
    fields.forEach((k, i) => {
      let label = document.createElement("label");
      label.textContent = [
        "Application",
        "Location schedule",
        "Claims history",
        "Broker note",
      ][i];
      const t = document.createElement("textarea");
      t.rows = i < 2 ? 5 : 3;
      t.maxLength = 9000;
      t.oninput = preview;
      form[k] = t;
      label.append(t);
      q(".ti-grid").append(label);
    });
    const getDocs = () =>
      Object.fromEntries(fields.map((k) => [k, form[k].value.trim()]));
    function preview() {
      let r = window.Engine?.run(getDocs());
      if (!r) return;
      const hint = q(".ti-hint");
      hint.classList.toggle("ti-warn", !!r.issues.length);
      hint.textContent = r.issues.length
        ? "Needs clarification · " + r.issues.join(" ")
        : `Values reconcile · $${r.tiv.toLocaleString("en-US")} across ${getDocs().schedule.split("\n").length} site(s) · ${r.years} years of claims`;
    }
    function error(e) {
      live.textContent = e.message || "Unable to read this packet.";
      live.className = "ti-warn";
    }
    async function load(files) {
      if (busy) return;
      busy = true;
      packet = null;
      rev.hidden = true;
      live.className = "";
      live.textContent = "Reading source documents in this browser…";
      q("[data-demo]").disabled = q("[data-choose]").disabled = true;
      try {
        if (!files)
          files = await Promise.all(
            ["demo-application.pdf", "demo-schedule.xlsx"].map(async (name) => {
              const r = await fetch(name);
              if (!r.ok) fail("Sample document unavailable.");
              return new File([await r.blob()], name);
            }),
          );
        packet = await extract(files);
        for (const k of fields) form[k].value = packet.docs[k];
        q("[data-lines]").replaceChildren();
        for (const s of packet.sources) {
          let p = document.createElement("p"),
            b = document.createElement("b");
          b.textContent =
            s.file +
            " · " +
            (s.page ? "Page " + s.page : s.sheet + " / row " + s.row);
          p.append(b, document.createElement("br"), s.raw);
          q("[data-lines]").append(p);
        }
        live.textContent = `${files.length} file(s) read · ${packet.sources.length} source lines · ${files.map((f) => f.name).join(", ")}`;
        rev.hidden = false;
        preview();
      } catch (e) {
        error(e);
      } finally {
        q("[data-demo]").disabled = q("[data-choose]").disabled = busy = false;
      }
    }
    run.onclick = async () => {
      if (!packet || busy) return;
      const docs = getDocs(),
        sources = packet.sources.slice();
      try {
        if (!Object.values(docs).some(Boolean))
          fail("Review at least one source section.");
        for (const k of fields)
          if (docs[k] !== packet.docs[k])
            sources.push({
              file: "Reviewer edit",
              field: k,
              raw: packet.docs[k],
              line: docs[k],
            });
        if (size(sources) >= 40000)
          fail("Edits exceed the audit size limit. Shorten the packet.");
      } catch (e) {
        error(e);
        return;
      }
      run.disabled = true;
      d.close();
      await callback({ docs, sources });
    };
    d.showModal();
  }
  window.Intake = Object.freeze({ open });
})();
